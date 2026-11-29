const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');
const config = require('../config');
const HttpError = require('../utils/httpError');
const { requireFields, EMAIL_RE } = require('../utils/validate');
const { authenticate } = require('../middleware/auth');

const router = express.Router();
const PUBLIC_USER_COLUMNS = 'id, name, email, role, created_at';

function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role, email: user.email }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn,
  });
}

// POST /api/auth/register  — always creates a student account
router.post('/register', async (req, res) => {
  const body = req.body || {};
  requireFields(body, ['name', 'email', 'password']);
  const email = String(body.email).trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'email is not valid');
  if (String(body.password).length < 8) throw new HttpError(400, 'password must be at least 8 characters');

  const hash = await bcrypt.hash(String(body.password), 10);
  try {
    const { rows } = await db.query(
      `INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)
       RETURNING ${PUBLIC_USER_COLUMNS}`,
      [String(body.name).trim(), email, hash],
    );
    const user = rows[0];
    res.status(201).json({ user, token: signToken(user) });
  } catch (err) {
    if (err.code === '23505') throw new HttpError(409, 'An account with that email already exists');
    throw err;
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const body = req.body || {};
  requireFields(body, ['email', 'password']);
  const { rows } = await db.query(
    `SELECT ${PUBLIC_USER_COLUMNS}, password_hash FROM users WHERE email = $1`,
    [String(body.email).trim().toLowerCase()],
  );
  const row = rows[0];
  const ok = row && (await bcrypt.compare(String(body.password), row.password_hash));
  if (!ok) throw new HttpError(401, 'Invalid email or password');

  const user = { id: row.id, name: row.name, email: row.email, role: row.role, created_at: row.created_at };
  res.json({ user, token: signToken(user) });
});

// GET /api/auth/me
router.get('/me', authenticate, async (req, res) => {
  const { rows } = await db.query(`SELECT ${PUBLIC_USER_COLUMNS} FROM users WHERE id = $1`, [req.user.id]);
  if (!rows[0]) throw new HttpError(404, 'User not found');
  res.json({ user: rows[0] });
});

module.exports = router;
