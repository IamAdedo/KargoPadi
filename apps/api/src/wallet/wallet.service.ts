import { ConflictException, Injectable } from '@nestjs/common';
import type { PaymentGateway, TransactionType } from '@kargopadi/shared';
import type { Prisma, Transaction } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

type Tx = Prisma.TransactionClient;

export interface LedgerEntry {
  userId: string;
  amountNgn: number;
  type: TransactionType;
  /** Unique idempotency reference (gateway ref, quote id, ...). */
  reference: string;
  gateway: PaymentGateway;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class WalletService {
  constructor(private readonly prisma: PrismaService) {}

  async balance(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { walletNgn: true },
    });
    return { walletNgn: Number(user.walletNgn) };
  }

  async history(userId: string, limit = 20) {
    const rows = await this.prisma.transaction.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.map(serializeTransaction);
  }

  /** Credit the wallet. Idempotent per unique reference. */
  async credit(entry: LedgerEntry, tx?: Tx): Promise<Transaction> {
    const client: Tx = tx ?? this.prisma;
    const existing = await client.transaction.findUnique({ where: { reference: entry.reference } });
    if (existing) return existing;
    return this.apply(entry, 1, client);
  }

  /** Debit the wallet. Throws (and rolls back) when the balance would go negative. */
  async debit(entry: LedgerEntry, tx?: Tx): Promise<Transaction> {
    const client: Tx = tx ?? this.prisma;
    const existing = await client.transaction.findUnique({ where: { reference: entry.reference } });
    if (existing) return existing;
    return this.apply(entry, -1, client);
  }

  private async apply(entry: LedgerEntry, direction: 1 | -1, client: Tx): Promise<Transaction> {
    const amount = Math.round(entry.amountNgn * 100) / 100;
    if (amount <= 0) throw new ConflictException('Amount must be positive');

    const run = async (tx: Tx): Promise<Transaction> => {
      const user = await tx.user.update({
        where: { id: entry.userId },
        data: { walletNgn: { increment: direction * amount } },
      });
      if (Number(user.walletNgn) < 0) {
        throw new ConflictException('Insufficient wallet balance');
      }
      return tx.transaction.create({
        data: {
          userId: entry.userId,
          type: entry.type,
          amountNgn: direction * amount,
          reference: entry.reference,
          gateway: entry.gateway,
          metadataJson: entry.metadata as Prisma.InputJsonValue | undefined,
          status: 'SUCCESS',
        },
      });
    };

    // Only own the transaction when the caller did not provide one.
    return client === this.prisma ? this.prisma.$transaction(run) : run(client);
  }
}

export function serializeTransaction(transaction: Transaction) {
  return {
    id: transaction.id,
    type: transaction.type,
    amountNgn: Number(transaction.amountNgn),
    reference: transaction.reference,
    gateway: transaction.gateway,
    status: transaction.status,
    metadata: transaction.metadataJson,
    createdAt: transaction.createdAt,
  };
}
