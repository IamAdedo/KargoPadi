import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { computeStage1Quote } from '@kargopadi/shared';
import type { CargoType, Platform } from '@kargopadi/shared';
import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';
import type { Order } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ProductsService } from '../products/products.service.js';
import { REDIS } from '../redis/redis.module.js';
import { WalletService } from '../wallet/wallet.service.js';

/** Rate lock window (PRD FR-2.3). */
const QUOTE_TTL_SECONDS = 30 * 60;

interface LockedQuote {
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
    const raw = await this.redis.get(`orders:quote:${quoteId}`);
    if (!raw) throw new NotFoundException('Quote expired or not found');
    const quote = JSON.parse(raw) as LockedQuote;
    if (quote.userId !== userId) throw new NotFoundException('Quote expired or not found');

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
      return tx.order.create({
        data: {
          userId,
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
          status: 'PAID_QUEUED',
        },
      });
    });

    await this.redis.del(`orders:quote:${quoteId}`);
    return serializeOrder(order);
  }

  async list(userId: string) {
    const orders = await this.prisma.order.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return orders.map(serializeOrder);
  }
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
