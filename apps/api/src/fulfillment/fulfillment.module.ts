import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthModule } from '../auth/auth.module.js';
import { HttpFulfillmentClient, MockFulfillmentClient } from './fulfillment.client.js';
import { FulfillmentController } from './fulfillment.controller.js';
import { FulfillmentService } from './fulfillment.service.js';
import { FULFILLMENT_CLIENT } from './fulfillment.types.js';

@Module({
  imports: [AuthModule],
  controllers: [FulfillmentController],
  providers: [
    FulfillmentService,
    {
      provide: FULFILLMENT_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        config.get<string>('FULFILLMENT_API_BASE_URL') && config.get<string>('FULFILLMENT_API_KEY')
          ? new HttpFulfillmentClient(config)
          : new MockFulfillmentClient(),
    },
  ],
  exports: [FulfillmentService],
})
export class FulfillmentModule {}
