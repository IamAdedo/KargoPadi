import { BadGatewayException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  FulfillmentClient,
  FulfillmentOrderPayload,
  FulfillmentSubmitResult,
} from './fulfillment.types.js';

/** In-process stand-in used until partner credentials are configured. */
@Injectable()
export class MockFulfillmentClient implements FulfillmentClient {
  readonly name = 'mock';

  async submitOrder(payload: FulfillmentOrderPayload): Promise<FulfillmentSubmitResult> {
    return { partnerOrderId: `mock-${payload.externalOrderId}` };
  }
}

/** HTTP client for the upstream China fulfillment partner API. */
@Injectable()
export class HttpFulfillmentClient implements FulfillmentClient {
  readonly name = 'http';

  constructor(private readonly config: ConfigService) {}

  async submitOrder(payload: FulfillmentOrderPayload): Promise<FulfillmentSubmitResult> {
    const baseUrl = this.config.getOrThrow<string>('FULFILLMENT_API_BASE_URL').replace(/\/$/, '');
    const apiKey = this.config.getOrThrow<string>('FULFILLMENT_API_KEY');

    const response = await fetch(`${baseUrl}/orders`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });

    const body = (await response.json().catch(() => null)) as {
      partnerOrderId?: string;
      partner_order_id?: string;
      id?: string;
      message?: string;
    } | null;

    const partnerOrderId = body?.partnerOrderId ?? body?.partner_order_id ?? body?.id;
    if (!response.ok || !partnerOrderId) {
      throw new BadGatewayException(
        `Fulfillment partner rejected order: ${body?.message ?? response.statusText}`,
      );
    }
    return { partnerOrderId };
  }
}
