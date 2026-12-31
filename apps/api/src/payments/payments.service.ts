import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { OrdersService, type LockedQuote } from '../orders/orders.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { REDIS } from '../redis/redis.module.js';
import { WalletService } from '../wallet/wallet.service.js';
import { PaystackService } from './paystack.service.js';

type PaymentPurpose = 'wallet_topup' | 'order_payment';

interface PaymentIntent {
  userId: string;
  purpose: PaymentPurpose;
  amountNgn: number;
  quoteId?: string;
  quote?: LockedQuote;
}

interface PaystackWebhookPayload {
  event?: string;
  data?: {
    reference?: string;
    status?: string;
    amount?: number;
    currency?: string;
    channel?: string;
    metadata?: {
      purpose?: PaymentPurpose;
      userId?: string;
      quoteId?: string;
    };
  };
}

const INTENT_TTL_SECONDS = 2 * 60 * 60;

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly paystack: PaystackService,
    private readonly wallet: WalletService,
    private readonly orders: OrdersService,
    private readonly config: ConfigService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  /** Start a Paystack wallet top-up and return the hosted checkout URL. */
  async initializeTopUp(userId: string, amountNgn: number) {
    const email = await this.userEmail(userId);
    const reference = `kp-topup-${randomUUID()}`;
    const intent: PaymentIntent = { userId, purpose: 'wallet_topup', amountNgn };

    const result = await this.paystack.initialize({
      email,
      amountNgn,
      reference,
      metadata: { purpose: intent.purpose, userId },
      callbackUrl: this.callbackUrl(),
    });
    await this.storeIntent(reference, intent);
    return { ...result, amountNgn, purpose: intent.purpose };
  }

  /** Start a Paystack payment for a locked Stage 1 quote. */
  async initializeOrderPayment(userId: string, quoteId: string) {
    const quote = await this.orders.getLockedQuote(userId, quoteId);
    const email = await this.userEmail(userId);
    const reference = `kp-order-${randomUUID()}`;
    const intent: PaymentIntent = {
      userId,
      purpose: 'order_payment',
      amountNgn: quote.totalNgn,
      quoteId: quote.quoteId,
      quote,
    };

    const result = await this.paystack.initialize({
      email,
      amountNgn: quote.totalNgn,
      reference,
      metadata: { purpose: intent.purpose, userId, quoteId: quote.quoteId },
      callbackUrl: this.callbackUrl(),
    });
    await this.storeIntent(reference, intent);
    return { ...result, amountNgn: quote.totalNgn, purpose: intent.purpose, quoteId: quote.quoteId };
  }

  /**
   * Process a Paystack webhook. Signature verification is mandatory, and all
   * effects are keyed by the Paystack `reference`, so redelivered events are
   * idempotent (wallet credits check the unique reference; order creation
   * checks the existing transaction first).
   */
  async handlePaystackWebhook(rawBody: Buffer | string, signature: string | undefined) {
    if (!this.paystack.verifyWebhookSignature(rawBody, signature)) {
      throw new UnauthorizedException('Invalid Paystack webhook signature');
    }

    let payload: PaystackWebhookPayload;
    try {
      payload = JSON.parse(rawBody.toString()) as PaystackWebhookPayload;
    } catch {
      return { received: true, processed: false, reason: 'invalid_json' };
    }

    const { event, data } = payload;
    if (event !== 'charge.success' || data?.status !== 'success' || !data.reference) {
      return { received: true, processed: false, reason: 'ignored', event };
    }

    if (data.currency && data.currency !== 'NGN') {
      return { received: true, processed: false, reason: 'unsupported_currency', reference: data.reference };
    }

    const paidNgn = Math.round(((data.amount ?? 0) / 100) * 100) / 100;
    const intent = await this.loadIntent(data.reference);
    const purpose = intent?.purpose ?? data.metadata?.purpose;
    const userId = intent?.userId ?? data.metadata?.userId;

    if (!purpose || !userId) {
      return { received: true, processed: false, reason: 'missing_intent', reference: data.reference };
    }

    if (purpose === 'wallet_topup') {
      const expected = intent?.amountNgn ?? paidNgn;
      if (paidNgn !== expected) {
        return { received: true, processed: false, reason: 'amount_mismatch', reference: data.reference };
      }
      await this.wallet.credit({
        userId,
        amountNgn: paidNgn,
        type: 'WALLET_TOPUP',
        reference: data.reference,
        gateway: 'PAYSTACK',
        metadata: { channel: data.channel, purpose },
      });
    } else {
      const quoteId = intent?.quoteId ?? data.metadata?.quoteId;
      if (!quoteId) {
        return { received: true, processed: false, reason: 'missing_quote', reference: data.reference };
      }
      const quote = intent?.quote ?? (await this.orders.getLockedQuote(userId, quoteId));
      if (paidNgn !== quote.totalNgn) {
        return { received: true, processed: false, reason: 'amount_mismatch', reference: data.reference };
      }
      await this.orders.createFromQuotePaidExternally(quote, data.reference, 'PAYSTACK');
    }

    await this.redis.del(`payments:intent:${data.reference}`);
    return { received: true, processed: true, reference: data.reference, purpose };
  }

  private async userEmail(userId: string): Promise<string> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { email: true },
    });
    return user.email;
  }

  private callbackUrl(): string | undefined {
    return (
      this.config.get<string>('PAYSTACK_CALLBACK_URL') ??
      `${this.config.get<string>('WEB_ORIGIN') ?? 'http://localhost:3000'}/payments/callback`
    );
  }

  private async storeIntent(reference: string, intent: PaymentIntent): Promise<void> {
    await this.redis.set(`payments:intent:${reference}`, JSON.stringify(intent), 'EX', INTENT_TTL_SECONDS);
  }

  private async loadIntent(reference: string): Promise<PaymentIntent | null> {
    const raw = await this.redis.get(`payments:intent:${reference}`);
    return raw ? (JSON.parse(raw) as PaymentIntent) : null;
  }
}
