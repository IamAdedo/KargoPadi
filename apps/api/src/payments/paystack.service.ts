import { BadGatewayException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';

export interface PaystackInitializeInput {
  email: string;
  amountNgn: number;
  reference: string;
  metadata: Record<string, unknown>;
  callbackUrl?: string;
}

export interface PaystackInitializeResult {
  authorizationUrl: string;
  accessCode: string;
  reference: string;
}

const PAYSTACK_BASE_URL = 'https://api.paystack.co';

@Injectable()
export class PaystackService {
  constructor(private readonly config: ConfigService) {}

  get isConfigured(): boolean {
    return Boolean(this.config.get<string>('PAYSTACK_SECRET_KEY'));
  }

  async initialize(input: PaystackInitializeInput): Promise<PaystackInitializeResult> {
    const secret = this.config.get<string>('PAYSTACK_SECRET_KEY');
    if (!secret) {
      throw new ServiceUnavailableException('Paystack is not configured (PAYSTACK_SECRET_KEY missing)');
    }

    const response = await fetch(`${PAYSTACK_BASE_URL}/transaction/initialize`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${secret}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        email: input.email,
        // Paystack expects kobo.
        amount: Math.round(input.amountNgn * 100),
        currency: 'NGN',
        reference: input.reference,
        metadata: input.metadata,
        callback_url: input.callbackUrl,
        channels: ['card', 'bank_transfer', 'ussd', 'mobile_money'],
      }),
    });

    const payload = (await response.json().catch(() => null)) as {
      status?: boolean;
      message?: string;
      data?: { authorization_url?: string; access_code?: string; reference?: string };
    } | null;

    if (!response.ok || !payload?.status || !payload.data?.authorization_url) {
      throw new BadGatewayException(
        `Paystack initialization failed: ${payload?.message ?? response.statusText}`,
      );
    }

    return {
      authorizationUrl: payload.data.authorization_url,
      accessCode: payload.data.access_code ?? '',
      reference: payload.data.reference ?? input.reference,
    };
  }

  /** Verify the `x-paystack-signature` HMAC-SHA512 over the raw webhook body. */
  verifyWebhookSignature(rawBody: Buffer | string, signature: string | undefined): boolean {
    const secret = this.config.get<string>('PAYSTACK_SECRET_KEY');
    if (!secret || !signature) return false;

    const expected = createHmac('sha512', secret).update(rawBody).digest('hex');
    const expectedBuffer = Buffer.from(expected);
    const signatureBuffer = Buffer.from(signature);
    return (
      expectedBuffer.length === signatureBuffer.length &&
      timingSafeEqual(expectedBuffer, signatureBuffer)
    );
  }
}
