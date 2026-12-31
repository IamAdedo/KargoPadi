import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  chargeableWeightGrams,
  volumetricWeightGrams,
  type DeliveryAddress,
  type FreightOption,
  type ParcelEstimate,
  type ShippingLine,
} from '@kargopadi/shared';
import type { Parcel, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { WalletService } from '../wallet/wallet.service.js';

interface LineRate {
  perKgNgn: number;
  volumetricDivisor: number;
}

const DEFAULT_RATES: Record<ShippingLine, LineRate> = {
  EXPRESS_AIR: { perKgNgn: 9500, volumetricDivisor: 6000 },
  ECONOMY_AIR: { perKgNgn: 6500, volumetricDivisor: 6000 },
  SPECIAL_CARGO_AIR: { perKgNgn: 8500, volumetricDivisor: 6000 },
  SEA_FREIGHT: { perKgNgn: 2800, volumetricDivisor: 5000 },
};

const MIN_CHARGEABLE_GRAMS = 500;

@Injectable()
export class ParcelsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly wallet: WalletService,
    private readonly settings: SettingsService,
  ) {}

  /** Virtual warehouse locker: QC-ready items awaiting consolidation (FR-5.1). */
  async locker(userId: string) {
    const items = await this.prisma.warehouseItem.findMany({
      where: { order: { userId }, parcelId: null },
      include: { order: { select: { id: true, titleEn: true, skuName: true, status: true } } },
      orderBy: { inspectedAt: 'desc' },
    });
    const now = Date.now();
    return items.map((item) => ({
      id: item.id,
      orderId: item.orderId,
      titleEn: item.order.titleEn,
      skuName: item.order.skuName,
      orderStatus: item.order.status,
      weightGrams: item.weightGrams,
      dimensionsCm: item.dimensionsCm,
      qcMediaUrls: item.qcMediaUrls,
      inspectedAt: item.inspectedAt,
      storageExpiresAt: item.storageExpiresAt,
      storageDaysLeft: item.storageExpiresAt
        ? Math.max(0, Math.ceil((item.storageExpiresAt.getTime() - now) / 86_400_000))
        : null,
    }));
  }

  /** Freight options for a selection of warehouse items (FR-5.3). */
  async estimate(userId: string, warehouseItemIds: string[]): Promise<ParcelEstimate> {
    const loaded = await this.loadLockerItems(userId, warehouseItemIds);
    const options = await this.freightOptions(loaded);
    return {
      items: loaded.map((item) => ({
        warehouseItemId: item.id,
        orderId: item.orderId,
        weightGrams: item.weightGrams,
        dimensionsCm: item.dimensionsCm,
        chargeableWeightG: item.chargeableWeightG,
        cargoType: item.order.cargoType,
      })),
      totalActualWeightG: loaded.reduce((sum, item) => sum + (item.weightGrams ?? 0), 0),
      options,
    };
  }

  /** Consolidate items into one parcel and pay Stage 2 freight from the wallet. */
  async create(
    userId: string,
    input: { warehouseItemIds: string[]; shippingLine: ShippingLine; deliveryAddress: DeliveryAddress },
  ) {
    const loaded = await this.loadLockerItems(userId, input.warehouseItemIds);
    const options = await this.freightOptions(loaded);
    const option = options.find((candidate) => candidate.shippingLine === input.shippingLine);
    if (!option) {
      throw new BadRequestException(
        `Shipping line ${input.shippingLine} is not eligible for these items`,
      );
    }

    const parcel = await this.prisma.$transaction(async (tx) => {
      const created = await tx.parcel.create({
        data: {
          userId,
          shippingLine: input.shippingLine,
          chargeableWeightG: option.chargeableWeightG,
          shippingFeeNgn: option.feeNgn,
          deliveryAddressJson: input.deliveryAddress as unknown as Prisma.InputJsonValue,
          status: 'PENDING_PAYMENT',
        },
      });

      await this.wallet.debit(
        {
          userId,
          amountNgn: option.feeNgn,
          type: 'SHIPPING_PAYMENT',
          reference: `parcel-${created.id}`,
          gateway: 'WALLET',
          metadata: { shippingLine: input.shippingLine, warehouseItemIds: input.warehouseItemIds },
        },
        tx,
      );

      await tx.warehouseItem.updateMany({
        where: { id: { in: input.warehouseItemIds } },
        data: { parcelId: created.id },
      });
      await tx.order.updateMany({
        where: { id: { in: loaded.map((item) => item.orderId) } },
        data: { status: 'CONSOLIDATED' },
      });

      return tx.parcel.update({ where: { id: created.id }, data: { status: 'PAID' } });
    });

    return serializeParcel(parcel);
  }

  async list(userId: string) {
    const parcels = await this.prisma.parcel.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return parcels.map(serializeParcel);
  }

  async getOne(userId: string, parcelId: string) {
    const parcel = await this.prisma.parcel.findFirst({
      where: { id: parcelId, userId },
      include: { warehouseItems: true },
    });
    if (!parcel) throw new NotFoundException('Parcel not found');
    return {
      ...serializeParcel(parcel),
      items: parcel.warehouseItems.map((item) => ({
        id: item.id,
        orderId: item.orderId,
        weightGrams: item.weightGrams,
        dimensionsCm: item.dimensionsCm,
      })),
    };
  }

  private async loadLockerItems(userId: string, ids: string[]) {
    if (!ids.length) throw new BadRequestException('Select at least one warehouse item');

    const items = await this.prisma.warehouseItem.findMany({
      where: { id: { in: ids }, parcelId: null },
      include: {
        order: { select: { userId: true, cargoType: true, status: true } },
      },
    });

    const eligible = items.filter(
      (item) => item.order.userId === userId && item.order.status === 'QC_READY',
    );
    if (eligible.length !== ids.length) {
      throw new BadRequestException(
        'Some items are not in your locker, not QC-ready, or already packed into a parcel',
      );
    }

    const airDivisor = await this.settings.getNumberSetting('VOLUMETRIC_DIVISOR_AIR', 6000);
    return eligible.map((item) => {
      const [l, w, h] = parseDimensions(item.dimensionsCm);
      const volumetric = l > 0 ? volumetricWeightGrams(l, w, h, airDivisor) : 0;
      return {
        ...item,
        chargeableWeightG: chargeableWeightGrams(item.weightGrams ?? 0, volumetric),
      };
    });
  }

  private async freightOptions(
    items: Array<{ chargeableWeightG: number; weightGrams: number | null; dimensionsCm: string | null; order: { cargoType: string } }>,
  ): Promise<FreightOption[]> {
    const hasSpecial = items.some((item) => item.order.cargoType === 'SPECIAL');
    const lines: ShippingLine[] = hasSpecial
      ? ['SPECIAL_CARGO_AIR', 'SEA_FREIGHT']
      : ['EXPRESS_AIR', 'ECONOMY_AIR', 'SEA_FREIGHT'];

    const options: FreightOption[] = [];
    for (const shippingLine of lines) {
      const rate = DEFAULT_RATES[shippingLine];
      const chargeable =
        shippingLine === 'SEA_FREIGHT'
          ? items.reduce((sum, item) => {
              const [l, w, h] = parseDimensions(item.dimensionsCm);
              const volumetric = l > 0 ? volumetricWeightGrams(l, w, h, rate.volumetricDivisor) : 0;
              return sum + chargeableWeightGrams(item.weightGrams ?? 0, volumetric);
            }, 0)
          : items.reduce((sum, item) => sum + item.chargeableWeightG, 0);

      const chargeableWeightG = Math.max(chargeable, MIN_CHARGEABLE_GRAMS);
      const feeNgn = Math.ceil((chargeableWeightG / 1000) * rate.perKgNgn);
      options.push({ shippingLine, chargeableWeightG, feeNgn, perKgNgn: rate.perKgNgn });
    }
    return options;
  }
}

export function serializeParcel(parcel: Parcel) {
  return {
    id: parcel.id,
    shippingLine: parcel.shippingLine,
    chargeableWeightG: parcel.chargeableWeightG,
    shippingFeeNgn: Number(parcel.shippingFeeNgn),
    deliveryAddress: parcel.deliveryAddressJson,
    partnerParcelId: parcel.partnerParcelId,
    trackingNumber: parcel.trackingNumber,
    status: parcel.status,
    createdAt: parcel.createdAt,
  };
}

function parseDimensions(dimensionsCm: string | null): [number, number, number] {
  if (!dimensionsCm) return [0, 0, 0];
  const parts = dimensionsCm.toLowerCase().split(/[x×*]/).map((part) => Number(part.trim()));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n) || n <= 0)) return [0, 0, 0];
  return parts as [number, number, number];
}
