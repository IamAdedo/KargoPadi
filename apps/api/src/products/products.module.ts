import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module.js';
import { MockScraperProvider } from './mock-scraper.provider.js';
import { ProductsController } from './products.controller.js';
import { ProductsService } from './products.service.js';
import { SCRAPER_PROVIDER } from './product.types.js';
import { TranslationService } from './translation.service.js';

@Module({
  imports: [SettingsModule],
  controllers: [ProductsController],
  providers: [
    ProductsService,
    TranslationService,
    // Swap for a TMAPI / OneBound provider once SCRAPER_API_KEY is configured.
    { provide: SCRAPER_PROVIDER, useClass: MockScraperProvider },
  ],
  exports: [ProductsService],
})
export class ProductsModule {}
