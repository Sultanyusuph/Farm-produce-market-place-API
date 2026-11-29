-- FabLab Equipment Booking schema
-- Double bookings are prevented by the database itself via an exclusion
-- constraint, so concurrent requests can never both succeed.

CREATE EXTENSION IF NOT EXISTS btree_gist;

DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('student', 'admin');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE equipment_status AS ENUM ('available', 'maintenance', 'retired');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE booking_status AS ENUM ('confirmed', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  name          VARCHAR(100) NOT NULL,
  email         VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role          user_role    NOT NULL DEFAULT 'student',
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS equipment (
  id                 SERIAL PRIMARY KEY,
  name               VARCHAR(100)     NOT NULL UNIQUE,
  type               VARCHAR(50)      NOT NULL,  -- e.g. '3d_printer', 'laser_cutter', 'cnc'
  description        TEXT,
  location           VARCHAR(100),
  status             equipment_status NOT NULL DEFAULT 'available',
  max_booking_hours  INTEGER          NOT NULL DEFAULT 4 CHECK (max_booking_hours > 0),
  created_at         TIMESTAMPTZ      NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bookings (
  id            SERIAL PRIMARY KEY,
  user_id       INTEGER        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  equipment_id  INTEGER        NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  start_time    TIMESTAMPTZ    NOT NULL,
  end_time      TIMESTAMPTZ    NOT NULL,
  purpose       TEXT,
  status        booking_status NOT NULL DEFAULT 'confirmed',
  created_at    TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
  cancelled_at  TIMESTAMPTZ,
  CONSTRAINT booking_time_order CHECK (end_time > start_time),
  -- No two CONFIRMED bookings for the same machine may overlap.
  -- '[)' means a booking ending at 10:00 does not clash with one starting at 10:00.
  CONSTRAINT no_double_booking EXCLUDE USING gist (
    equipment_id WITH =,
    tstzrange(start_time, end_time, '[)') WITH &&
  ) WHERE (status = 'confirmed')
);

CREATE INDEX IF NOT EXISTS idx_bookings_user ON bookings(user_id);
CREATE INDEX IF NOT EXISTS idx_bookings_equipment_time ON bookings(equipment_id, start_time);
