import type { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { FulfillmentService } from './fulfillment.service.js';
import type { FulfillmentClient } from './fulfillment.types.js';

const SECRET = 'partner-secret';

function configStub(): ConfigService {
  return { get: (key: string) => (key === 'FULFILLMENT_WEBHOOK_SECRET' ? SECRET : undefined) } as unknown as ConfigService;
}

function orderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'order-1',
    userId: 'user-1',
    platform: 'TAOBAO',
    externalItemId: '123456',
    skuId: 'sku-1',
    qty: 2,
    sourceUrl: 'https://item.taobao.com/item.htm?id=123456',
    status: 'PAID_QUEUED',
    partnerOrderId: null,
    ...overrides,
  };
}

function setup(order = orderRow(), client?: FulfillmentClient) {
  const update = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...order, ...data }));
  const prisma = {
    order: {
      findUniqueOrThrow: vi.fn(async () => order),
      findFirst: vi.fn(async () => order),
      update,
    },
    warehouseItem: {
      findFirst: vi.fn(async () => null),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'wi-1', ...data })),
      update: vi.fn(async () => ({})),
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
  };
  const service = new FulfillmentService(
    prisma as never,
    configStub(),
    client ?? { name: 'test', submitOrder: vi.fn(async () => ({ partnerOrderId: 'partner-1' })) },
  );
  return { service, prisma, update };
}

describe('FulfillmentService.dispatchOrder', () => {
  it('submits the order to the partner and stores the partner id', async () => {
    const submitOrder = vi.fn(async () => ({ partnerOrderId: 'partner-1' }));
    const { service, update } = setup(orderRow(), { name: 'test', submitOrder });

    const result = await service.dispatchOrder('order-1');

    expect(result).toMatchObject({ partnerOrderId: 'partner-1', attempts: 1 });
    expect(submitOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        externalOrderId: 'order-1',
        externalItemId: '123456',
        skuId: 'sku-1',
        quantity: 2,
        inspectionInstructions: expect.stringContaining('QC'),
      }),
    );
    expect(update).toHaveBeenCalledWith({ where: { id: 'order-1' }, data: { partnerOrderId: 'partner-1' } });
  });

  it('does not resubmit an already-dispatched order', async () => {
    const submitOrder = vi.fn(async () => ({ partnerOrderId: 'partner-1' }));
    const { service } = setup(orderRow({ partnerOrderId: 'partner-9' }), { name: 'test', submitOrder });

    const result = await service.dispatchOrder('order-1');

    expect(result).toMatchObject({ partnerOrderId: 'partner-9', alreadyDispatched: true });
    expect(submitOrder).not.toHaveBeenCalled();
  });

  it('retries with backoff until the partner accepts', async () => {
    let calls = 0;
    const submitOrder = vi.fn(async () => {
      calls += 1;
      if (calls < 3) throw new Error('partner timeout');
      return { partnerOrderId: 'partner-3' };
    });
    const { service } = setup(orderRow(), { name: 'flaky', submitOrder });

    const result = await service.dispatchOrder('order-1', { maxAttempts: 5, baseDelayMs: 1 });

    expect(result).toMatchObject({ partnerOrderId: 'partner-3', attempts: 3 });
  });

  it('throws after exhausting attempts without storing a partner id', async () => {
    const submitOrder = vi.fn(async () => {
      throw new Error('partner down');
    });
    const { service, update } = setup(orderRow(), { name: 'down', submitOrder });

    await expect(
      service.dispatchOrder('order-1', { maxAttempts: 2, baseDelayMs: 1 }),
    ).rejects.toThrow('partner down');
    expect(update).not.toHaveBeenCalled();
  });
});

describe('FulfillmentService.handleWebhook', () => {
  const sign = (body: string) => createHmac('sha256', SECRET).update(body).digest('hex');

  it('advances status and records warehouse/QC data', async () => {
    const { service, prisma } = setup(orderRow({ status: 'IN_WAREHOUSE', partnerOrderId: 'partner-1' }));
    const payload = {
      partnerOrderId: 'partner-1',
      status: 'QC_READY' as const,
      warehouseItem: { weightGrams: 450, dimensionsCm: '20x15x10', qcMediaUrls: ['https://img/qc1.jpg'] },
    };
    const body = JSON.stringify(payload);

    const result = await service.handleWebhook(payload, sign(body), body);

    expect(result).toEqual({ orderId: 'order-1', status: 'QC_READY' });
    expect(prisma.order.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'QC_READY' } }),
    );
    expect(prisma.warehouseItem.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ orderId: 'order-1', weightGrams: 450 }),
      }),
    );
  });

  it('rejects bad signatures and backwards transitions', async () => {
    const { service } = setup(orderRow({ status: 'QC_READY', partnerOrderId: 'partner-1' }));
    const payload = { partnerOrderId: 'partner-1', status: 'PAID_QUEUED' as const };
    const body = JSON.stringify(payload);

    await expect(service.handleWebhook(payload, 'bad', body)).rejects.toThrow('Invalid fulfillment webhook signature');
    await expect(service.handleWebhook(payload, sign(body), body)).rejects.toThrow('Invalid status transition');
  });
});
