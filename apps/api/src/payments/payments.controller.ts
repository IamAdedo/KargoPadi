import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { CurrentUser, JwtAuthGuard, type AuthenticatedUser } from '../auth/auth.guards.js';
import { parseBody } from '../common/zod.js';
import { PaymentsService } from './payments.service.js';

const topUpSchema = z.object({
  amountNgn: z.number().positive().max(10_000_000),
});

const orderPaymentSchema = z.object({
  quoteId: z.uuid(),
});

@Controller()
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  /** POST /api/v1/payments/paystack/top-up - hosted checkout for wallet funding. */
  @Post('payments/paystack/top-up')
  @UseGuards(JwtAuthGuard)
  topUp(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    return this.payments.initializeTopUp(user.sub, parseBody(topUpSchema, body).amountNgn);
  }

  /** POST /api/v1/payments/paystack/order - hosted checkout for a locked Stage 1 quote. */
  @Post('payments/paystack/order')
  @UseGuards(JwtAuthGuard)
  order(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    return this.payments.initializeOrderPayment(user.sub, parseBody(orderPaymentSchema, body).quoteId);
  }

  /** POST /api/v1/webhooks/paystack - signature-verified, idempotent callback. */
  @Post('webhooks/paystack')
  webhook(@Req() request: Request) {
    const rawBody = (request as Request & { rawBody?: Buffer }).rawBody ?? Buffer.from(JSON.stringify(request.body ?? ''));
    const signatureHeader = request.headers['x-paystack-signature'];
    const signature = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;
    return this.payments.handlePaystackWebhook(rawBody, signature);
  }
}
