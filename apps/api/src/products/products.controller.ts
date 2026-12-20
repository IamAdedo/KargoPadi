import { BadRequestException, Body, Controller, Post } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../common/zod.js';
import { ProductsService } from './products.service.js';

const parseProductSchema = z.object({
  url: z.string().min(1, 'url is required'),
});

@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  /** POST /api/v1/products/parse (PRD section 7). */
  @Post('parse')
  parse(@Body() body: unknown) {
    return this.products.parse(parseBody(parseProductSchema, body).url);
  }
}
