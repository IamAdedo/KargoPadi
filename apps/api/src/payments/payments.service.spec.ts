import type { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { PaystackService } from './paystack.service.js';
import { PaymentsService } from './payments.service.js';

const SECRET = 'sk_test_123';

function configWith(values: Record<string, string | undefined>) {
  return {
    get: (key: string) => values[key],
  } as unknown as ConfigService;
}

function sign(body: string): string {
  return createHmac('sha512', SECRET).update(body).digest('hex');
}

describe('PaystackService.verifyWebhookSignature', () => {
  const service = new PaystackService(configWith({ PAYSTACK_SECRET_KEY: SECRET }));

  it('accepts a correctly signed payload', () => {
    const body = '{"event":"charge.success"}';
    expect(service.verifyWebhookSignature(body, sign(body))).toBe(true);
  });

  it('rejects a tampered body or wrong signature', () => {
    const body = '{"event":"charge.success"}';
    expect(service.verifyWebhookSignature(body, sign('{"event":"other"}'))).toBe(false);
    expect(service.verifyWebhookSignature(body, 'deadbeef')).toBe(false);
  });

  it('rejects when the signature or secret is missing', () => {
    const body = '{}';
    expect(service.verifyWebhookSignature(body, undefined)).toBe(false);
    const unconfigured = new PaystackService(configWith({}));
    expect(unconfigured.verifyWebhookSignature(body, sign(body))).toBe(false);
    expect(unconfigured.isConfigured).toBe(false);
  });
});

describe('PaymentsService.handlePaystackWebhook', () => {
  function setup() {
    const wallet = { credit: vi.fn(async () => ({ id: 'tx-1' })) };
    const orders = { createFromQuotePaidExternally: vi.fn(async () => ({ createdOrder: true })) };
    const paystack = { verifyWebhookSignature: vi.fn(() => true) };
    const store = new Map<string, string>();
    const redis = {
      get: vi.fn(async (key: string) => store.get(key) ?? null),
      set: vi.fn(async (key: string, value: string) => {
        store.set(key, value);
        return 'OK';
      }),
      del: vi.fn(async (key: string) => {
        store.delete(key);
        return 1;
      }),
    };
    const service = new PaymentsService(
      {} as never,
      paystack as never,
      wallet as never,
      orders as never,
      configWith({ WEB_ORIGIN: 'http://localhost:3000' }),
      redis as never,
    );
    return { service, wallet, orders, redis, store };
  }

  function successBody(overrides: Record<string, unknown> = {}): string {
    return JSON.stringify({
      event: 'charge.success',
      data: {
        reference: 'kp-topup-ref-1',
        status: 'success',
        amount: 500000, // kobo = NGN 5,000
        currency: 'NGN',
        channel: 'card',
        metadata: { purpose: 'wallet_topup', userId: 'user-1' },
        ...overrides,
      },
    });
  }

  it('credits the wallet on a successful top-up webhook', async () => {
    const { service, wallet } = setup();

    const result = await service.handlePaystackWebhook(successBody(), 'sig');

    expect(result).toMatchObject({ processed: true, purpose: 'wallet_topup' });
    expect(wallet.credit).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        amountNgn: 5000,
        type: 'WALLET_TOPUP',
        reference: 'kp-topup-ref-1',
        gateway: 'PAYSTACK',
      }),
    );
  });

  it('re-passes the same reference on redelivery so credits stay idempotent', async () => {
    const { service, wallet } = setup();
    const body = successBody();

    await service.handlePaystackWebhook(body, 'sig');
    await service.handlePaystackWebhook(body, 'sig');

    const references = wallet.credit.mock.calls.map((call) => call[0].reference);
    expect(references).toEqual(['kp-topup-ref-1', 'kp-topup-ref-1']);
  });

  it('ignores non-success events', async () => {
    const { service, wallet } = setup();
    const body = JSON.stringify({ event: 'charge.failed', data: { reference: 'r', status: 'failed' } });

    const result = await service.handlePaystackWebhook(body, 'sig');

    expect(result.processed).toBe(false);
    expect(wallet.credit).not.toHaveBeenCalled();
  });

  it('rejects invalid signatures before doing any work', async () => {
    const { service, wallet } = setup();
    const rejecting = new PaymentsService(
      {} as never,
      { verifyWebhookSignature: () => false } as never,
      wallet as never,
      {} as never,
      configWith({}),
      { get: async () => null, del: async () => 0 } as never,
    );

    await expect(rejecting.handlePaystackWebhook(successBody(), 'bad')).rejects.toThrow(
      'Invalid Paystack webhook signature',
    );
    expect(wallet.credit).not.toHaveBeenCalled();
  });
});
