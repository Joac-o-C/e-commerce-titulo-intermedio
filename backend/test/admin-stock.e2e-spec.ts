import { randomUUID } from 'node:crypto';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { In, Repository } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { Category } from '../src/modules/products/entities/category.entity.js';
import { Product } from '../src/modules/products/entities/product.entity.js';
import { ProductVariant } from '../src/modules/products/entities/product-variant.entity.js';
import { UserRole } from '../src/modules/users/entities/user.entity.js';

/**
 * CU-18 (paso 2): filtros y paginación del listado de stock contra Postgres.
 * Todos los datos llevan una marca única, así el resto de la base no influye,
 * y se borran al terminar.
 */
describe('Listado de stock del panel (e2e)', () => {
  let app: INestApplication<App>;
  let productRepo: Repository<Product>;
  let variantRepo: Repository<ProductVariant>;
  let categoryRepo: Repository<Category>;
  let adminToken: string;
  let customerToken: string;
  let parent: Category;
  let child: Category;
  const products: Product[] = [];

  const mark = `E2ESTK${Date.now()}`;

  const list = async (query: Record<string, string | number | boolean>) =>
    (
      await request(app.getHttpServer())
        .get('/admin/stock')
        .query(query)
        .set({ Authorization: `Bearer ${adminToken}` })
        .expect(200)
    ).body as { items: { variantId: string; sku: string }[]; page: number; total: number; totalPages: number };
  const skus = async (query: Record<string, string | boolean>) => (await list(query)).items.map((i) => i.sku);

  const createProduct = async (name: string, brand: string | null, categories: Category[], stocks: Record<string, number>) => {
    const product = await productRepo.save(
      productRepo.create({ name, brand, description: 'e2e', price: '1000.00', isPublished: false, lowStockThreshold: 3, categories }),
    );
    products.push(product);
    await variantRepo.save(
      Object.entries(stocks).map(([sku, stockTotal], position) =>
        variantRepo.create({ productId: product.id, sku: `${mark}-${sku}`, attributes: {}, stockTotal, position }),
      ),
    );
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    productRepo = moduleFixture.get(getRepositoryToken(Product));
    variantRepo = moduleFixture.get(getRepositoryToken(ProductVariant));
    categoryRepo = moduleFixture.get(getRepositoryToken(Category));

    const jwt = moduleFixture.get(JwtService, { strict: false });
    adminToken = jwt.sign({ sub: randomUUID(), role: UserRole.ADMINISTRADOR });
    customerToken = jwt.sign({ sub: randomUUID(), role: UserRole.CLIENTE });

    parent = await categoryRepo.save(categoryRepo.create({ name: `${mark} Ropa` }));
    child = await categoryRepo.save(categoryRepo.create({ name: `${mark} Remeras`, parentId: parent.id }));
    await createProduct(`${mark} Remera`, null, [child], { 'REM-M': 10, 'REM-L': 2, 'REM-XL': 0 });
    await createProduct(`${mark} Gorra`, `${mark}Marca`, [], { GOR: 0 });
  });

  afterAll(async () => {
    // Las variantes y el vínculo con categorías se borran en cascada.
    if (products.length > 0) await productRepo.delete({ id: In(products.map((p) => p.id)) });
    if (child) await categoryRepo.delete(child.id);
    if (parent) await categoryRepo.delete(parent.id);
    await app.close();
  });

  it('un Cliente no puede ver el listado', async () => {
    await request(app.getHttpServer())
      .get('/admin/stock')
      .set({ Authorization: `Bearer ${customerToken}` })
      .expect(403);
  });

  it('busca por nombre, marca o SKU sin distinguir mayúsculas ni espacios en los extremos', async () => {
    expect(await skus({ search: `  ${mark.toLowerCase()} remera ` })).toEqual([`${mark}-REM-M`, `${mark}-REM-L`, `${mark}-REM-XL`]);
    expect(await skus({ search: `${mark}marca` })).toEqual([`${mark}-GOR`]);
    // Por SKU, sólo la variante que coincide.
    expect(await skus({ search: `${mark}-rem-l` })).toEqual([`${mark}-REM-L`]);
    expect(await skus({ search: `${mark}-no-existe` })).toEqual([]);
  });

  it('la categoría incluye sus subcategorías', async () => {
    expect(await skus({ categoryId: parent.id })).toHaveLength(3);
    expect(await skus({ categoryId: child.id })).toHaveLength(3);
  });

  it('el estado se combina con la búsqueda y la categoría', async () => {
    expect(await skus({ search: mark, onlyOutOfStock: true })).toEqual([`${mark}-GOR`, `${mark}-REM-XL`]);
    expect(await skus({ search: mark, onlyLowStock: true })).toEqual([`${mark}-REM-L`]);
    expect(await skus({ search: mark, categoryId: parent.id, onlyOutOfStock: true })).toEqual([`${mark}-REM-XL`]);
  });

  it('pagina de a 50 sin repetir variantes, y una página inexistente devuelve la última', async () => {
    const stocks = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`PAG-${i}`, 1]));
    await createProduct(`${mark} Paginado`, null, [], stocks);
    // Todas en la misma posición: el orden tiene que desempatar igual.
    await variantRepo.update({ productId: products.at(-1)!.id }, { position: 0 });
    const search = `${mark} paginado`;

    const first = await list({ search });
    const second = await list({ search, page: 2 });

    expect(first).toMatchObject({ page: 1, total: 60, totalPages: 2 });
    expect([first.items.length, second.items.length]).toEqual([50, 10]);
    expect(new Set([...first.items, ...second.items].map((i) => i.variantId)).size).toBe(60);
    expect(await list({ search, page: 9 })).toEqual(second);
  });
});
