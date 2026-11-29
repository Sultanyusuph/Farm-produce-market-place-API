const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { setupDB, teardownDB, clearDB, api, createUser, createProduct, assertMatch } = require('./helpers');
const PriceHistory = require('../src/models/PriceHistory');

before(setupDB);
afterEach(clearDB);
after(teardownDB);

const setPrice = (farmer, id, pricePerUnit) =>
  api().patch(`/api/products/${id}`).set('Authorization', farmer.auth).send({ pricePerUnit });

describe('price tracking', () => {
  it('records a price point on create and on every price change only', async () => {
    const farmer = await createUser('farmer');
    const product = await createProduct(farmer, { pricePerUnit: 40000 });

    await setPrice(farmer, product._id, 42000);
    await setPrice(farmer, product._id, 47000);
    await api().patch(`/api/products/${product._id}`).set('Authorization', farmer.auth).send({ quantityAvailable: 3 });

    const res = await api().get(`/api/products/${product._id}/price-history`);
    assert.equal(res.status, 200);
    const { points, summary } = res.body.data;
    assert.deepEqual(points.map((p) => p.price), [40000, 42000, 47000]);
    assert.equal(points[2].previousPrice, 42000);
    assertMatch(summary, { current: 47000, first: 40000, min: 40000, max: 47000, changes: 2, changePercent: 17.5 });
  });

  it('aggregates trends per period and unit across farmers', async () => {
    const f1 = await createUser('farmer');
    const f2 = await createUser('farmer');
    const p1 = await createProduct(f1, { name: 'Yellow Maize', pricePerUnit: 40000 });
    const p2 = await createProduct(f2, { name: 'yellow  maize', pricePerUnit: 44000 });
    await createProduct(f2, { name: 'Yellow Maize', unit: 'kg', pricePerUnit: 900 });

    // Backdate the first prices into an earlier month to get two buckets.
    await PriceHistory.updateMany({ product: { $in: [p1._id, p2._id] } }, { recordedAt: new Date('2026-01-15T12:00:00Z') });
    await setPrice(f1, p1._id, 50000);
    await setPrice(f2, p2._id, 54000);

    const res = await api().get('/api/prices/trends?produce=Yellow%20Maize&interval=month');
    assert.equal(res.status, 200);

    const bag = res.body.data.find((s) => s.unit === 'bag');
    assert.equal(bag.series.length, 2);
    assertMatch(bag.series[0], { avgPrice: 42000, minPrice: 40000, maxPrice: 44000, samples: 2 });
    assertMatch(bag.series[1], { avgPrice: 52000, samples: 2 });
    assert.equal(bag.changePercent, 23.81);

    const kg = res.body.data.find((s) => s.unit === 'kg');
    assert.equal(kg.series.length, 1);
  });

  it('requires produce or category for trends', async () => {
    const res = await api().get('/api/prices/trends');
    assert.equal(res.status, 400);
  });

  it('summarises current market prices from active in-stock listings', async () => {
    const f1 = await createUser('farmer');
    const f2 = await createUser('farmer');
    await createProduct(f1, { name: 'Yellow Maize', pricePerUnit: 40000, quantityAvailable: 10 });
    await createProduct(f2, { name: 'Yellow Maize', pricePerUnit: 50000, quantityAvailable: 5 });
    await createProduct(f2, { name: 'Yellow Maize', pricePerUnit: 99999, quantityAvailable: 0 });

    const res = await api().get('/api/prices/market?category=grains');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data, [
      {
        produce: 'yellow maize',
        category: 'grains',
        unit: 'bag',
        avgPrice: 45000,
        minPrice: 40000,
        maxPrice: 50000,
        listings: 2,
        totalQuantity: 15,
      },
    ]);
  });
});
