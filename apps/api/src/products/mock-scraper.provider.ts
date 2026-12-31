import { Injectable } from '@nestjs/common';
import type { Platform } from '@kargopadi/shared';
import type { ScrapedProduct, ScraperProvider } from './product.types.js';

function hash(input: string): number {
  let h = 0;
  for (const char of input) {
    h = (h * 31 + char.charCodeAt(0)) >>> 0;
  }
  return h;
}

const SKU_PRESETS = [
  { name: 'Black / M', props: { color: 'Black', size: 'M' } },
  { name: 'White / L', props: { color: 'White', size: 'L' } },
  { name: 'Blue / XL', props: { color: 'Blue', size: 'XL' } },
  { name: 'Red / S', props: { color: 'Red', size: 'S' } },
];

/**
 * Deterministic fake scraper used until a commercial Scraper API
 * (TMAPI / OneBound) is configured via SCRAPER_API_KEY.
 */
@Injectable()
export class MockScraperProvider implements ScraperProvider {
  readonly name = 'mock';

  async fetchProduct(platform: Platform, itemId: string, sourceUrl: string): Promise<ScrapedProduct> {
    const seed = hash(itemId);
    const basePrice = 19 + (seed % 120);
    const skuCount = 2 + (seed % 3);

    return {
      platform,
      itemId,
      sourceUrl,
      titleZh: `【模拟商品】${platform} 商品 ${itemId}`,
      images: [1, 2, 3].map((n) => `https://picsum.photos/seed/${itemId}-${n}/800/800`),
      skus: Array.from({ length: skuCount }, (_, i) => {
        const preset = SKU_PRESETS[i % SKU_PRESETS.length];
        return {
          skuId: `${itemId}-sku-${i + 1}`,
          name: preset.name,
          priceRmb: Math.round((basePrice + i * 5) * 100) / 100,
          stock: 10 + ((seed >>> (i * 8)) % 90),
          props: preset.props,
        };
      }),
      minOrderQty: platform === 'ALIBABA_1688' ? 2 : 1,
      domesticShippingRmb: platform === 'ALIBABA_1688' ? 8 : 0,
      cargoType: seed % 7 === 0 ? 'SPECIAL' : 'GENERAL',
    };
  }
}
