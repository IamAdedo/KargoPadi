/**
 * Domain enums shared between the API (NestJS) and the storefront (Next.js).
 * They mirror the Prisma enums in apps/api/prisma/schema.prisma.
 */

function constEnum<T extends string>(values: readonly T[]) {
  return Object.fromEntries(values.map((v) => [v, v])) as { readonly [K in T]: K };
}

export const ROLES = ['CUSTOMER', 'SUPPORT_AGENT', 'SUPER_ADMIN'] as const;
export type Role = (typeof ROLES)[number];
export const Role = constEnum(ROLES);

export const PLATFORMS = ['TAOBAO', 'TMALL', 'ALIBABA_1688'] as const;
export type Platform = (typeof PLATFORMS)[number];
export const Platform = constEnum(PLATFORMS);

export const CARGO_TYPES = ['GENERAL', 'SPECIAL'] as const;
export type CargoType = (typeof CARGO_TYPES)[number];
export const CargoType = constEnum(CARGO_TYPES);

export const SHIPPING_LINES = [
  'EXPRESS_AIR',
  'ECONOMY_AIR',
  'SPECIAL_CARGO_AIR',
  'SEA_FREIGHT',
] as const;
export type ShippingLine = (typeof SHIPPING_LINES)[number];
export const ShippingLine = constEnum(SHIPPING_LINES);

export const TRANSACTION_TYPES = [
  'WALLET_TOPUP',
  'ORDER_PAYMENT',
  'SHIPPING_PAYMENT',
  'REFUND',
  'ADJUSTMENT',
] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const PAYMENT_GATEWAYS = ['PAYSTACK', 'FLUTTERWAVE', 'WALLET', 'MANUAL'] as const;
export type PaymentGateway = (typeof PAYMENT_GATEWAYS)[number];

export const TICKET_STATUSES = ['OPEN', 'PENDING', 'CLOSED'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
