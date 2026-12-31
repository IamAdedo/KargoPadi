export interface FulfillmentOrderPayload {
  externalOrderId: string;
  platform: string;
  externalItemId: string;
  skuId: string;
  quantity: number;
  sourceUrl: string;
  inspectionInstructions: string;
}

export interface FulfillmentSubmitResult {
  partnerOrderId: string;
}

export const FULFILLMENT_CLIENT = Symbol('FULFILLMENT_CLIENT');

export interface FulfillmentClient {
  readonly name: string;
  submitOrder(payload: FulfillmentOrderPayload): Promise<FulfillmentSubmitResult>;
}
