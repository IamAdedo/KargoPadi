import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import {
  CurrentUser,
  JwtAuthGuard,
  Roles,
  RolesGuard,
  type AuthenticatedUser,
} from '../auth/auth.guards.js';
import { parseBody } from '../common/zod.js';
import { SettingsService } from './settings.service.js';

const updateSettingsSchema = z.object({
  fxRateNgnPerRmb: z.number().positive().optional(),
  fxSpreadPct: z.number().min(0).max(100).optional(),
  commissionPct: z.number().min(0).max(100).optional(),
  minimumFeeNgn: z.number().nonnegative().optional(),
});

@Controller('admin/settings')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('SUPER_ADMIN')
export class AdminSettingsController {
  constructor(private readonly settings: SettingsService) {}

  /** GET /api/v1/admin/settings - effective FX/commission configuration. */
  @Get()
  list() {
    return this.settings.listPricingSettings();
  }

  /** PUT /api/v1/admin/settings - update FX/conmission configuration live. */
  @Put()
  update(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    return this.settings.updatePricingSettings(user.sub, parseBody(updateSettingsSchema, body));
  }
}
