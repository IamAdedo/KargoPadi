import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { FulfillmentModule } from '../fulfillment/fulfillment.module.js';
import { ProductsModule } from '../products/products.module.js';
import { WalletModule } from '../wallet/wallet.module.js';
import { AdminOrdersController, OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';

@Module({
  imports: [AuthModule, FulfillmentModule, ProductsModule, WalletModule],
  controllers: [OrdersController, AdminOrdersController],
  providers: [OrdersService],
  exports: [OrdersService],
})
export class OrdersModule {}
