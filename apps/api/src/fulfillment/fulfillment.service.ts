import {
  BadGatewayException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ORDER_STATUS_FLOW, type OrderStatus } from '@kargopadi/shared';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  FULFILLMENT_CLIENT,
  type FulfillmentClient,
  type FulfillmentOrderPayload,
} from './fulfillment.types.js';

const INSPECTION_INSTRUCTIONS =
  'Standard QC: verify item and variant match the order, check for visible defects/damage, weigh and measure the item, take clear photos of the item, label and packaging.';

const STORAGE_DAYS = 60;

export interface FulfillmentWebhookPayload {
  partnerOrderId: string;
  status: OrderStatus;
  trackingNumber?: string;
  warehouseItem?: {
    weightGrams?: number;
    dimensionsCm?: string;
    qcMediaUrls?: string[];
  };
}

export interface DispatchOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
}

@Injectable()
export class FulfillmentService {
  private readonly logger = new Logger(FulfillmentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Inject(FULFILLMENT_CLIENT) private readonly client: FulfillmentClient,
  ) {}

  /**
   * Submit a paid order to the upstream partner (FR-4.1), retrying with
   * exponential backoff so a temporary partner outage never drops a paid
   * order. The order stays PAID_QUEUED if every attempt fails.
   */
  async dispatchOrder(orderId: string, options: DispatchOptions = {}) {
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    if (order.partnerOrderId) {
      return { partnerOrderId: order.partnerOrderId, alreadyDispatched: true };
    }
    if (order.status !== 'PAID_QUEUED') {
      throw new BadGatewayException(`Order ${order.id} is not awaiting dispatch (status=${order.status})`);
    }

    const payload: FulfillmentOrderPayload = {
      externalOrderId: order.id,
      platform: order.platform,
      externalItemId: order.externalItemId,
      skuId: order.skuId,
      quantity: order.qty,
      sourceUrl: order.sourceUrl,
      inspectionInstructions: INSPECTION_INSTRUCTIONS,
    };

    const maxAttempts = options.maxAttempts ?? 5;
    const baseDelayMs = options.baseDelayMs ?? 250;
    let lastError: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const result = await this.client.submitOrder(payload);
        await this.prisma.order.update({
          where: { id: order.id },
          data: { partnerOrderId: result.partnerOrderId },
        });
        return { partnerOrderId: result.partnerOrderId, alreadyDispatched: false, attempts: attempt };
      } catch (error) {
        lastError = error;
        this.logger.warn(
          `Dispatch attempt ${attempt}/${maxAttempts} failed for order ${order.id}: ${(error as Error).message}`,
        );
        if (attempt < maxAttempts) {
          await sleep(baseDelayMs * 2 ** (attempt - 1));
        }
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new BadGatewayException('Fulfillment dispatch failed');
  }

  /** Best-effort dispatch used right after payment; failures are logged, not thrown. */
  async tryDispatchOrder(orderId: string): Promise<void> {
    try {
      await this.dispatchOrder(orderId);
    } catch (error) {
      this.logger.error(
        `Order ${orderId} remains PAID_QUEUED for redispatch: ${(error as Error).message}`,
      );
    }
  }

  /** Apply a partner status/QC webhook (FR-4.2/4.3) after signature verification. */
  async handleWebhook(payload: FulfillmentWebhookPayload, signature: string | undefined, rawBody: Buffer | string) {
    if (!this.verifyWebhookSignature(rawBody, signature)) {
      throw new UnauthorizedException('Invalid fulfillment webhook signature');
    }

    const order = await this.prisma.order.findFirst({
      where: { partnerOrderId: payload.partnerOrderId },
    });
    if (!order) throw new NotFoundException('Unknown partner order');

    assertTransition(order.status, payload.status);

    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.order.update({
        where: { id: order.id },
        data: { status: payload.status },
      });
      if (payload.warehouseItem) {
        const data = {
          weightGrams: payload.warehouseItem.weightGrams,
          dimensionsCm: payload.warehouseItem.dimensionsCm,
          qcMediaUrls: payload.warehouseItem.qcMediaUrls ?? [],
          inspectedAt: new Date(),
          storageExpiresAt: new Date(Date.now() + STORAGE_DAYS * 24 * 60 * 60 * 1000),
        };
        const existing = await tx.warehouseItem.findFirst({ where: { orderId: order.id } });
        if (existing) {
          await tx.warehouseItem.update({ where: { id: existing.id }, data });
        } else {
          await tx.warehouseItem.create({ data: { orderId: order.id, ...data } });
        }
      }
      return next;
    });

    return { orderId: updated.id, status: updated.status };
  }

  verifyWebhookSignature(rawBody: Buffer | string, signature: string | undefined): boolean {
    const secret = this.config.get<string>('FULFILLMENT_WEBHOOK_SECRET');
    if (!secret || !signature) return false;
    const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
    const a = Buffer.from(expected);
    const b = Buffer.from(signature);
    return a.length === b.length && timingSafeEqual(a, b);
  }
}

/** Only forward progress (or terminal/exception exits) is accepted from the partner. */
function assertTransition(from: OrderStatus, to: OrderStatus): void {
  const terminal = new Set<OrderStatus>(['DELIVERED', 'CANCELLED', 'REFUNDED']);
  if (from === to) return;
  if (terminal.has(from)) {
    throw new BadGatewayException(`Order already ${from}; cannot move to ${to}`);
  }
  if (['CANCELLED', 'REFUNDED', 'ACTION_REQUIRED'].includes(to)) return;
  const fromIndex = ORDER_STATUS_FLOW.indexOf(from);
  const toIndex = ORDER_STATUS_FLOW.indexOf(to);
  if (fromIndex === -1 || toIndex <= fromIndex) {
    throw new BadGatewayException(`Invalid status transition ${from} -> ${to}`);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
