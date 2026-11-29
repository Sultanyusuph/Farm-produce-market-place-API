const express = require('express');
const db = require('../db');
const HttpError = require('../utils/httpError');
const { requireFields, parseId, parseDate } = require('../utils/validate');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();
const STATUSES = ['available', 'maintenance', 'retired'];
const EDITABLE = ['name', 'type', 'description', 'location', 'status', 'max_booking_hours'];
const DAY_MS = 24 * 60 * 60 * 1000;

function validateEquipment(body, partial) {
  if (!partial) requireFields(body, ['name', 'type']);
  if (body.status !== undefined && !STATUSES.includes(body.status)) {
    throw new HttpError(400, `status must be one of: ${STATUSES.join(', ')}`);
  }
  if (body.max_booking_hours !== undefined) {
    const h = Number(body.max_booking_hours);
    if (!Number.isInteger(h) || h <= 0) throw new HttpError(400, 'max_booking_hours must be a positive integer');
  }
}

async function getEquipmentOr404(id) {
  const { rows } = await db.query('SELECT * FROM equipment WHERE id = $1', [id]);
  if (!rows[0]) throw new HttpError(404, 'Equipment not found');
  return rows[0];
}

router.use(authenticate);

// GET /api/equipment?type=3d_printer&status=available
router.get('/', async (req, res) => {
  const where = [];
  const params = [];
  if (req.query.type) {
    params.push(String(req.query.type));
    where.push(`type = $${params.length}`);
  }
  if (req.query.status) {
    if (!STATUSES.includes(req.query.status)) throw new HttpError(400, 'Invalid status filter');
    params.push(req.query.status);
    where.push(`status = $${params.length}`);
  }
  const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const { rows } = await db.query(`SELECT * FROM equipment ${filter} ORDER BY type, name`, params);
  res.json({ equipment: rows });
});

// GET /api/equipment/:id
router.get('/:id', async (req, res) => {
  res.json({ equipment: await getEquipmentOr404(parseId(req.params.id)) });
});

// GET /api/equipment/:id/availability?from=ISO&to=ISO
// Lists confirmed (taken) slots in the window. Defaults: now -> +7 days, max 31 days.
router.get('/:id/availability', async (req, res) => {
  const equipment = await getEquipmentOr404(parseId(req.params.id));
  const from = req.query.from ? parseDate(req.query.from, 'from') : new Date();
  const to = req.query.to ? parseDate(req.query.to, 'to') : new Date(from.getTime() + 7 * DAY_MS);
  if (to <= from) throw new HttpError(400, '"to" must be after "from"');
  if (to - from > 31 * DAY_MS) throw new HttpError(400, 'Window may not exceed 31 days');

  const { rows } = await db.query(
    `SELECT id, start_time, end_time FROM bookings
     WHERE equipment_id = $1 AND status = 'confirmed'
       AND tstzrange(start_time, end_time, '[)') && tstzrange($2, $3, '[)')
     ORDER BY start_time`,
    [equipment.id, from, to],
  );
  res.json({
    equipment_id: equipment.id,
    equipment_status: equipment.status,
    from,
    to,
    booked_slots: rows,
  });
});

// POST /api/equipment  (admin)
router.post('/', requireRole('admin'), async (req, res) => {
  const body = req.body || {};
  validateEquipment(body, false);
  const { rows } = await db.query(
    `INSERT INTO equipment (name, type, description, location, status, max_booking_hours)
     VALUES ($1, $2, $3, $4, COALESCE($5::equipment_status, 'available'), COALESCE($6::int, 4))
     RETURNING *`,
    [
      body.name,
      body.type,
      body.description ?? null,
      body.location ?? null,
      body.status ?? null,
      body.max_booking_hours ?? null,
    ],
  );
  res.status(201).json({ equipment: rows[0] });
});

// PATCH /api/equipment/:id  (admin)
router.patch('/:id', requireRole('admin'), async (req, res) => {
  const id = parseId(req.params.id);
  const body = req.body || {};
  validateEquipment(body, true);
  const fields = EDITABLE.filter((f) => body[f] !== undefined);
  if (!fields.length) throw new HttpError(400, `Provide at least one of: ${EDITABLE.join(', ')}`);

  // Column names come from the EDITABLE whitelist, values are parameterised.
  const sets = fields.map((f, i) => `${f} = $${i + 2}`);
  const { rows } = await db.query(
    `UPDATE equipment SET ${sets.join(', ')} WHERE id = $1 RETURNING *`,
    [id, ...fields.map((f) => body[f])],
  );
  if (!rows[0]) throw new HttpError(404, 'Equipment not found');
  res.json({ equipment: rows[0] });
});

// DELETE /api/equipment/:id  (admin) — prefer PATCH status=retired to keep history
router.delete('/:id', requireRole('admin'), async (req, res) => {
  const { rowCount } = await db.query('DELETE FROM equipment WHERE id = $1', [parseId(req.params.id)]);
  if (!rowCount) throw new HttpError(404, 'Equipment not found');
  res.status(204).end();
});

module.exports = router;
