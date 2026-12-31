import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { computeStage1Quote, isWithinAfterSalesWindow } from '@kargopadi/shared';
import type { CargoType, Platform } from '@kargopadi/shared';
import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';
import type { Order, Prisma } from '../generated/prisma/client.js';
import { FulfillmentService } from '../fulfillment/fulfillment.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ProductsService } from '../products/products.service.js';
import { REDIS } from '../redis/redis.module.js';
import { WalletService } from '../wallet/wallet.service.js';

/** Rate lock window (PRD FR-2.3). */
const QUOTE_TTL_SECONDS = 30 * 60;

export interface LockedQuote {
  quoteId: string;
  userId: string;
  platform: Platform;
  sourceUrl: string;
  itemId: string;
  titleEn: string;
  skuId: string;
  skuName: string;
  quantity: number;
  rmbUnitPrice: number;
  rmbDomesticShip: number;
  fxRate: number;
  commissionNgn: number;
  totalNgn: number;
  cargoType: CargoType;
  createdAt: string;
}

export interface QuoteInput {
  sourceUrl: string;
  skuId: string;
  quantity: number;
}

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
    private readonly wallet: WalletService,
    private readonly fulfillment: FulfillmentService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  /** Price a SKU selection and lock the rate for 30 minutes. */
  async quote(userId: string, input: QuoteInput) {
    const product = await this.products.parse(input.sourceUrl);
    const sku = product.skus.find((candidate) => candidate.skuId === input.skuId);
    if (!sku) throw new NotFoundException('SKU not found on this product');

    const quantity = Math.max(input.quantity, product.minOrderQty);
    if (quantity > sku.stock) {
      throw new BadRequestException(`Only ${sku.stock} unit(s) in stock`);
    }

    const priced = computeStage1Quote({
      unitPriceRmb: sku.priceRmb,
      quantity,
      domesticShippingRmb: product.domesticShippingRmb,
      fxRateNgnPerRmb: product.pricingConfig.fxRateNgnPerRmb,
      fxSpreadPct: product.pricingConfig.fxSpreadPct,
      commissionPct: product.pricingConfig.commissionPct,
      minimumFeeNgn: product.pricingConfig.minimumFeeNgn,
    });

    const locked: LockedQuote = {
      quoteId: randomUUID(),
      userId,
      platform: product.platform,
      sourceUrl: product.sourceUrl,
      itemId: product.itemId,
      titleEn: product.titleEn,
      skuId: sku.skuId,
      skuName: sku.name,
      quantity,
      rmbUnitPrice: sku.priceRmb,
      rmbDomesticShip: product.domesticShippingRmb,
      fxRate: priced.effectiveFxRate,
      commissionNgn: priced.commissionNgn,
      totalNgn: priced.totalNgn,
      cargoType: product.cargoType,
      createdAt: new Date().toISOString(),
    };

    await this.redis.set(`orders:quote:${locked.quoteId}`, JSON.stringify(locked), 'EX', QUOTE_TTL_SECONDS);

    return {
      ...locked,
      expiresInSeconds: QUOTE_TTL_SECONDS,
      expiresAt: new Date(Date.now() + QUOTE_TTL_SECONDS * 1000).toISOString(),
    };
  }

  /** Create the order from a locked quote and pay it from the wallet in one atomic step. */
  async createFromQuote(userId: string, quoteId: string) {
    const quote = await this.loadLockedQuote(userId, quoteId);

    const order = await this.prisma.$transaction(async (tx) => {
      await this.wallet.debit(
        {
          userId,
          amountNgn: quote.totalNgn,
          type: 'ORDER_PAYMENT',
          reference: `order-${quote.quoteId}`,
          gateway: 'WALLET',
          metadata: { quoteId: quote.quoteId, sourceUrl: quote.sourceUrl },
        },
        tx,
      );
      return tx.order.create({ data: orderDataFromQuote(quote) });
    });

    await this.redis.del(`orders:quote:${quoteId}`);
    await this.fulfillment.tryDispatchOrder(order.id);
    return serializeOrder(order);
  }

  /** Load a user's locked quote (used to initialize a direct gateway payment). */
  async getLockedQuote(userId: string, quoteId: string): Promise<LockedQuote> {
    return this.loadLockedQuote(userId, quoteId);
  }

  /**
   * Create the order for a quote already paid directly at the gateway.
   * Idempotent per gateway reference: a duplicate webhook returns the
   * existing transaction instead of creating a second order.
   */
  async createFromQuotePaidExternally(
    quote: LockedQuote,
    reference: string,
    gateway: 'PAYSTACK' | 'FLUTTERWAVE',
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.transaction.findUnique({ where: { reference } });
      if (existing) return { transaction: existing, createdOrder: false as const, order: undefined };

      const order = await tx.order.create({ data: orderDataFromQuote(quote) });
      const transaction = await tx.transaction.create({
        data: {
          userId: quote.userId,
          type: 'ORDER_PAYMENT',
          amountNgn: -quote.totalNgn,
          reference,
          gateway,
          metadataJson: {
            quoteId: quote.quoteId,
            orderId: order.id,
            sourceUrl: quote.sourceUrl,
          } as Prisma.InputJsonValue,
          status: 'SUCCESS',
        },
      });
      return { transaction, createdOrder: true, order };
    });

    if (result.createdOrder) {
      await this.redis.del(`orders:quote:${quote.quoteId}`);
      await this.fulfillment.tryDispatchOrder(result.order!.id);
    }
    return result;
  }

  private async loadLockedQuote(userId: string, quoteId: string): Promise<LockedQuote> {
    const raw = await this.redis.get(`orders:quote:${quoteId}`);
    if (!raw) throw new NotFoundException('Quote expired or not found');
    const quote = JSON.parse(raw) as LockedQuote;
    if (quote.userId !== userId) throw new NotFoundException('Quote expired or not found');
    return quote;
  }

  async list(userId: string) {
    const orders = await this.prisma.order.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return orders.map(serializeOrder);
  }

  /**
   * Return/exchange request inside the 72-hour QC window (FR-4.4).
   * Opens an order-linked support ticket for the warehouse team to action.
   */
  async afterSales(userId: string, orderId: string, input: { reason: string; details?: string }) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, userId },
      include: { warehouseItems: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.status !== 'QC_READY') {
      throw new BadRequestException('After-sales requests are only available after QC inspection');
    }

    const item = order.warehouseItems[0];
    if (!item?.inspectedAt || !isWithinAfterSalesWindow(item.inspectedAt)) {
      throw new BadRequestException('The 72-hour return/exchange window for this item has closed');
    }

    const ticket = await this.prisma.$transaction(async (tx) => {
      const created = await tx.supportTicket.create({
        data: {
          userId,
          orderId: order.id,
          subject: `Return/exchange request - ${order.skuName}`,
          status: 'OPEN',
        },
      });
      await tx.ticketMessage.create({
        data: {
          ticketId: created.id,
          senderRole: 'CUSTOMER',
          body: [input.reason, input.details].filter(Boolean).join('\n\n'),
        },
      });
      return created;
    });

    return {
      ticketId: ticket.id,
      orderId: order.id,
      status: ticket.status,
      windowExpiresAt: new Date(item.inspectedAt.getTime() + 72 * 60 * 60 * 1000),
    };
  }

  /**
   * Full Stage 1 refund to the customer's wallet (FR-3.3).
   * Idempotent per order: repeat calls return the already-refunded order.
   */
  async adminRefund(orderId: string, reason: string) {
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    if (order.status === 'REFUNDED') return serializeOrder(order);
    if (order.status === 'DELIVERED' || order.status === 'CANCELLED') {
      throw new BadRequestException(`Cannot refund an order in status ${order.status}`);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await this.wallet.credit(
        {
          userId: order.userId,
          amountNgn: Number(order.totalNgn),
          type: 'REFUND',
          reference: `refund-${order.id}`,
          gateway: 'MANUAL',
          metadata: { orderId: order.id, reason },
        },
        tx,
      );
      return tx.order.update({ where: { id: order.id }, data: { status: 'REFUNDED' } });
    });

    return serializeOrder(updated);
  }

  /** Single order with its warehouse inspection/QC records (locker detail). */
  async getOne(userId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, userId },
      include: { warehouseItems: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    return {
      ...serializeOrder(order),
      warehouseItems: order.warehouseItems.map((item) => ({
        id: item.id,
        parcelId: item.parcelId,
        weightGrams: item.weightGrams,
        dimensionsCm: item.dimensionsCm,
        qcMediaUrls: item.qcMediaUrls,
        storageExpiresAt: item.storageExpiresAt,
        inspectedAt: item.inspectedAt,
      })),
    };
  }
}

