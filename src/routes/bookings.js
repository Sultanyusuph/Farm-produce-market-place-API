const express = require('express');
const db = require('../db');
const HttpError = require('../utils/httpError');
const { requireFields, parseDate, parseId } = require('../utils/validate');
const { authenticate } = require('../middleware/auth');

const router = express.Router();
const HOUR_MS = 60 * 60 * 1000;

const BOOKING_SELECT = `
  SELECT b.id, b.user_id, u.name AS user_name, b.equipment_id, e.name AS equipment_name,
         e.type AS equipment_type, b.start_time, b.end_time, b.purpose, b.status,
         b.created_at, b.cancelled_at
  FROM bookings b
  JOIN users u ON u.id = b.user_id
  JOIN equipment e ON e.id = b.equipment_id`;

router.use(authenticate);

// POST /api/bookings  { equipment_id, start_time, end_time, purpose? }
router.post('/', async (req, res) => {
  const body = req.body || {};
  requireFields(body, ['equipment_id', 'start_time', 'end_time']);
  const equipmentId = parseId(body.equipment_id, 'equipment_id');
  const start = parseDate(body.start_time, 'start_time');
  const end = parseDate(body.end_time, 'end_time');

  if (end <= start) throw new HttpError(400, 'end_time must be after start_time');
  if (start <= new Date()) throw new HttpError(400, 'start_time must be in the future');

  const { rows: eqRows } = await db.query(
    'SELECT id, name, status, max_booking_hours FROM equipment WHERE id = $1',
    [equipmentId],
  );
  const equipment = eqRows[0];
  if (!equipment) throw new HttpError(404, 'Equipment not found');
  if (equipment.status !== 'available') {
    throw new HttpError(409, `Equipment is not bookable (status: ${equipment.status})`);
  }
  if (end - start > equipment.max_booking_hours * HOUR_MS) {
    throw new HttpError(400, `Bookings for ${equipment.name} may not exceed ${equipment.max_booking_hours} hour(s)`);
  }

  // The no_double_booking exclusion constraint rejects overlaps atomically,
  // even under concurrent requests; the error handler turns it into a 409.
  const { rows } = await db.query(
    `INSERT INTO bookings (user_id, equipment_id, start_time, end_time, purpose)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [req.user.id, equipmentId, start, end, body.purpose ?? null],
  );
  const { rows: created } = await db.query(`${BOOKING_SELECT} WHERE b.id = $1`, [rows[0].id]);
  res.status(201).json({ booking: created[0] });
});

// GET /api/bookings?status=confirmed&upcoming=true&equipment_id=1
// Students see only their own bookings; admins see everyone's.
router.get('/', async (req, res) => {
  const where = [];
  const params = [];
  const add = (clause, value) => {
    params.push(value);
    where.push(clause.replace('?', `$${params.length}`));
  };

  if (req.user.role !== 'admin') add('b.user_id = ?', req.user.id);
  if (req.query.status) {
    if (!['confirmed', 'cancelled'].includes(req.query.status)) throw new HttpError(400, 'Invalid status filter');
    add('b.status = ?', req.query.status);
  }
  if (req.query.equipment_id) add('b.equipment_id = ?', parseId(req.query.equipment_id, 'equipment_id'));
  if (req.query.upcoming === 'true') where.push('b.end_time > NOW()');

  const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const { rows } = await db.query(`${BOOKING_SELECT} ${filter} ORDER BY b.start_time`, params);
  res.json({ bookings: rows });
});

async function getVisibleBooking(req) {
  const { rows } = await db.query(`${BOOKING_SELECT} WHERE b.id = $1`, [parseId(req.params.id)]);
  const booking = rows[0];
  // Return 404 (not 403) for other users' bookings so IDs don't leak.
  if (!booking || (req.user.role !== 'admin' && booking.user_id !== req.user.id)) {
    throw new HttpError(404, 'Booking not found');
  }
  return booking;
}

// GET /api/bookings/:id
router.get('/:id', async (req, res) => {
  res.json({ booking: await getVisibleBooking(req) });
});

// PATCH /api/bookings/:id/cancel  — owner or admin, only before the slot ends
router.patch('/:id/cancel', async (req, res) => {
  const booking = await getVisibleBooking(req);
  if (booking.status === 'cancelled') throw new HttpError(409, 'Booking is already cancelled');
  if (new Date(booking.end_time) <= new Date()) throw new HttpError(409, 'Past bookings cannot be cancelled');

  await db.query(
    `UPDATE bookings SET status = 'cancelled', cancelled_at = NOW() WHERE id = $1`,
    [booking.id],
  );
  const { rows } = await db.query(`${BOOKING_SELECT} WHERE b.id = $1`, [booking.id]);
  res.json({ booking: rows[0] });
});

module.exports = router;
