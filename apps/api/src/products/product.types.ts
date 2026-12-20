import type { CargoType, Platform } from '@kargopadi/shared';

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

/** A SKU enriched with English naming and an NGN Stage 1 quote. */
export interface ParsedSku extends ScrapedSku {
  quote: {
    /** Quantity the quote is based on (the marketplace MOQ, at least 1). */
    quantity: number;
    baseRmb: number;
    effectiveFxRate: number;
    subtotalNgn: number;
    commissionNgn: number;
    totalNgn: number;
  };
}

export interface ParsedProduct {
  platform: Platform;
  itemId: string;
  sourceUrl: string;
  titleZh: string;
  titleEn: string;
  images: string[];
  cargoType: CargoType;
  minOrderQty: number;
  domesticShippingRmb: number;
  skus: ParsedSku[];
  pricingConfig: {
    fxRateNgnPerRmb: number;
    fxSpreadPct: number;
    commissionPct: number;
    minimumFeeNgn: number;
  };
  /** True when served from the 6h Redis cache (FR-1.3). */
  cached: boolean;
}

export const SCRAPER_PROVIDER = Symbol('SCRAPER_PROVIDER');

export interface ScraperProvider {
  readonly name: string;
  fetchProduct(platform: Platform, itemId: string, sourceUrl: string): Promise<ScrapedProduct>;
}
