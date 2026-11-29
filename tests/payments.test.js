const { describe, it, before, after, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { setupDB, teardownDB, clearDB, api, createUser, createProduct, assertMatch } = require('./helpers');
const paystack = require('../src/services/paystack');
const Order = require('../src/models/Order');

before(setupDB);
afterEach(async () => {
  mock.restoreAll();
  await clearDB();
});
after(teardownDB);

const sign = (body) => crypto.createHmac('sha512', process.env.PAYSTACK_SECRET_KEY).update(body).digest('hex');

const successTx = (reference, amount = 250150) => ({
  status: 'success',
  reference,
  amount,
  currency: 'NGN',
  channel: 'card',
  paid_at: '2026-11-29T10:00:00.000Z',
});

// Stubs Paystack's verify endpoint; returns the mock so calls can be inspected.
const stubVerify = (tx) => mock.method(paystack, 'verifyTransaction', async () => tx);

describe('Paystack payments', () => {
  let buyer;
  let order;

  beforeEach(async () => {
    const farmer = await createUser('farmer');
    buyer = await createUser('buyer');
    const product = await createProduct(farmer, { pricePerUnit: 1250.75, quantityAvailable: 10 });
    const res = await api()
      .post('/api/orders')
      .set('Authorization', buyer.auth)
      .send({ items: [{ product: product._id, quantity: 2 }] });
    order = res.body.data;
  });

  async function initialize() {
    const init = mock.method(paystack, 'initializeTransaction', async ({ reference }) => ({
      reference,
      access_code: 'ac_test',
      authorization_url: `https://checkout.paystack.com/${reference}`,
    }));
    const res = await api().post('/api/payments/initialize').set('Authorization', buyer.auth).send({ orderId: order._id });
    assert.equal(res.status, 200);
    return { ...res.body.data, init };
  }

  it('initializes a transaction with the amount in kobo', async () => {
    const data = await initialize();
    assert.equal(data.init.mock.callCount(), 1);
    assertMatch(data.init.mock.calls[0].arguments[0], { amount: 250150, email: buyer.user.email, reference: data.reference });
    assert.match(data.authorizationUrl, /checkout\.paystack\.com/);
    const saved = await Order.findById(order._id);
    assertMatch(saved.payment.toObject(), { status: 'pending', reference: data.reference });
  });

  it('does not let another user pay for the order', async () => {
    const stranger = await createUser('buyer');
    const res = await api().post('/api/payments/initialize').set('Authorization', stranger.auth).send({ orderId: order._id });
    assert.equal(res.status, 404);
  });

  it('verifies a successful payment and marks the order paid, idempotently', async () => {
    const { reference } = await initialize();
    stubVerify(successTx(reference));

    const res = await api().get(`/api/payments/verify/${reference}`).set('Authorization', buyer.auth);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.order.status, 'paid');
    assertMatch(res.body.data.order.payment, { status: 'success', channel: 'card', amountPaid: 2501.5 });

    const again = await api().get(`/api/payments/verify/${reference}`).set('Authorization', buyer.auth);
    assert.equal(again.status, 200);
    const saved = await Order.findById(order._id);
    assert.equal(saved.statusHistory.filter((s) => s.status === 'paid').length, 1);
  });

  it('rejects an underpayment', async () => {
    const { reference } = await initialize();
    stubVerify(successTx(reference, 100));
    const res = await api().get(`/api/payments/verify/${reference}`).set('Authorization', buyer.auth);
    assert.equal(res.status, 400);
    assert.equal((await Order.findById(order._id)).status, 'pending');
  });

  it('marks failed payments without changing the order status', async () => {
    const { reference } = await initialize();
    stubVerify({ ...successTx(reference), status: 'failed' });
    const res = await api().get(`/api/payments/verify/${reference}`).set('Authorization', buyer.auth);
    assert.equal(res.status, 200);
    assertMatch(res.body.data.order, { status: 'pending', payment: { status: 'failed' } });
  });

  it('accepts a correctly signed webhook and re-verifies with Paystack', async () => {
    const { reference } = await initialize();
    const verify = stubVerify(successTx(reference));
    const body = JSON.stringify({ event: 'charge.success', data: { reference, amount: 250150 } });

    const res = await api()
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-paystack-signature', sign(body))
      .send(body);
    assert.equal(res.status, 200);
    assert.deepEqual(verify.mock.calls[0].arguments, [reference]);
    assert.equal((await Order.findById(order._id)).status, 'paid');
  });

  it('rejects a webhook with a bad signature', async () => {
    const { reference } = await initialize();
    const verify = stubVerify(successTx(reference));
    const body = JSON.stringify({ event: 'charge.success', data: { reference } });
    const res = await api()
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-paystack-signature', sign(body + 'tampered'))
      .send(body);
    assert.equal(res.status, 401);
    assert.equal(verify.mock.callCount(), 0);
    assert.equal((await Order.findById(order._id)).status, 'pending');
  });

  it('flags payments that arrive after an order was cancelled', async () => {
    const { reference } = await initialize();
    await api().patch(`/api/orders/${order._id}/status`).set('Authorization', buyer.auth).send({ status: 'cancelled' });
    stubVerify(successTx(reference));

    const res = await api().get(`/api/payments/verify/${reference}`).set('Authorization', buyer.auth);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.order.status, 'cancelled');
    assert.equal(res.body.data.order.payment.status, 'success');
    assert.match(res.body.data.order.statusHistory.at(-1).note, /refund required/);
  });
});
