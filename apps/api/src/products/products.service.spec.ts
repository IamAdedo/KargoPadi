import type { ConfigService } from '@nestjs/config';
import type { Platform } from '@kargopadi/shared';
import type { Redis } from 'ioredis';
import { describe, expect, it, vi } from 'vitest';
import type { ScraperProvider } from './product.types.js';
import { ProductsService } from './products.service.js';
import type { TranslationService } from './translation.service.js';

const pricingEnv: Record<string, string> = {
  RMB_TO_NGN_RATE: '200',
  FX_SPREAD_PERCENT: '0',
  COMMISSION_PERCENT: '5',
  MIN_SERVICE_FEE_NGN: '100',
};

const configStub = {
  get: (key: string, defaultValue?: unknown) => pricingEnv[key] ?? defaultValue,
} as unknown as ConfigService;

const translationStub = {
  translateToEnglish: async (text: string) => `EN:${text}`,
} as unknown as TranslationService;

function createProvider() {
  const fetchProduct = vi.fn(
    async (platform: Platform, itemId: string, sourceUrl: string) => ({
      platform,
      itemId,
      sourceUrl,
      titleZh: '测试商品',
      images: ['https://example.com/a.jpg'],
      skus: [{ skuId: 's1', name: 'Black / M', priceRmb: 100, stock: 5, props: {} }],
      minOrderQty: 1,
      domesticShippingRmb: 0,
      cargoType: 'GENERAL' as const,
    }),
  );
  return { provider: { name: 'test', fetchProduct } satisfies ScraperProvider, fetchProduct };
}

function createRedis(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
      return 'OK';
    }),
  };
}

describe('ProductsService', () => {
  it('parses a product, prices SKUs in NGN and caches the result', async () => {
    const { provider } = createProvider();
    const redis = createRedis();
    const service = new ProductsService(
      configStub,
      provider,
      translationStub,
      redis as unknown as Redis,
    );

    const result = await service.parse('https://item.taobao.com/item.htm?id=123456');

    expect(result.platform).toBe('TAOBAO');
    expect(result.titleEn).toBe('EN:测试商品');
    expect(result.cached).toBe(false);
    // 100 RMB * 200 NGN/RMB = 20,000; 5% commission = 1,000; total = 21,000.
    expect(result.skus[0].quote.totalNgn).toBe(21000);
    expect(redis.set).toHaveBeenCalledTimes(1);
    expect(redis.store.has('products:parse:TAOBAO:123456')).toBe(true);
  });

  it('serves cached products without calling the scraper', async () => {
    const { provider, fetchProduct } = createProvider();
    const cachedPayload = {
      platform: 'TAOBAO',
      itemId: '123456',
      sourceUrl: 'https://item.taobao.com/item.htm?id=123456',
      titleZh: '缓存',
      titleEn: 'cached',
      images: [],
      cargoType: 'GENERAL',
      minOrderQty: 1,
      domesticShippingRmb: 0,
      skus: [],
      pricingConfig: {},
      cached: false,
    };
    const service = new ProductsService(
      configStub,
      provider,
      translationStub,
      createRedis({ 'products:parse:TAOBAO:123456': JSON.stringify(cachedPayload) }) as unknown as Redis,
    );

    const result = await service.parse('https://item.taobao.com/item.htm?id=123456');

    expect(result.cached).toBe(true);
    expect(result.titleEn).toBe('cached');
    expect(fetchProduct).not.toHaveBeenCalled();
  });

  it('rejects links from unsupported sites', async () => {
    const { provider } = createProvider();
    const service = new ProductsService(
      configStub,
      provider,
      translationStub,
      createRedis() as unknown as Redis,
    );

    await expect(service.parse('https://example.com/product/1')).rejects.toThrow('Unsupported URL');
  });
});
