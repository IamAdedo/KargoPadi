import { describe, expect, it, vi } from 'vitest';
import { ParcelsService } from './parcels.service.js';

function itemRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'wi-1',
    orderId: 'order-1',
    parcelId: null,
    weightGrams: 400,
    dimensionsCm: '30x20x10',
    qcMediaUrls: [],
    storageExpiresAt: null,
    inspectedAt: new Date(),
    order: { userId: 'user-1', cargoType: 'GENERAL', status: 'QC_READY' },
    ...overrides,
  };
}

function setup(items = [itemRow()]) {
  const wallet = { debit: vi.fn(async () => ({ id: 'tx-1' })) };
  const settings = { getNumberSetting: vi.fn(async (_key: string, fallback: number) => fallback) };
  const prisma = {
    warehouseItem: {
      findMany: vi.fn(async () => items),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    order: { updateMany: vi.fn(async () => ({ count: 1 })) },
    parcel: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'parcel-1',
        shippingFeeNgn: 0,
        chargeableWeightG: null,
        partnerParcelId: null,
        trackingNumber: null,
        status: 'PENDING_PAYMENT',
        createdAt: new Date(),
        ...data,
      })),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'parcel-1',
        shippingLine: 'EXPRESS_AIR',
        chargeableWeightG: 1000,
        shippingFeeNgn: 9500,
        deliveryAddressJson: {},
        partnerParcelId: null,
        trackingNumber: null,
        status: 'PAID',
        createdAt: new Date(),
        ...data,
      })),
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
  };
  const service = new ParcelsService(prisma as never, wallet as never, settings as never);
  return { service, prisma, wallet };
}

const address = {
  fullName: 'Adaeze Obi',
  phone: '08031234567',
  addressLine: '12 Marina Rd',
  city: 'Lagos',
  state: 'Lagos',
};

describe('ParcelsService.estimate', () => {
  it('uses volumetric weight when it exceeds actual weight', async () => {
    // 30x20x10 cm / 6000 = 1000g volumetric vs 400g actual.
    const { service } = setup();
    const estimate = await service.estimate('user-1', ['wi-1']);

    expect(estimate.items[0].chargeableWeightG).toBe(1000);
    const express = estimate.options.find((o) => o.shippingLine === 'EXPRESS_AIR');
    expect(express?.feeNgn).toBe(9500);
  });

  it('restricts special cargo to eligible shipping lines', async () => {
    const { service } = setup([itemRow({ order: { userId: 'user-1', cargoType: 'SPECIAL', status: 'QC_READY' } })]);
    const estimate = await service.estimate('user-1', ['wi-1']);
    expect(estimate.options.map((o) => o.shippingLine)).toEqual(['SPECIAL_CARGO_AIR', 'SEA_FREIGHT']);
  });

  it('rejects items that are not QC-ready locker items of the user', async () => {
    const { service } = setup([itemRow({ order: { userId: 'user-1', cargoType: 'GENERAL', status: 'IN_WAREHOUSE' } })]);
    await expect(service.estimate('user-1', ['wi-1'])).rejects.toThrow('not in your locker');
  });
});

describe('ParcelsService.create', () => {
  it('creates the parcel, debits freight from the wallet and consolidates orders', async () => {
    const { service, prisma, wallet } = setup();

    const parcel = await service.create('user-1', {
      warehouseItemIds: ['wi-1'],
      shippingLine: 'ECONOMY_AIR',
      deliveryAddress: address,
    });

    expect(parcel.status).toBe('PAID');
    expect(wallet.debit).toHaveBeenCalledWith(
      expect.objectContaining({ amountNgn: 6500, type: 'SHIPPING_PAYMENT', reference: 'parcel-parcel-1' }),
      prisma,
    );
    expect(prisma.order.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'CONSOLIDATED' } }),
    );
  });

  it('rejects ineligible shipping lines for the cargo', async () => {
    const { service } = setup([itemRow({ order: { userId: 'user-1', cargoType: 'SPECIAL', status: 'QC_READY' } })]);
    await expect(
      service.create('user-1', {
        warehouseItemIds: ['wi-1'],
        shippingLine: 'EXPRESS_AIR',
        deliveryAddress: address,
      }),
    ).rejects.toThrow('not eligible');
  });
});
