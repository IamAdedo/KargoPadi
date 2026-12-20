import { Body, Controller, ForbiddenException, Get, Post, UseGuards } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { CurrentUser, JwtAuthGuard, type AuthenticatedUser } from '../auth/auth.guards.js';
import { parseBody } from '../common/zod.js';
import { WalletService } from './wallet.service.js';

const devCreditSchema = z.object({
  amountNgn: z.number().positive().max(1_000_000),
});

@Controller('wallet')
@UseGuards(JwtAuthGuard)
export class WalletController {
  constructor(private readonly wallet: WalletService) {}

  @Get()
  async summary(@CurrentUser() user: AuthenticatedUser) {
    const [balance, history] = await Promise.all([
      this.wallet.balance(user.sub),
      this.wallet.history(user.sub),
    ]);
    return { ...balance, history };
  }

  /**
   * Development-only wallet funding so the checkout flow can be exercised
   * locally without Paystack keys. Disabled in production.
   */
  @Post('dev-credit')
  async devCredit(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    if (process.env.NODE_ENV === 'production') {
      throw new ForbiddenException('Not available in production');
    }
    const { amountNgn } = parseBody(devCreditSchema, body);
    const transaction = await this.wallet.credit({
      userId: user.sub,
      amountNgn,
      type: 'WALLET_TOPUP',
      reference: `dev-${randomUUID()}`,
      gateway: 'MANUAL',
    });
    return { id: transaction.id, amountNgn: Number(transaction.amountNgn) };
  }
}
