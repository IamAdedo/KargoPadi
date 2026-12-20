import type { CargoType, Platform } from '@kargopadi/shared';

export type { ParsedProduct, ParsedSku } from '@kargopadi/shared';

/** Raw product data as returned by a scraper provider, before translation/pricing. */
export interface ScrapedSku {
  skuId: string;
  name: string;
  priceRmb: number;
  stock: number;
  props: Record<string, string>;
}

export interface ScrapedProduct {
  platform: Platform;
  itemId: string;
  sourceUrl: string;
  titleZh: string;
  images: string[];
  skus: ScrapedSku[];
  minOrderQty: number;
  domesticShippingRmb: number;
  cargoType: CargoType;
}

export const SCRAPER_PROVIDER = Symbol('SCRAPER_PROVIDER');

export interface ScraperProvider {
  readonly name: string;
  fetchProduct(platform: Platform, itemId: string, sourceUrl: string): Promise<ScrapedProduct>;
}
