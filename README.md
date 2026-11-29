# FabLab Equipment Booking API

A REST API that lets students book FabLab machines (3D printers, laser cutters, CNC routers, …) **without double bookings**.

**Stack:** Node.js · Express 5 · PostgreSQL · JWT authentication · bcrypt

## How double bookings are prevented

The rule lives in the database, not only in application code. The `bookings` table has an exclusion constraint:

```sql
CONSTRAINT no_double_booking EXCLUDE USING gist (
  equipment_id WITH =,
  tstzrange(start_time, end_time, '[)') WITH &&
) WHERE (status = 'confirmed')
```

- Two **confirmed** bookings for the same machine can never have overlapping time ranges.
- PostgreSQL enforces this atomically, so even if two students click "book" at the same instant, only one wins. The other gets `409 Conflict`. (There's a test that fires 10 simultaneous requests and checks exactly one succeeds.)
- `[)` ranges mean back-to-back slots (10:00–12:00 then 12:00–14:00) are allowed.
- Cancelled bookings are ignored, so cancelling frees the slot straight away.

## Getting started

Requirements: Node.js 18+ and PostgreSQL 12+ (the `btree_gist` extension, included with PostgreSQL, must be available).

```bash
npm install
cp .env.example .env          # then edit DATABASE_URL, JWT_SECRET, ADMIN_*
createdb fablab
npm run db:migrate            # creates tables + constraint
npm run db:seed               # creates the admin account + sample machines
npm run dev                   # http://localhost:3000
```

### Running the tests

The tests run against a real PostgreSQL database, which they **wipe** before each test, so use a separate one:

```bash
createdb fablab_test
npm test   # uses TEST_DATABASE_URL, default postgres://postgres:postgres@localhost:5432/fablab_test
```

## Roles

| Role      | How you get it                         | Can do                                                    |
|-----------|----------------------------------------|-----------------------------------------------------------|
| `student` | `POST /api/auth/register`              | Browse machines, check availability, book and cancel their own bookings |
| `admin`   | `npm run db:seed` (from `ADMIN_*` env) | Everything above, plus manage equipment and see or cancel every booking |

Registration always creates a student, so nobody can make themselves an admin.

## API

All endpoints except register, login and `/health` need `Authorization: Bearer <token>`.

### Auth
| Method | Path                 | Body                         |
|--------|----------------------|------------------------------|
| POST   | `/api/auth/register` | `{ name, email, password }` (password ≥ 8 chars) |
| POST   | `/api/auth/login`    | `{ email, password }` → `{ user, token }` |
| GET    | `/api/auth/me`       | –                            |

### Equipment
| Method | Path                                  | Who   | Notes |
|--------|---------------------------------------|-------|-------|
| GET    | `/api/equipment?type=&status=`        | any   | Filter by `type` (e.g. `3d_printer`) and `status` |
| GET    | `/api/equipment/:id`                  | any   | |
| GET    | `/api/equipment/:id/availability?from=&to=` | any | Taken slots in the window (default: next 7 days, max 31). Doesn't reveal who booked |
| POST   | `/api/equipment`                      | admin | `{ name, type, description?, location?, status?, max_booking_hours? }` |
| PATCH  | `/api/equipment/:id`                  | admin | Any of the fields above. Set `status: "maintenance"` to block new bookings |
| DELETE | `/api/equipment/:id`                  | admin | Also deletes its bookings; prefer `status: "retired"` to keep history |

Equipment `status` is one of `available`, `maintenance` or `retired`. Only `available` machines can be booked.

### Bookings
| Method | Path                                           | Notes |
|--------|------------------------------------------------|-------|
| POST   | `/api/bookings`                                | `{ equipment_id, start_time, end_time, purpose? }`. ISO 8601 times |
| GET    | `/api/bookings?status=&upcoming=true&equipment_id=` | Students see their own; admins see all |
| GET    | `/api/bookings/:id`                            | Owner or admin (others get 404) |
| PATCH  | `/api/bookings/:id/cancel`                     | Owner or admin, until the booking has ended |

**Booking rules:** `start_time` must be in the future, `end_time` must be after `start_time`, the length can't exceed the machine's `max_booking_hours`, and the machine must be `available`.

### Example

```bash
curl -X POST http://localhost:3000/api/bookings \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"equipment_id":1,"start_time":"2026-12-01T09:00:00Z","end_time":"2026-12-01T11:00:00Z","purpose":"Drone frame"}'
```

### Errors

Errors come back as `{ "error": "message" }` with:
`400` invalid input · `401` not logged in or bad token · `403` not allowed · `404` not found · `409` conflict (slot taken, duplicate email, machine unavailable, already cancelled).

## Project structure

```
db/schema.sql            tables, enums, and the no_double_booking constraint
scripts/migrate.js       applies schema.sql (safe to run again)
scripts/seed.js          admin account + sample machines
src/app.js               Express app (routes + error handling)
src/server.js            starts the HTTP server
src/config.js, db.js     env config and pg connection pool
src/middleware/          JWT auth, role checks, error → HTTP mapping
src/routes/              auth, equipment, bookings
test/api.test.js         integration tests (node:test + supertest)
```
