import type { CargoType, ShippingLine } from './enums.js';

export interface FreightOption {
  shippingLine: ShippingLine;
  chargeableWeightG: number;
  feeNgn: number;
  perKgNgn: number;
}

export interface ParcelEstimate {
  items: Array<{
    warehouseItemId: string;
    orderId: string;
    weightGrams: number | null;
    dimensionsCm: string | null;
    chargeableWeightG: number;
    cargoType: CargoType;
  }>;
  totalActualWeightG: number;
  options: FreightOption[];
}

export interface DeliveryAddress {
  fullName: string;
  phone: string;
  addressLine: string;
  city: string;
  state: string;
}

export interface ParcelSummary {
  id: string;
  shippingLine: ShippingLine;
  chargeableWeightG: number | null;
  shippingFeeNgn: number;
  deliveryAddress: DeliveryAddress;
  partnerParcelId: string | null;
  trackingNumber: string | null;
  status: string;
  createdAt: Date;
}
