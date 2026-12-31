import { Body, Controller, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { ORDER_STATUSES } from '@kargopadi/shared';
import { JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards.js';
import { parseBody } from '../common/zod.js';
import { FulfillmentService, type FulfillmentWebhookPayload } from './fulfillment.service.js';

const fulfillmentWebhookSchema = z.object({
  partnerOrderId: z.string().min(1),
  status: z.enum(ORDER_STATUSES),
  trackingNumber: z.string().optional(),
  warehouseItem: z
    .object({
      weightGrams: z.number().int().positive().optional(),
      dimensionsCm: z.string().optional(),
      qcMediaUrls: z.array(z.string()).optional(),
    })
    .optional(),
});

@Controller()
export class FulfillmentController {
  constructor(private readonly fulfillment: FulfillmentService) {}

  /** POST /api/v1/webhooks/fulfillment - partner status and QC callback. */
  @Post('webhooks/fulfillment')
  webhook(@Req() request: Request, @Body() body: unknown) {
    const payload = parseBody(fulfillmentWebhookSchema, body) as FulfillmentWebhookPayload;
    const rawBody =
      (request as Request & { rawBody?: Buffer }).rawBody ?? Buffer.from(JSON.stringify(body ?? ''));
    const signatureHeader = request.headers['x-fulfillment-signature'];
    const signature = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;
    return this.fulfillment.handleWebhook(payload, signature, rawBody);
  }

  /** POST /api/v1/admin/orders/:id/dispatch - (re)submit a paid order to the partner. */
  @Post('admin/orders/:id/dispatch')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN')
  dispatch(@Param('id') id: string) {
    return this.fulfillment.dispatchOrder(id);
  }
}
