import { Injectable } from '@nestjs/common';
import { decimalToNumberOrNull } from '../common/decimal';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll() {
    const products = await this.prisma.product.findMany({
      where: { isActive: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    // Prices are NUMERIC in the database; the API contract returns numbers.
    return products.map((product) => ({
      ...product,
      estimatedPriceMin: decimalToNumberOrNull(product.estimatedPriceMin),
      estimatedPriceMax: decimalToNumberOrNull(product.estimatedPriceMax),
    }));
  }
}
