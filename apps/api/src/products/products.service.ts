import {
  BadGatewayException,
  BadRequestException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { computeStage1Quote } from '@kargopadi/shared';
import type { Redis } from 'ioredis';
import { REDIS } from '../redis/redis.module.js';
import {
  SCRAPER_PROVIDER,
  type ParsedProduct,
  type ScraperProvider,
} from './product.types.js';
import { TranslationService } from './translation.service.js';
import {
  detectPlatform,
  extractItemId,
  isShortLink,
  normalizeMarketplaceUrl,
} from './url-parser.js';

const CACHE_TTL_SECONDS = 6 * 60 * 60;

@Injectable()
export class ProductsService {
  constructor(
    private readonly config: ConfigService,
    @Inject(SCRAPER_PROVIDER) private readonly scraper: ScraperProvider,
    private readonly translation: TranslationService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async parse(rawInput: string): Promise<ParsedProduct> {
    const normalized = normalizeMarketplaceUrl(rawInput);
    if (!normalized) {
      throw new BadRequestException(
        'Unsupported URL. Paste a Taobao, Tmall or 1688 product link.',
      );
    }

    let { url, platform } = normalized;
    if (isShortLink(url)) {
      url = await this.resolveShortLink(url);
      platform = detectPlatform(url) ?? platform;
    }

    const itemId = extractItemId(url);
    if (!itemId) {
      throw new BadRequestException(
        'Could not extract the item id from this link. Try opening it in a browser and pasting the full product URL.',
      );
    }

    const cacheKey = `products:parse:${platform}:${itemId}`;
    const cached = await this.redis.get(cacheKey);
    if (cached) {
      return { ...(JSON.parse(cached) as ParsedProduct), cached: true };
    }

    const scraped = await this.scraper.fetchProduct(platform, itemId, url.toString());
    const titleEn = await this.translation.translateToEnglish(scraped.titleZh);

    const pricingConfig = this.pricingConfig();
    const quantity = Math.max(1, scraped.minOrderQty);

    const result: ParsedProduct = {
      platform: scraped.platform,
      itemId: scraped.itemId,
      sourceUrl: scraped.sourceUrl,
      titleZh: scraped.titleZh,
      titleEn,
      images: scraped.images,
      cargoType: scraped.cargoType,
      minOrderQty: scraped.minOrderQty,
      domesticShippingRmb: scraped.domesticShippingRmb,
      skus: scraped.skus.map((sku) => ({
        ...sku,
        quote: {
          quantity,
          ...computeStage1Quote({
            unitPriceRmb: sku.priceRmb,
            quantity,
            domesticShippingRmb: scraped.domesticShippingRmb,
            fxRateNgnPerRmb: pricingConfig.fxRateNgnPerRmb,
            fxSpreadPct: pricingConfig.fxSpreadPct,
            commissionPct: pricingConfig.commissionPct,
            minimumFeeNgn: pricingConfig.minimumFeeNgn,
          }),
        },
      })),
      pricingConfig,
      cached: false,
    };

    await this.redis.set(cacheKey, JSON.stringify(result), 'EX', CACHE_TTL_SECONDS);
    return result;
  }

  private pricingConfig() {
    return {
      fxRateNgnPerRmb: Number(this.config.get('RMB_TO_NGN_RATE') ?? 220),
      fxSpreadPct: Number(this.config.get('FX_SPREAD_PERCENT') ?? 2.5),
      commissionPct: Number(this.config.get('COMMISSION_PERCENT') ?? 5),
      minimumFeeNgn: Number(this.config.get('MIN_SERVICE_FEE_NGN') ?? 500),
    };
  }

  private async resolveShortLink(url: URL): Promise<URL> {
    try {
      const response = await fetch(url, {
        redirect: 'follow',
        headers: {
          'user-agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
        },
      });
      return new URL(response.url);
    } catch {
      throw new BadGatewayException('Could not resolve the short link. Please paste the full product URL.');
    }
  }
}
