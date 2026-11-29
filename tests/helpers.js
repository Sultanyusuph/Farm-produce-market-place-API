require('./env');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const request = require('supertest');
const createApp = require('../src/app');

let memoryServer;

// Uses MONGO_URL when provided (e.g. a local or CI MongoDB), otherwise an in-memory server.
async function setupDB() {
  let uri = process.env.MONGO_URL;
  if (!uri) {
    const { MongoMemoryServer } = require('mongodb-memory-server');
    memoryServer = await MongoMemoryServer.create();
    uri = memoryServer.getUri();
  }
  const dbName = `fpm_test_${process.pid}_${Date.now()}`;
  await mongoose.connect(uri, { dbName });
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
}

async function teardownDB() {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  if (memoryServer) await memoryServer.stop();
}

async function clearDB() {
  await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
}

const app = createApp();
const api = () => request(app);

let counter = 0;
async function createUser(role = 'buyer', overrides = {}) {
  counter += 1;
  const body = {
    name: `${role} ${counter}`,
    email: `${role}${counter}@example.com`,
    password: 'password123',
    role,
    location: { state: 'Lagos', lga: 'Ikeja' },
    ...overrides,
  };
  const res = await api().post('/api/auth/register').send(body);
  if (res.status !== 201) throw new Error(`register failed: ${JSON.stringify(res.body)}`);
  return { user: res.body.data.user, token: res.body.data.token, auth: `Bearer ${res.body.data.token}` };
}

async function createProduct(farmer, overrides = {}) {
  const res = await api()
    .post('/api/products')
    .set('Authorization', farmer.auth)
    .send({
      name: 'Yellow Maize',
      category: 'grains',
      unit: 'bag',
      pricePerUnit: 45000,
      quantityAvailable: 20,
      description: 'Dry, sorted maize from Kaduna',
      location: { state: 'Kaduna', lga: 'Zaria' },
      ...overrides,
    });
  if (res.status !== 201) throw new Error(`create product failed: ${JSON.stringify(res.body)}`);
  return res.body.data;
}

// Asserts that `actual` contains every key of `expected` with deep-equal values.
function assertMatch(actual, expected) {
  for (const [k, v] of Object.entries(expected)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) assertMatch(actual?.[k], v);
    else assert.deepEqual(actual?.[k], v, `mismatch at "${k}"`);
  }
}

module.exports = { assertMatch, setupDB, teardownDB, clearDB, api, createUser, createProduct };
