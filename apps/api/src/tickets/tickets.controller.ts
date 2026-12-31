import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import {
  CurrentUser,
  JwtAuthGuard,
  Roles,
  RolesGuard,
  type AuthenticatedUser,
} from '../auth/auth.guards.js';
import { parseBody } from '../common/zod.js';
import { TicketsService } from './tickets.service.js';

const createTicketSchema = z.object({
  subject: z.string().min(3).max(200),
  body: z.string().min(1),
  orderId: z.string().optional(),
  parcelId: z.string().optional(),
});

const addMessageSchema = z.object({
  body: z.string().min(1),
});

@Controller('tickets')
@UseGuards(JwtAuthGuard)
export class TicketsController {
  constructor(private readonly tickets: TicketsService) {}

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    return this.tickets.create(user.sub, parseBody(createTicketSchema, body));
  }

  @Get()
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.tickets.listForUser(user.sub);
  }

  @Get(':id')
  getOne(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.tickets.getOne(user.sub, id, user.role);
  }

  @Post(':id/messages')
  addMessage(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() body: unknown) {
    return this.tickets.addMessage(user.sub, user.role, id, parseBody(addMessageSchema, body).body);
  }

  @Post(':id/close')
  close(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.tickets.close(user.sub, user.role, id);
  }
}

@Controller('admin/tickets')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('SUPPORT_AGENT', 'SUPER_ADMIN')
export class AdminTicketsController {
  constructor(private readonly tickets: TicketsService) {}

  @Get()
  list(@Query('status') status?: string) {
    return this.tickets.listAll(status);
  }
}
