import { describe, expect, it, vi } from 'vitest';
import { TicketsService } from './tickets.service.js';

function setup(ticketOverrides: Record<string, unknown> = {}) {
  const ticket = {
    id: 'ticket-1',
    userId: 'user-1',
    orderId: null,
    parcelId: null,
    subject: 'Where is my parcel?',
    status: 'OPEN',
    createdAt: new Date(),
    messages: [
      { id: 'm1', senderRole: 'CUSTOMER', body: 'hi', attachments: [], createdAt: new Date() },
    ],
    ...ticketOverrides,
  };
  const prisma = {
    order: { findFirst: vi.fn(async () => ({ id: 'order-1' })) },
    parcel: { findFirst: vi.fn(async () => ({ id: 'parcel-1' })) },
    supportTicket: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...ticket, ...data })),
      findMany: vi.fn(async () => [ticket]),
      findUnique: vi.fn(async () => ticket),
      findUniqueOrThrow: vi.fn(async () => ticket),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...ticket, ...data })),
    },
    ticketMessage: { create: vi.fn(async () => ({})) },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
  };
  const service = new TicketsService(prisma as never);
  return { service, prisma, ticket };
}

describe('TicketsService', () => {
  it('creates a ticket with the first customer message', async () => {
    const { service, prisma } = setup();
    const created = await service.create('user-1', { subject: 'Help', body: 'Need help', orderId: 'order-1' });

    expect(created.id).toBe('ticket-1');
    expect(prisma.ticketMessage.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ senderRole: 'CUSTOMER', body: 'Need help' }),
      }),
    );
  });

  it('blocks customers from other users tickets but allows agents', async () => {
    const { service } = setup();
    await expect(service.getOne('user-2', 'ticket-1', 'CUSTOMER')).rejects.toThrow('access');
    await expect(service.getOne('agent-1', 'ticket-1', 'SUPPORT_AGENT')).resolves.toMatchObject({
      id: 'ticket-1',
    });
  });

  it('marks agent replies as PENDING and customer replies as OPEN', async () => {
    const { service, prisma } = setup();
    await service.addMessage('agent-1', 'SUPPORT_AGENT', 'ticket-1', 'We are checking');
    expect(prisma.supportTicket.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'PENDING' } }),
    );

    await service.addMessage('user-1', 'CUSTOMER', 'ticket-1', 'Thanks');
    expect(prisma.supportTicket.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'OPEN' } }),
    );
  });

  it('rejects messages on closed tickets', async () => {
    const { service } = setup({ status: 'CLOSED' });
    await expect(service.addMessage('user-1', 'CUSTOMER', 'ticket-1', 'hello')).rejects.toThrow('closed');
  });
});
