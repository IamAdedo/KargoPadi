import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service.js';

export const PRICING_SETTING_KEYS = {
  fxRate: 'RMB_TO_NGN_RATE',
  fxSpreadPct: 'FX_SPREAD_PERCENT',
  commissionPct: 'COMMISSION_PERCENT',
  minimumFeeNgn: 'MIN_SERVICE_FEE_NGN',
} as const;

export interface PricingConfig {
  fxRateNgnPerRmb: number;
  fxSpreadPct: number;
  commissionPct: number;
  minimumFeeNgn: number;
}

export interface PricingConfigUpdate {
  fxRateNgnPerRmb?: number;
  fxSpreadPct?: number;
  commissionPct?: number;
  minimumFeeNgn?: number;
}

const CACHE_TTL_MS = 30_000;

@Injectable()
export class SettingsService {
  private cache: { values: Map<string, unknown>; expiresAt: number } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  /** Effective pricing config: `system_settings` overrides env defaults. */
  async getPricingConfig(): Promise<PricingConfig> {
    const values = await this.all();
    return {
      fxRateNgnPerRmb: this.numberValue(values, PRICING_SETTING_KEYS.fxRate, 'RMB_TO_NGN_RATE', 220),
      fxSpreadPct: this.numberValue(values, PRICING_SETTING_KEYS.fxSpreadPct, 'FX_SPREAD_PERCENT', 2.5),
      commissionPct: this.numberValue(values, PRICING_SETTING_KEYS.commissionPct, 'COMMISSION_PERCENT', 5),
      minimumFeeNgn: this.numberValue(values, PRICING_SETTING_KEYS.minimumFeeNgn, 'MIN_SERVICE_FEE_NGN', 500),
    };
  }

  /** All pricing settings as currently effective, for the admin panel. */
  async listPricingSettings() {
    const config = await this.getPricingConfig();
    return {
      RMB_TO_NGN_RATE: config.fxRateNgnPerRmb,
      FX_SPREAD_PERCENT: config.fxSpreadPct,
      COMMISSION_PERCENT: config.commissionPct,
      MIN_SERVICE_FEE_NGN: config.minimumFeeNgn,
    };
  }

  /** Generic numeric setting: `system_settings` value, else env, else fallback. */
  async getNumberSetting(key: string, fallback: number): Promise<number> {
    const values = await this.all();
    return this.numberValue(values, key, key, fallback);
  }

  /** Upsert pricing settings (FR-7.1). Only provided fields change. */
  async updatePricingSettings(updatedBy: string, update: PricingConfigUpdate) {    const entries: Array<[string, number | undefined]> = [
      [PRICING_SETTING_KEYS.fxRate, update.fxRateNgnPerRmb],
      [PRICING_SETTING_KEYS.fxSpreadPct, update.fxSpreadPct],
      [PRICING_SETTING_KEYS.commissionPct, update.commissionPct],
      [PRICING_SETTING_KEYS.minimumFeeNgn, update.minimumFeeNgn],
    ];

    for (const [key, value] of entries) {
      if (value === undefined) continue;
      this.assertValid(key, value);
      await this.prisma.systemSetting.upsert({
        where: { key },
        update: { value, updatedBy },
        create: { key, value, updatedBy },
      });
    }

    this.cache = null;
    return this.listPricingSettings();
  }

  private assertValid(key: string, value: number): void {
    if (!Number.isFinite(value)) {
      throw new BadRequestException(`${key} must be a number`);
    }
    if (key === PRICING_SETTING_KEYS.fxRate && value <= 0) {
      throw new BadRequestException('RMB_TO_NGN_RATE must be greater than 0');
    }
    if (
      (key === PRICING_SETTING_KEYS.fxSpreadPct || key === PRICING_SETTING_KEYS.commissionPct) &&
      (value < 0 || value > 100)
    ) {
      throw new BadRequestException(`${key} must be between 0 and 100`);
    }
    if (key === PRICING_SETTING_KEYS.minimumFeeNgn && value < 0) {
      throw new BadRequestException('MIN_SERVICE_FEE_NGN cannot be negative');
    }
  }

  private async all(): Promise<Map<string, unknown>> {
    if (this.cache && this.cache.expiresAt > Date.now()) return this.cache.values;

    const rows = await this.prisma.systemSetting.findMany();
    const values = new Map(rows.map((row) => [row.key, row.value]));
    this.cache = { values, expiresAt: Date.now() + CACHE_TTL_MS };
    return values;
  }

  private numberValue(
    values: Map<string, unknown>,
    settingKey: string,
    envKey: string,
    fallback: number,
  ): number {
    const stored = values.get(settingKey);
    if (typeof stored === 'number' && Number.isFinite(stored)) return stored;
    const fromEnv = Number(this.config.get(envKey));
    return Number.isFinite(fromEnv) && this.config.get(envKey) !== undefined ? fromEnv : fallback;
  }
}
