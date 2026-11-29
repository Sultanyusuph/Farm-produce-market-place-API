// Creates the first admin account (from ADMIN_* env vars) and some sample machines.
const bcrypt = require('bcryptjs');
const { pool } = require('../src/db');

const SAMPLE_EQUIPMENT = [
  ['Prusa MK4 #1', '3d_printer', 'FDM printer, 250x210x220mm build volume', 'Bay A', 6],
  ['Prusa MK4 #2', '3d_printer', 'FDM printer, 250x210x220mm build volume', 'Bay A', 6],
  ['Formlabs Form 3', '3d_printer', 'SLA resin printer', 'Bay A', 4],
  ['Epilog Fusion Pro', 'laser_cutter', '60W CO2 laser, 812x508mm bed', 'Bay B', 2],
  ['Shapeoko 4 CNC', 'cnc', 'Desktop CNC router', 'Bay C', 3],
  ['Roland Vinyl Cutter', 'vinyl_cutter', 'Vinyl and sticker cutting', 'Bay C', 2],
];

async function seed() {
  const { ADMIN_NAME = 'FabLab Admin', ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD to seed an admin');

  const hash = await bcrypt.hash(ADMIN_PASSWORD, 10);
  await pool.query(
    `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, 'admin')
     ON CONFLICT (email) DO UPDATE SET role = 'admin'`,
    [ADMIN_NAME, ADMIN_EMAIL.toLowerCase(), hash],
  );

  for (const [name, type, description, location, hours] of SAMPLE_EQUIPMENT) {
    await pool.query(
      `INSERT INTO equipment (name, type, description, location, max_booking_hours)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT (name) DO NOTHING`,
      [name, type, description, location, hours],
    );
  }
}

seed()
  .then(() => console.log('Seed complete.'))
  .catch((err) => {
    console.error('Seed failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
