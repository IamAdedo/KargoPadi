import type { CargoType, Platform } from './enums.js';
import type { Stage1Quote } from './pricing.js';

/** API response contract for POST /api/v1/products/parse. */

export interface ParsedSku {
  skuId: string;
  name: string;
  priceRmb: number;
  stock: number;
  props: Record<string, string>;
  quote: Stage1Quote & {
    /** Quantity the quote is based on (marketplace MOQ, at least 1). */
    quantity: number;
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
  /** True when served from the 6h Redis cache. */
  cached: boolean;
}
