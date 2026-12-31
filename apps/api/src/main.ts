import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
    // Webhooks must be verified against the exact bytes received (Paystack HMAC).
    rawBody: true,
  });

  app.setGlobalPrefix('api/v1');

  const webOrigins = (process.env.WEB_ORIGIN ?? 'http://localhost:3000')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  app.enableCors({ origin: webOrigins, credentials: true });

  await app.listen(process.env.PORT ?? 3001);
}
await bootstrap();
