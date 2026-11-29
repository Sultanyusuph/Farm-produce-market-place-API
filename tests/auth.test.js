const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { setupDB, teardownDB, clearDB, api, createUser } = require('./helpers');

before(setupDB);
afterEach(clearDB);
after(teardownDB);

describe('auth', () => {
  it('registers a user without exposing the password', async () => {
    const res = await api()
      .post('/api/auth/register')
      .send({ name: 'Ada Farmer', email: 'ADA@example.com', password: 'password123', role: 'farmer' });
    assert.equal(res.status, 201);
    assert.ok(res.body.data.token);
    assert.equal(res.body.data.user.email, 'ada@example.com');
    assert.equal(res.body.data.user.password, undefined);
  });

  it('refuses self-registration as admin', async () => {
    const res = await api()
      .post('/api/auth/register')
      .send({ name: 'Mallory', email: 'm@example.com', password: 'password123', role: 'admin' });
    assert.equal(res.status, 400);
  });

  it('rejects duplicate emails', async () => {
    await createUser('buyer', { email: 'dup@example.com' });
    const res = await api()
      .post('/api/auth/register')
      .send({ name: 'Dup', email: 'dup@example.com', password: 'password123' });
    assert.equal(res.status, 409);
  });

  it('logs in and returns the current user', async () => {
    await createUser('buyer', { email: 'b@example.com' });
    const login = await api().post('/api/auth/login').send({ email: 'b@example.com', password: 'password123' });
    assert.equal(login.status, 200);

    const me = await api().get('/api/auth/me').set('Authorization', `Bearer ${login.body.data.token}`);
    assert.equal(me.status, 200);
    assert.equal(me.body.data.email, 'b@example.com');
  });

  it('rejects a wrong password and a bad token', async () => {
    await createUser('buyer', { email: 'c@example.com' });
    const login = await api().post('/api/auth/login').send({ email: 'c@example.com', password: 'nope-nope' });
    assert.equal(login.status, 401);

    const me = await api().get('/api/auth/me').set('Authorization', 'Bearer not-a-token');
    assert.equal(me.status, 401);
  });

  it('updates the profile', async () => {
    const farmer = await createUser('farmer');
    const res = await api().patch('/api/auth/me').set('Authorization', farmer.auth).send({ farmName: 'Green Acres' });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.farmName, 'Green Acres');
  });
});
