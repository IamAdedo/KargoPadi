import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { SHIPPING_LINES } from '@kargopadi/shared';
import { CurrentUser, JwtAuthGuard, type AuthenticatedUser } from '../auth/auth.guards.js';
import { parseBody } from '../common/zod.js';
import { ParcelsService } from './parcels.service.js';

const estimateSchema = z.object({
  warehouseItemIds: z.array(z.string()).min(1),
});

const createParcelSchema = z.object({
  warehouseItemIds: z.array(z.string()).min(1),
  shippingLine: z.enum(SHIPPING_LINES),
  deliveryAddress: z.object({
    fullName: z.string().min(1),
    phone: z.string().min(7),
    addressLine: z.string().min(1),
    city: z.string().min(1),
    state: z.string().min(1),
  }),
});

@Controller()
@UseGuards(JwtAuthGuard)
export class ParcelsController {
  constructor(private readonly parcels: ParcelsService) {}

  /** GET /api/v1/locker - QC-ready items in the virtual warehouse locker. */
  @Get('locker')
  locker(@CurrentUser() user: AuthenticatedUser) {
    return this.parcels.locker(user.sub);
  }

  /** POST /api/v1/parcels/estimate - Stage 2 freight options for selected items. */
  @Post('parcels/estimate')
  estimate(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    return this.parcels.estimate(user.sub, parseBody(estimateSchema, body).warehouseItemIds);
  }

  /** POST /api/v1/parcels - consolidate items into a parcel and pay freight from the wallet. */
  @Post('parcels')
  create(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    return this.parcels.create(user.sub, parseBody(createParcelSchema, body));
  }

  @Get('parcels')
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.parcels.list(user.sub);
  }

  @Get('parcels/:id')
  getOne(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.parcels.getOne(user.sub, id);
  }
}
