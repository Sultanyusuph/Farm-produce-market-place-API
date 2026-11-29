// Integration tests against a real PostgreSQL database.
// Uses TEST_DATABASE_URL (default: local fablab_test). Tables are truncated between tests.
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/fablab_test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../src/app');
const { pool } = require('../src/db');
const migrate = require('../scripts/migrate');

const HOUR = 60 * 60 * 1000;
const at = (hoursFromNow) => new Date(Date.now() + hoursFromNow * HOUR).toISOString();

let adminToken;
let studentToken;
let otherToken;
let printerId;

async function register(name, email) {
  const res = await request(app)
    .post('/api/auth/register')
    .send({ name, email, password: 'password123' });
  assert.equal(res.status, 201);
  return res.body.token;
}

const auth = (token) => ({ Authorization: `Bearer ${token}` });

before(async () => {
  await migrate();
});

beforeEach(async () => {
  await pool.query('TRUNCATE bookings, equipment, users RESTART IDENTITY CASCADE');
  const hash = await bcrypt.hash('adminpass1', 4);
  await pool.query(
    `INSERT INTO users (name, email, password_hash, role) VALUES ('Admin', 'admin@lab.test', $1, 'admin')`,
    [hash],
  );
  const login = await request(app)
    .post('/api/auth/login')
    .send({ email: 'admin@lab.test', password: 'adminpass1' });
  adminToken = login.body.token;
  studentToken = await register('Ada', 'ada@uni.test');
  otherToken = await register('Bola', 'bola@uni.test');

  const eq = await request(app)
    .post('/api/equipment')
    .set(auth(adminToken))
    .send({ name: 'Prusa MK4', type: '3d_printer', max_booking_hours: 4 });
  assert.equal(eq.status, 201);
  printerId = eq.body.equipment.id;
});

after(async () => {
  await pool.end();
});

// ---------- auth ----------

test('register rejects duplicate email and weak password', async () => {
  const dup = await request(app)
    .post('/api/auth/register')
    .send({ name: 'Ada2', email: 'ADA@uni.test', password: 'password123' });
  assert.equal(dup.status, 409);

  const weak = await request(app)
    .post('/api/auth/register')
    .send({ name: 'X', email: 'x@uni.test', password: 'short' });
  assert.equal(weak.status, 400);
});

test('login fails with wrong password; /me returns user without hash', async () => {
  const bad = await request(app).post('/api/auth/login').send({ email: 'ada@uni.test', password: 'nope' });
  assert.equal(bad.status, 401);

  const me = await request(app).get('/api/auth/me').set(auth(studentToken));
  assert.equal(me.status, 200);
  assert.equal(me.body.user.role, 'student');
  assert.equal(me.body.user.password_hash, undefined);
});

test('protected routes require a valid token', async () => {
  assert.equal((await request(app).get('/api/equipment')).status, 401);
  assert.equal((await request(app).get('/api/equipment').set(auth('garbage'))).status, 401);
});

// ---------- equipment ----------

test('students cannot create equipment; admins can list and filter', async () => {
  const res = await request(app)
    .post('/api/equipment')
    .set(auth(studentToken))
    .send({ name: 'Laser', type: 'laser_cutter' });
  assert.equal(res.status, 403);

  await request(app).post('/api/equipment').set(auth(adminToken)).send({ name: 'Laser', type: 'laser_cutter' });
  const list = await request(app).get('/api/equipment?type=laser_cutter').set(auth(studentToken));
  assert.equal(list.status, 200);
  assert.equal(list.body.equipment.length, 1);
  assert.equal(list.body.equipment[0].name, 'Laser');
});

// ---------- bookings ----------

test('a student can book a free slot', async () => {
  const res = await request(app)
    .post('/api/bookings')
    .set(auth(studentToken))
    .send({ equipment_id: printerId, start_time: at(24), end_time: at(26), purpose: 'Bracket prototype' });
  assert.equal(res.status, 201);
  assert.equal(res.body.booking.status, 'confirmed');
  assert.equal(res.body.booking.equipment_name, 'Prusa MK4');
});

