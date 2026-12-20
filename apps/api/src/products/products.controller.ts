import { BadRequestException, Body, Controller, Post } from '@nestjs/common';
import { z } from 'zod';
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
    const parsed = parseProductSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues.map((issue) => issue.message).join('; '));
    }
    return this.products.parse(parsed.data.url);
  }
}
