const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { setupDB, teardownDB, clearDB, api, createUser, createProduct } = require('./helpers');
const Order = require('../src/models/Order');
const { expireStaleOrders } = require('../src/services/orderService');

before(setupDB);
afterEach(clearDB);
after(teardownDB);

const stockOf = async (id) => (await api().get(`/api/products/${id}`)).body.data.quantityAvailable;

describe('orders', () => {
  let farmer;
  let buyer;
  let maize;
  let yam;

  beforeEach(async () => {
    farmer = await createUser('farmer');
    buyer = await createUser('buyer');
    maize = await createProduct(farmer, { pricePerUnit: 45000, quantityAvailable: 10 });
    yam = await createProduct(farmer, { name: 'Puna Yam', category: 'tubers', unit: 'tuber', pricePerUnit: 2500.5, quantityAvailable: 100 });
  });

  const placeOrder = (items, who = buyer) =>
    api()
      .post('/api/orders')
      .set('Authorization', who.auth)
      .send({ items, deliveryAddress: { address: '12 Allen Avenue, Ikeja', state: 'Lagos' } });

  it('creates an order, prices it from the listing and reserves stock', async () => {
    const res = await placeOrder([
      { product: maize._id, quantity: 2 },
      { product: yam._id, quantity: 3 },
    ]);
    assert.equal(res.status, 201);
    assert.equal(res.body.data.status, 'pending');
    assert.equal(res.body.data.totalAmount, 90000 + 7501.5);
    assert.equal(res.body.data.farmer, farmer.user._id);
    assert.equal(await stockOf(maize._id), 8);
    assert.equal(await stockOf(yam._id), 97);
  });

  it('refuses to oversell and leaves stock untouched', async () => {
    const res = await placeOrder([
      { product: yam._id, quantity: 5 },
      { product: maize._id, quantity: 11 },
    ]);
    assert.equal(res.status, 409);
    assert.equal(await stockOf(maize._id), 10);
    assert.equal(await stockOf(yam._id), 100);
  });

  it('never oversells under concurrent orders', async () => {
    const buyers = await Promise.all([1, 2, 3, 4, 5].map(() => createUser('buyer')));
    const results = await Promise.all(buyers.map((b) => placeOrder([{ product: maize._id, quantity: 3 }], b)));
    assert.equal(results.filter((r) => r.status === 201).length, 3);
    assert.equal(await stockOf(maize._id), 1);
  });

  it('rejects orders spanning farmers and orders on your own produce', async () => {
    const other = await createUser('farmer');
    const cassava = await createProduct(other, { name: 'Cassava', category: 'tubers', unit: 'bag' });
    const mixed = await placeOrder([
      { product: maize._id, quantity: 1 },
      { product: cassava._id, quantity: 1 },
    ]);
    assert.equal(mixed.status, 400);

    const own = await placeOrder([{ product: maize._id, quantity: 1 }], farmer);
    assert.equal(own.status, 400);
  });

  it('scopes order visibility to buyer, farmer and admin', async () => {
    const { body } = await placeOrder([{ product: maize._id, quantity: 1 }]);
    const stranger = await createUser('buyer');
    const view = (who) => api().get(`/api/orders/${body.data._id}`).set('Authorization', who.auth);

    assert.equal((await view(buyer)).status, 200);
    assert.equal((await view(farmer)).status, 200);
    assert.equal((await view(stranger)).status, 404);

    const farmerList = await api().get('/api/orders').set('Authorization', farmer.auth);
    assert.equal(farmerList.body.meta.total, 1);
    const strangerList = await api().get('/api/orders').set('Authorization', stranger.auth);
    assert.equal(strangerList.body.meta.total, 0);
  });

  it('lets the buyer cancel a pending order and restores stock', async () => {
    const { body } = await placeOrder([{ product: maize._id, quantity: 4 }]);
    const cancel = () =>
      api()
        .patch(`/api/orders/${body.data._id}/status`)
        .set('Authorization', buyer.auth)
        .send({ status: 'cancelled', note: 'Changed my mind' });

    const res = await cancel();
    assert.equal(res.status, 200);
    assert.equal(res.body.data.status, 'cancelled');
    assert.equal(await stockOf(maize._id), 10);

    // A second cancel must not release the stock twice.
    assert.equal((await cancel()).status, 400);
    assert.equal(await stockOf(maize._id), 10);
  });

  it('enforces the fulfilment workflow', async () => {
    const { body } = await placeOrder([{ product: maize._id, quantity: 1 }]);
    const id = body.data._id;
    const set = (who, status) => api().patch(`/api/orders/${id}/status`).set('Authorization', who.auth).send({ status });

    // Can't process before payment.
    assert.equal((await set(farmer, 'processing')).status, 400);

    await Order.updateOne({ _id: id }, { status: 'paid', 'payment.status': 'success' });
    assert.equal((await set(buyer, 'processing')).status, 403);
    // Once paid, only an admin may cancel (refunds are handled out of band).
    assert.equal((await set(buyer, 'cancelled')).status, 403);
    assert.equal((await set(farmer, 'processing')).status, 200);
    assert.equal((await set(farmer, 'shipped')).status, 200);
    const delivered = await set(buyer, 'delivered');
    assert.equal(delivered.status, 200);
    assert.deepEqual(
      delivered.body.data.statusHistory.map((s) => s.status),
      ['pending', 'processing', 'shipped', 'delivered']
    );
  });

  it('expires stale unpaid orders and releases their stock', async () => {
    const { body } = await placeOrder([{ product: maize._id, quantity: 6 }]);
    await Order.collection.updateOne(
      { _id: new Order.base.Types.ObjectId(body.data._id) },
      { $set: { createdAt: new Date(Date.now() - 2 * 3600e3) } }
    );

    assert.equal(await expireStaleOrders(60), 1);
    assert.equal((await Order.findById(body.data._id)).status, 'cancelled');
    assert.equal(await stockOf(maize._id), 10);
  });
});