export function orderDataFromQuote(quote: LockedQuote) {
  return {
    userId: quote.userId,
    platform: quote.platform,
    sourceUrl: quote.sourceUrl,
    externalItemId: quote.itemId,
    titleEn: quote.titleEn,
    skuId: quote.skuId,
    skuName: quote.skuName,
    qty: quote.quantity,
    rmbUnitPrice: quote.rmbUnitPrice,
    rmbDomesticShip: quote.rmbDomesticShip,
    fxRate: quote.fxRate,
    commissionNgn: quote.commissionNgn,
    totalNgn: quote.totalNgn,
    cargoType: quote.cargoType,
    status: 'PAID_QUEUED' as const,
  };
}

export function serializeOrder(order: Order) {
  return {
    id: order.id,
    platform: order.platform,
    sourceUrl: order.sourceUrl,
    externalItemId: order.externalItemId,
    titleEn: order.titleEn,
    skuId: order.skuId,
    skuName: order.skuName,
    qty: order.qty,
    rmbUnitPrice: Number(order.rmbUnitPrice),
    rmbDomesticShip: Number(order.rmbDomesticShip),
    fxRate: Number(order.fxRate),
    commissionNgn: Number(order.commissionNgn),
    totalNgn: Number(order.totalNgn),
    cargoType: order.cargoType,
    partnerOrderId: order.partnerOrderId,
    status: order.status,
    createdAt: order.createdAt,
  };
}
