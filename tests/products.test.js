const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { setupDB, teardownDB, clearDB, api, createUser, createProduct } = require('./helpers');

before(setupDB);
afterEach(clearDB);
after(teardownDB);

describe('product listings', () => {
  it('lets farmers create listings but not buyers', async () => {
    const farmer = await createUser('farmer');
    const buyer = await createUser('buyer');
    const product = await createProduct(farmer);
    assert.equal(product.produceKey, 'yellow maize');
    assert.equal(product.farmer, farmer.user._id);

    const res = await api()
      .post('/api/products')
      .set('Authorization', buyer.auth)
      .send({ name: 'Yam', category: 'tubers', unit: 'tuber', pricePerUnit: 1500, quantityAvailable: 100 });
    assert.equal(res.status, 403);
  });

  it('validates listing input', async () => {
    const farmer = await createUser('farmer');
    const res = await api()
      .post('/api/products')
      .set('Authorization', farmer.auth)
      .send({ name: 'Yam', category: 'not-a-category', unit: 'tuber', pricePerUnit: -5, quantityAvailable: 1 });
    assert.equal(res.status, 400);
    const fields = res.body.details.map((d) => d.field);
    assert.ok(fields.includes('body.category'));
    assert.ok(fields.includes('body.pricePerUnit'));
  });

  it('only lets the owner update or delete a listing', async () => {
    const owner = await createUser('farmer');
    const other = await createUser('farmer');
    const product = await createProduct(owner);

    const forbidden = await api()
      .patch(`/api/products/${product._id}`)
      .set('Authorization', other.auth)
      .send({ pricePerUnit: 1 });
    assert.equal(forbidden.status, 403);

    const ok = await api()
      .patch(`/api/products/${product._id}`)
      .set('Authorization', owner.auth)
      .send({ quantityAvailable: 5 });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.quantityAvailable, 5);

    const del = await api().delete(`/api/products/${product._id}`).set('Authorization', owner.auth);
    assert.equal(del.status, 204);

    // Soft-deleted: hidden from the public, still visible to the owner.
    assert.equal((await api().get(`/api/products/${product._id}`)).status, 404);
    assert.equal((await api().get(`/api/products/${product._id}`).set('Authorization', owner.auth)).status, 200);
  });

  it('returns 400 for a malformed id', async () => {
    const res = await api().get('/api/products/123');
    assert.equal(res.status, 400);
  });
});

describe('search and filtering', () => {
  let farmerA;
  let farmerB;

  beforeEach(async () => {
    farmerA = await createUser('farmer');
    farmerB = await createUser('farmer');
    await createProduct(farmerA, { name: 'Yellow Maize', category: 'grains', pricePerUnit: 45000, location: { state: 'Kaduna' } });
    await createProduct(farmerA, { name: 'White Maize', category: 'grains', pricePerUnit: 42000, location: { state: 'Niger' } });
    await createProduct(farmerB, {
      name: 'Fresh Tomatoes',
      category: 'vegetables',
      unit: 'basket',
      pricePerUnit: 18000,
      quantityAvailable: 0,
      isOrganic: true,
      description: 'Juicy Roma tomatoes',
      location: { state: 'Kano' },
    });
    await createProduct(farmerB, {
      name: 'Puna Yam',
      category: 'tubers',
      unit: 'tuber',
      pricePerUnit: 2500,
      quantityAvailable: 300,
      description: 'Large Benue yams',
      location: { state: 'Benue' },
    });
  });

  const names = (res) => res.body.data.map((p) => p.name).sort();

  it('lists everything with pagination meta', async () => {
    const res = await api().get('/api/products?limit=2&page=2');
    assert.equal(res.status, 200);
    assert.equal(res.body.data.length, 2);
    assert.deepEqual(res.body.meta, { page: 2, limit: 2, total: 4, pages: 2 });
  });

  it('full-text searches name and description', async () => {
    assert.deepEqual(names(await api().get('/api/products?q=maize')), ['White Maize', 'Yellow Maize']);
    assert.deepEqual(names(await api().get('/api/products?q=roma')), ['Fresh Tomatoes']);
  });

  it('filters by category, state (case-insensitive), price range and farmer', async () => {
    assert.deepEqual(names(await api().get('/api/products?category=grains')), ['White Maize', 'Yellow Maize']);
    assert.deepEqual(names(await api().get('/api/products?state=kaduna')), ['Yellow Maize']);
    assert.deepEqual(names(await api().get('/api/products?minPrice=10000&maxPrice=43000')), ['Fresh Tomatoes', 'White Maize']);
    assert.deepEqual(names(await api().get(`/api/products?farmer=${farmerB.user._id}`)), ['Fresh Tomatoes', 'Puna Yam']);
  });

  it('filters by stock and organic flags', async () => {
    assert.ok(!names(await api().get('/api/products?inStock=true')).includes('Fresh Tomatoes'));
    assert.deepEqual(names(await api().get('/api/products?organic=true')), ['Fresh Tomatoes']);
  });

  it('sorts by price', async () => {
    const asc = await api().get('/api/products?sort=price_asc');
    assert.deepEqual(asc.body.data.map((p) => p.pricePerUnit), [2500, 18000, 42000, 45000]);
    const desc = await api().get('/api/products?sort=price_desc&category=grains');
    assert.deepEqual(desc.body.data.map((p) => p.name), ['Yellow Maize', 'White Maize']);
  });

  it('rejects an inverted price range', async () => {
    const res = await api().get('/api/products?minPrice=500&maxPrice=100');
    assert.equal(res.status, 400);
  });
});
