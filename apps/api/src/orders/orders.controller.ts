import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, JwtAuthGuard, type AuthenticatedUser } from '../auth/auth.guards.js';
import { parseBody } from '../common/zod.js';
import { OrdersService } from './orders.service.js';

const quoteSchema = z.object({
  sourceUrl: z.string().min(1, 'sourceUrl is required'),
  skuId: z.string().min(1, 'skuId is required'),
  quantity: z.number().int().positive().default(1),
});

const createOrderSchema = z.object({
  quoteId: z.uuid(),
});

@Controller('orders')
@UseGuards(JwtAuthGuard)
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  /** POST /api/v1/orders/quote - locked Stage 1 NGN total for a SKU selection. */
  @Post('quote')
  quote(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    return this.orders.quote(user.sub, parseBody(quoteSchema, body));
  }

  /** POST /api/v1/orders - create the order and pay it from the wallet. */
  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    const { quoteId } = parseBody(createOrderSchema, body);
    return this.orders.createFromQuote(user.sub, quoteId);
  }

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.orders.list(user.sub);
  }

  @Get(':id')
  getOne(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.orders.getOne(user.sub, id);
  }
}
