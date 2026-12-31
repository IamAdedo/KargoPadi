import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Role } from '@kargopadi/shared';
import { PrismaService } from '../prisma/prisma.service.js';

export interface CreateTicketInput {
  subject: string;
  body: string;
  orderId?: string;
  parcelId?: string;
}

@Injectable()
export class TicketsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, input: CreateTicketInput) {
    if (input.orderId) {
      const order = await this.prisma.order.findFirst({
        where: { id: input.orderId, userId },
        select: { id: true },
      });
      if (!order) throw new NotFoundException('Order not found');
    }
    if (input.parcelId) {
      const parcel = await this.prisma.parcel.findFirst({
        where: { id: input.parcelId, userId },
        select: { id: true },
      });
      if (!parcel) throw new NotFoundException('Parcel not found');
    }

    const ticket = await this.prisma.$transaction(async (tx) => {
      const created = await tx.supportTicket.create({
        data: {
          userId,
          orderId: input.orderId,
          parcelId: input.parcelId,
          subject: input.subject,
          status: 'OPEN',
        },
      });
      await tx.ticketMessage.create({
        data: { ticketId: created.id, senderRole: 'CUSTOMER', body: input.body },
      });
      return created;
    });

    return this.getOne(userId, ticket.id);
  }

  async listForUser(userId: string) {
    const tickets = await this.prisma.supportTicket.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { messages: true } } },
    });
    return tickets.map(serializeTicket);
  }

  /** Admin/agent view: all tickets, optionally filtered by status. */
  async listAll(status?: string) {
    const tickets = await this.prisma.supportTicket.findMany({
      where: status ? { status: status as never } : undefined,
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { messages: true } } },
    });
    return tickets.map(serializeTicket);
  }

  async getOne(requesterId: string, ticketId: string, requesterRole: Role = 'CUSTOMER') {
    const ticket = await this.prisma.supportTicket.findUnique({
      where: { id: ticketId },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    });
    if (!ticket) throw new NotFoundException('Ticket not found');
    this.assertCanAccess(ticket.userId, requesterId, requesterRole);
    return {
      ...serializeTicket(ticket),
      messages: ticket.messages.map((message) => ({
        id: message.id,
        senderRole: message.senderRole,
        body: message.body,
        attachments: message.attachments,
        createdAt: message.createdAt,
      })),
    };
  }

  async addMessage(requesterId: string, requesterRole: Role, ticketId: string, body: string) {
    const ticket = await this.prisma.supportTicket.findUniqueOrThrow({ where: { id: ticketId } });
    this.assertCanAccess(ticket.userId, requesterId, requesterRole);
    if (ticket.status === 'CLOSED') {
      throw new BadRequestException('Ticket is closed');
    }

    const senderRole = requesterRole === 'CUSTOMER' ? 'CUSTOMER' : 'SUPPORT_AGENT';
    const nextStatus = senderRole === 'CUSTOMER' ? 'OPEN' : 'PENDING';

    await this.prisma.$transaction(async (tx) => {
      await tx.ticketMessage.create({ data: { ticketId, senderRole, body } });
      await tx.supportTicket.update({ where: { id: ticketId }, data: { status: nextStatus } });
    });
    return this.getOne(requesterId, ticketId, requesterRole);
  }

  async close(requesterId: string, requesterRole: Role, ticketId: string) {
    const ticket = await this.prisma.supportTicket.findUniqueOrThrow({ where: { id: ticketId } });
    this.assertCanAccess(ticket.userId, requesterId, requesterRole);
    const updated = await this.prisma.supportTicket.update({
      where: { id: ticketId },
      data: { status: 'CLOSED' },
    });
    return serializeTicket(updated);
  }

  private assertCanAccess(ownerId: string, requesterId: string, requesterRole: Role): void {
    if (ownerId === requesterId) return;
    if (requesterRole === 'SUPPORT_AGENT' || requesterRole === 'SUPER_ADMIN') return;
    throw new ForbiddenException('You do not have access to this ticket');
  }
}

export function serializeTicket(
  ticket: {
    id: string;
    userId: string;
    orderId: string | null;
    parcelId: string | null;
    subject: string;
    status: string;
    createdAt: Date;
    _count?: { messages: number };
  },
) {
  return {
    id: ticket.id,
    userId: ticket.userId,
    orderId: ticket.orderId,
    parcelId: ticket.parcelId,
    subject: ticket.subject,
    status: ticket.status,
    messageCount: ticket._count?.messages,
    createdAt: ticket.createdAt,
  };
}
