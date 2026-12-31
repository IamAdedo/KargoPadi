import type { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { SettingsService } from './settings.service.js';

function setup(rows: Array<{ key: string; value: unknown }> = []) {
  const store = new Map(rows.map((row) => [row.key, row.value]));
  const prisma = {
    systemSetting: {
      findMany: vi.fn(async () => [...store.entries()].map(([key, value]) => ({ key, value }))),
      upsert: vi.fn(async ({ create }: { create: { key: string; value: unknown } }) => {
        store.set(create.key, create.value);
        return create;
      }),
    },
  };
  const config = {
    get: (key: string) =>
      ({ RMB_TO_NGN_RATE: '210', FX_SPREAD_PERCENT: '2', COMMISSION_PERCENT: '4', MIN_SERVICE_FEE_NGN: '300' })[key],
  } as unknown as ConfigService;
  const service = new SettingsService(prisma as never, config);
  return { service, prisma, store };
}

describe('SettingsService', () => {
  it('falls back to env values when no settings are stored', async () => {
    const { service } = setup();
    await expect(service.getPricingConfig()).resolves.toEqual({
      fxRateNgnPerRmb: 210,
      fxSpreadPct: 2,
      commissionPct: 4,
      minimumFeeNgn: 300,
    });
  });

  it('prefers stored settings over env values', async () => {
    const { service } = setup([{ key: 'RMB_TO_NGN_RATE', value: 260 }]);
    const config = await service.getPricingConfig();
    expect(config.fxRateNgnPerRmb).toBe(260);
    expect(config.fxSpreadPct).toBe(2);
  });

  it('upserts only the provided fields and records who changed them', async () => {
    const { service, prisma } = setup();
    await service.updatePricingSettings('admin-1', { fxRateNgnPerRmb: 255, commissionPct: 6 });

    expect(prisma.systemSetting.upsert).toHaveBeenCalledTimes(2);
    expect(prisma.systemSetting.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ key: 'RMB_TO_NGN_RATE', value: 255, updatedBy: 'admin-1' }),
      }),
    );
    const effective = await service.getPricingConfig();
    expect(effective.fxRateNgnPerRmb).toBe(255);
    expect(effective.commissionPct).toBe(6);
  });

  it('rejects out-of-range values', async () => {
    const { service } = setup();
    await expect(service.updatePricingSettings('a', { fxRateNgnPerRmb: 0 })).rejects.toThrow(
      'greater than 0',
    );
    await expect(service.updatePricingSettings('a', { commissionPct: 150 })).rejects.toThrow(
      'between 0 and 100',
    );
    await expect(service.updatePricingSettings('a', { minimumFeeNgn: -1 })).rejects.toThrow(
      'cannot be negative',
    );
  });
});
