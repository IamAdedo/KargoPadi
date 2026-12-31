import { describe, expect, it, vi } from 'vitest';
import { OrdersService } from './orders.service.js';

function orderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'order-1',
    userId: 'user-1',
    platform: 'TAOBAO',
    status: 'QC_READY',
    skuName: 'Black / M',
    totalNgn: 15000,
    warehouseItems: [{ inspectedAt: new Date() }],
    ...overrides,
  };
}

function setup(order = orderRow()) {
  const wallet = { credit: vi.fn(async () => ({ id: 'tx-refund' })) };
  const prisma = {
    order: {
      findFirst: vi.fn(async () => order),
      findUniqueOrThrow: vi.fn(async () => order),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...order, ...data })),
    },
    supportTicket: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'ticket-1',
        status: 'OPEN',
        ...data,
      })),
    },
    ticketMessage: { create: vi.fn(async () => ({})) },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
  };
  const service = new OrdersService(
    prisma as never,
    {} as never,
    wallet as never,
    { tryDispatchOrder: vi.fn(async () => undefined) } as never,
    { get: async () => null, del: async () => 0 } as never,
  );
  return { service, prisma, wallet };
}

describe('OrdersService.afterSales', () => {
  it('opens a return ticket inside the 72h QC window', async () => {
    const { service, prisma } = setup();
    const result = await service.afterSales('user-1', 'order-1', { reason: 'Wrong colour' });

    expect(result.ticketId).toBe('ticket-1');
    expect(prisma.ticketMessage.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ body: 'Wrong colour' }) }),
    );
  });

  it('rejects after-sales before QC and after the window closes', async () => {
    const notReady = setup(orderRow({ status: 'IN_WAREHOUSE' }));
    await expect(
      notReady.service.afterSales('user-1', 'order-1', { reason: 'Wrong colour' }),
    ).rejects.toThrow('only available after QC');

    const expired = setup(
      orderRow({ warehouseItems: [{ inspectedAt: new Date(Date.now() - 100 * 60 * 60 * 1000) }] }),
    );
    await expect(
      expired.service.afterSales('user-1', 'order-1', { reason: 'Wrong colour' }),
    ).rejects.toThrow('window');
  });
});

describe('OrdersService.adminRefund', () => {
  it('credits the full Stage 1 total and marks the order REFUNDED', async () => {
    const { service, wallet } = setup(orderRow({ status: 'PAID_QUEUED' }));

    const result = await service.adminRefund('order-1', 'Seller cancelled');

    expect(result.status).toBe('REFUNDED');
    expect(wallet.credit).toHaveBeenCalledWith(
      expect.objectContaining({
        amountNgn: 15000,
        type: 'REFUND',
        reference: 'refund-order-1',
      }),
      expect.anything(),
    );
  });

  it('is idempotent for already-refunded orders', async () => {
    const { service, wallet } = setup(orderRow({ status: 'REFUNDED' }));

    const result = await service.adminRefund('order-1', 'again');

    expect(result.status).toBe('REFUNDED');
    expect(wallet.credit).not.toHaveBeenCalled();
  });
});
