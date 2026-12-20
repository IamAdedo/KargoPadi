/**
 * Pricing formulas from PRD section 4.2 (FR-2.2) and the Stage 2 shipping
 * weight rules from FR-5.3. Kept as pure functions so both the API quote
 * endpoint and the storefront cart can compute identical numbers.
 */

export interface Stage1QuoteInput {
  /** Seller unit price in RMB. */
  unitPriceRmb: number;
  quantity: number;
  /** China domestic shipping in RMB. */
  domesticShippingRmb: number;
  /** Base RMB -> NGN rate (system setting). */
  fxRateNgnPerRmb: number;
  /** FX spread percentage, e.g. 2.5 for 2.5%. */
  fxSpreadPct: number;
  /** Service commission percentage, e.g. 5 for 5%. */
  commissionPct: number;
  /** Minimum service fee in NGN. */
  minimumFeeNgn: number;
}

export interface Stage1Quote {
  baseRmb: number;
  effectiveFxRate: number;
  subtotalNgn: number;
  commissionNgn: number;
  totalNgn: number;
}

export function computeStage1Quote(input: Stage1QuoteInput): Stage1Quote {
  const {
    unitPriceRmb,
    quantity,
    domesticShippingRmb,
    fxRateNgnPerRmb,
    fxSpreadPct,
    commissionPct,
    minimumFeeNgn,
  } = input;

  const baseRmb = unitPriceRmb * quantity + domesticShippingRmb;
  const effectiveFxRate = fxRateNgnPerRmb * (1 + fxSpreadPct / 100);
  const subtotalNgn = baseRmb * effectiveFxRate;
  const commissionNgn = Math.max((subtotalNgn * commissionPct) / 100, minimumFeeNgn);
  const totalNgn = Math.ceil(subtotalNgn + commissionNgn);

  return {
    baseRmb: round2(baseRmb),
    effectiveFxRate: round4(effectiveFxRate),
    subtotalNgn: round2(subtotalNgn),
    commissionNgn: round2(commissionNgn),
    totalNgn,
  };
}

/** Volumetric weight in grams for air cargo: (L*W*H)/6000 kg (FR-5.3). */
export function volumetricWeightGrams(
  lengthCm: number,
  widthCm: number,
  heightCm: number,
  divisor = 6000,
): number {
  return Math.ceil(((lengthCm * widthCm * heightCm) / divisor) * 1000);
}

/** Chargeable weight: the greater of actual and volumetric weight. */
export function chargeableWeightGrams(actualGrams: number, volumetricGrams: number): number {
  return Math.max(actualGrams, volumetricGrams);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}