test('overlapping bookings are rejected with 409', async () => {
  const first = await request(app)
    .post('/api/bookings')
    .set(auth(studentToken))
    .send({ equipment_id: printerId, start_time: at(24), end_time: at(27) });
  assert.equal(first.status, 201);

  const overlaps = [
    [at(25), at(26)], // inside
    [at(23), at(25)], // overlaps start
    [at(26), at(28)], // overlaps end
    [at(23.5), at(27.5)], // contains (4h, within max)
  ];
  for (const [start_time, end_time] of overlaps) {
    const res = await request(app)
      .post('/api/bookings')
      .set(auth(otherToken))
      .send({ equipment_id: printerId, start_time, end_time });
    assert.equal(res.status, 409, `expected 409 for ${start_time}..${end_time}`);
  }
});

test('back-to-back bookings are allowed', async () => {
  const a = await request(app)
    .post('/api/bookings')
    .set(auth(studentToken))
    .send({ equipment_id: printerId, start_time: at(24), end_time: at(26) });
  const b = await request(app)
    .post('/api/bookings')
    .set(auth(otherToken))
    .send({ equipment_id: printerId, start_time: a.body.booking.end_time, end_time: at(28) });
  assert.equal(b.status, 201);
});

test('concurrent overlapping requests: exactly one succeeds', async () => {
  const start_time = at(48);
  const end_time = at(50);
  const results = await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      request(app)
        .post('/api/bookings')
        .set(auth(i % 2 ? studentToken : otherToken))
        .send({ equipment_id: printerId, start_time, end_time }),
    ),
  );
  const statuses = results.map((r) => r.status);
  assert.equal(statuses.filter((s) => s === 201).length, 1);
  assert.equal(statuses.filter((s) => s === 409).length, 9);
});

test('booking validation: past start, reversed times, too long, machine in maintenance', async () => {
  const send = (body) => request(app).post('/api/bookings').set(auth(studentToken)).send(body);

  assert.equal((await send({ equipment_id: printerId, start_time: at(-2), end_time: at(1) })).status, 400);
  assert.equal((await send({ equipment_id: printerId, start_time: at(5), end_time: at(4) })).status, 400);
  assert.equal((await send({ equipment_id: printerId, start_time: at(5), end_time: at(10) })).status, 400);
  assert.equal((await send({ equipment_id: printerId, start_time: 'tomorrow', end_time: at(10) })).status, 400);
  assert.equal((await send({ equipment_id: 999, start_time: at(5), end_time: at(6) })).status, 404);

  await request(app).patch(`/api/equipment/${printerId}`).set(auth(adminToken)).send({ status: 'maintenance' });
  assert.equal((await send({ equipment_id: printerId, start_time: at(5), end_time: at(6) })).status, 409);
});

test('cancelling frees the slot; others cannot see or cancel your booking', async () => {
  const booked = await request(app)
    .post('/api/bookings')
    .set(auth(studentToken))
    .send({ equipment_id: printerId, start_time: at(24), end_time: at(26) });
  const id = booked.body.booking.id;

  assert.equal((await request(app).get(`/api/bookings/${id}`).set(auth(otherToken))).status, 404);
  assert.equal((await request(app).patch(`/api/bookings/${id}/cancel`).set(auth(otherToken))).status, 404);

  const cancel = await request(app).patch(`/api/bookings/${id}/cancel`).set(auth(studentToken));
  assert.equal(cancel.status, 200);
  assert.equal(cancel.body.booking.status, 'cancelled');
  assert.equal((await request(app).patch(`/api/bookings/${id}/cancel`).set(auth(studentToken))).status, 409);

  const rebook = await request(app)
    .post('/api/bookings')
    .set(auth(otherToken))
    .send({ equipment_id: printerId, start_time: at(24), end_time: at(26) });
  assert.equal(rebook.status, 201);
});

test('students list only their bookings; admins see all; availability shows taken slots', async () => {
  await request(app)
    .post('/api/bookings')
    .set(auth(studentToken))
    .send({ equipment_id: printerId, start_time: at(24), end_time: at(26) });
  await request(app)
    .post('/api/bookings')
    .set(auth(otherToken))
    .send({ equipment_id: printerId, start_time: at(30), end_time: at(31) });

  const mine = await request(app).get('/api/bookings').set(auth(studentToken));
  assert.equal(mine.body.bookings.length, 1);
  const all = await request(app).get('/api/bookings').set(auth(adminToken));
  assert.equal(all.body.bookings.length, 2);

  const avail = await request(app)
    .get(`/api/equipment/${printerId}/availability`)
    .set(auth(studentToken));
  assert.equal(avail.status, 200);
  assert.equal(avail.body.booked_slots.length, 2);
  assert.equal(avail.body.booked_slots[0].user_id, undefined, 'availability must not expose who booked');
});
