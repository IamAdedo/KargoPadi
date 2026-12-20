/**
 * Order lifecycle state machine (PRD FR-4.2).
 *
 * PENDING_PAYMENT -> PAID_QUEUED -> PURCHASED_FROM_SELLER -> SHIPPED_TO_WAREHOUSE
 * -> IN_WAREHOUSE -> QC_READY -> CONSOLIDATED -> IN_TRANSIT -> DELIVERED
 * plus CANCELLED / REFUNDED and the ACTION_REQUIRED pause state (PRD section 8.2).
 */

export const ORDER_STATUSES = [
  'PENDING_PAYMENT',
  'PAID_QUEUED',
  'PURCHASED_FROM_SELLER',
  'SHIPPED_TO_WAREHOUSE',
  'IN_WAREHOUSE',
  'QC_READY',
  'CONSOLIDATED',
  'IN_TRANSIT',
  'DELIVERED',
  'ACTION_REQUIRED',
  'CANCELLED',
  'REFUNDED',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Happy-path progression, in order. Terminal/exception states are excluded. */
export const ORDER_STATUS_FLOW: readonly OrderStatus[] = [
  'PENDING_PAYMENT',
  'PAID_QUEUED',
  'PURCHASED_FROM_SELLER',
  'SHIPPED_TO_WAREHOUSE',
  'IN_WAREHOUSE',
  'QC_READY',
  'CONSOLIDATED',
  'IN_TRANSIT',
  'DELIVERED',
];

export const TERMINAL_ORDER_STATUSES: readonly OrderStatus[] = [
  'DELIVERED',
  'CANCELLED',
  'REFUNDED',
];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING_PAYMENT: 'Awaiting payment',
  PAID_QUEUED: 'Paid - queued for purchase',
  PURCHASED_FROM_SELLER: 'Purchased from seller',
  SHIPPED_TO_WAREHOUSE: 'Shipped to China warehouse',
  IN_WAREHOUSE: 'Received at warehouse',
  QC_READY: 'Quality check ready',
  CONSOLIDATED: 'Packed into parcel',
  IN_TRANSIT: 'In international transit',
  DELIVERED: 'Delivered',
  ACTION_REQUIRED: 'Action required',
  CANCELLED: 'Cancelled',
  REFUNDED: 'Refunded',
};

export function isTerminalOrderStatus(status: OrderStatus): boolean {
  return TERMINAL_ORDER_STATUSES.includes(status);
}

/** Whether a QC_READY item is still inside the 72h return/exchange window (FR-4.4). */
export function isWithinAfterSalesWindow(
  qcReadyAt: Date,
  now: Date = new Date(),
  windowHours = 72,
): boolean {
  return now.getTime() - qcReadyAt.getTime() <= windowHours * 60 * 60 * 1000;
}
