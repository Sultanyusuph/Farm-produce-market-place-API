# Farm Produce Marketplace API

A REST API where **farmers list produce**, **buyers place orders and pay with Paystack**, and **prices are tracked over time** so anyone can see market trends.

**Stack:** Node.js (Express 5), MongoDB (Mongoose), Zod validation, JWT auth, Paystack (test mode), `node:test` + Supertest.

## Features

- **Accounts and roles:** farmers, buyers and admins, with JWT auth. Anyone can sign up as a farmer or a buyer; admin accounts can't be self-registered.
- **Produce listings:** category, unit (kg, bag, basket, tuber…), price, stock, location, harvest date, organic flag. Deleting a listing only hides it, so past orders and price history stay intact.
- **Search and filtering:** full-text search on name and description, plus filters for category, unit, state, LGA, farmer, price range, in-stock, organic and harvest date. Results can be sorted and paginated.
- **Price tracking:**
  - every price change is saved as a history point
  - per-listing history with a summary (first, min, max, % change)
  - day, week or month trends for a produce across all farmers, split by unit (a kg and a bag aren't comparable)
  - a snapshot of current market prices
- **Orders:**
  - prices come from the listing, never from the client
  - stock is reserved with atomic conditional updates, so concurrent orders can't oversell
  - status workflow with checks on who may make each change
  - unpaid orders expire automatically and their stock is released
- **Paystack payments:**
  - initialize a transaction (amount in kobo) and send the buyer to checkout
  - verify the payment and handle the redirect callback
  - **HMAC-SHA512 webhook signature checks**; every webhook is re-checked with Paystack before an order is marked paid
  - safe to receive the same payment more than once
  - rejects underpayments
  - a payment that lands on a cancelled order is flagged for a refund

## Quick start

```bash
cp .env.example .env          # add your Paystack test secret key
docker compose up -d mongo    # or point MONGO_URI at any MongoDB 5+
npm install
npm run seed                  # demo users, 10 listings, 12 weeks of price history
npm run dev                   # http://localhost:4000
```

Or run everything in Docker: `docker compose up --build`.

Seeded logins (password `password123`): `musa@farmmarket.test` and `ngozi@farmmarket.test` (farmers), `tunde@farmmarket.test` and `amaka@farmmarket.test` (buyers), `admin@farmmarket.test`.

### Tests

```bash
MONGO_URL=mongodb://localhost:27017 npm test
```

Without `MONGO_URL`, the tests start an in-memory MongoDB (`mongodb-memory-server`, which downloads a `mongod` binary on first run). Each run uses a throwaway database. Paystack's HTTP calls are stubbed, but webhook signatures are computed for real. CI runs the suite against a MongoDB service container (`.github/workflows/ci.yml`).

## API

All responses are JSON: `{ success, data, meta? }` on success, or `{ success: false, message, details? }` on error. Authenticated routes need `Authorization: Bearer <token>`.

### Auth

| Method | Path | Who | Notes |
|---|---|---|---|
| POST | `/api/auth/register` | public | `{ name, email, password, role: "farmer"\|"buyer", phone?, farmName?, location? }` |
| POST | `/api/auth/login` | public | `{ email, password }` returns `{ user, token }` |
| GET | `/api/auth/me` | any | current user |
| PATCH | `/api/auth/me` | any | update name, phone, farmName, location |

### Products

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/api/products` | public | search and filter (see below) |
| GET | `/api/products/mine` | farmer | your listings, including inactive ones |
| GET | `/api/products/:id` | public | |
| GET | `/api/products/:id/price-history` | public | `?from=&to=&limit=` |
| POST | `/api/products` | farmer | `{ name, category, unit, pricePerUnit, quantityAvailable, description?, minOrderQuantity?, location?, harvestDate?, isOrganic?, images? }` |
| PATCH | `/api/products/:id` | owner/admin | a price change adds a history point |
| DELETE | `/api/products/:id` | owner/admin | hides the listing |

**Query parameters for `GET /api/products`:**

| Param | Example | |
|---|---|---|
| `q` | `maize` | full-text search |
| `category` | `grains` | grains, tubers, vegetables, fruits, legumes, livestock, poultry, fish, dairy, spices, oil-seeds, other |
| `unit` | `bag` | kg, tonne, bag, basket, crate, bunch, tuber, litre, piece, dozen |
| `state`, `lga` | `Kaduna` | case-insensitive |
| `farmer` | `<userId>` | |
| `minPrice`, `maxPrice` | `10000` | Naira, per unit |
| `inStock`, `organic` | `true` | |
| `harvestedAfter` | `2026-11-01` | |
| `sort` | `price_asc` | `newest` (default), `oldest`, `price_asc`, `price_desc`, `quantity_desc`, `relevance` (default when `q` is set) |
| `page`, `limit` | `1`, `20` | `limit` ≤ 100 |

### Prices

| Method | Path | Notes |
|---|---|---|
| GET | `/api/prices/trends` | `?produce=yellow maize` or `?category=grains`, plus `unit`, `state`, `interval=day\|week\|month` (default week), `from`, `to`. Returns one series per unit with avg, min, max and sample count per period, plus `changePercent`. |
| GET | `/api/prices/market` | `?category=&state=&produce=`. Average, min and max asking price, listing count and total stock across active, in-stock listings. |

Produce is grouped by name, ignoring case and extra spaces, so "Yellow Maize" and "yellow  maize" count as the same item.

### Orders

| Method | Path | Who | Notes |
|---|---|---|---|
| POST | `/api/orders` | buyer/farmer | `{ items: [{ product, quantity }], deliveryAddress?, notes? }`. All items must come from one farmer, and you can't order your own produce. |
| GET | `/api/orders` | any | buyers see their purchases, farmers see sales and purchases, admins see all. `?status=&page=&limit=` |
| GET | `/api/orders/:id` | buyer/farmer/admin | |
| PATCH | `/api/orders/:id/status` | see below | `{ status, note? }` |

**Order lifecycle:**

| From | To | Allowed |
|---|---|---|
| pending | paid | Paystack only (verify, callback or webhook) |
| pending | cancelled | buyer, farmer, admin (stock is released) |
| paid | processing | farmer, admin |
| processing | shipped | farmer, admin |
| shipped | delivered | buyer, farmer, admin |
| paid / processing | cancelled | admin only (stock is released; refund is handled separately) |

Unpaid orders older than `PENDING_ORDER_TTL_MINUTES` (default 60) are cancelled by a background check every 5 minutes, and their stock goes back on the listing.

### Payments (Paystack)

| Method | Path | Who | Notes |
|---|---|---|---|
| POST | `/api/payments/initialize` | order's buyer | `{ orderId }` returns `{ authorizationUrl, reference, accessCode }` |
| GET | `/api/payments/verify/:reference` | order's buyer/admin | checks the payment with Paystack and updates the order |
| GET | `/api/payments/callback?reference=` | public | set this as `PAYSTACK_CALLBACK_URL`; Paystack redirects here after checkout |
| POST | `/api/payments/webhook` | Paystack | signature checked with `x-paystack-signature` |

**Trying a test payment:**

1. Get a test secret key (`sk_test_…`) from the Paystack dashboard under Settings → API Keys & Webhooks, and put it in `.env` as `PAYSTACK_SECRET_KEY`.
2. Log in as a buyer, create an order, then call `POST /api/payments/initialize`.
3. Open `authorizationUrl` and pay with one of Paystack's test cards (listed in Paystack's docs under "Test Payments").
4. You're redirected to `/api/payments/callback`, which marks the order `paid`. You can also call `GET /api/payments/verify/:reference` yourself.
5. To receive webhooks locally, expose the API with a tunnel (e.g. ngrok) and set the webhook URL in the Paystack dashboard to `https://<tunnel>/api/payments/webhook`.

## Project structure

```
src/
  app.js              Express app (middleware, routes)
  server.js           startup, order-expiry loop, graceful shutdown
  config/             env config, DB connection
  models/             User, Product, PriceHistory, Order
  validators/         Zod schemas for each route
  middleware/         auth (JWT, roles), validation, errors
  services/           paystack, priceService (history/trends/market), orderService (stock, workflow, payments)
  controllers/        request handlers
  routes/
scripts/seed.js       demo data
tests/                node:test + supertest
```

## Design notes

- **Money:** prices are stored in Naira and converted to kobo only when talking to Paystack. On payment, the amount Paystack confirms is compared with the order total.
- **No multi-document transactions:** stock is reserved with `findOneAndUpdate({ quantityAvailable: { $gte: qty } }, { $inc: … })`, and undone if a later item in the order fails. This runs on a standalone MongoDB; no replica set needed.
- **Status changes use compare-and-set:** `findOneAndUpdate({ _id, status: current })`. A concurrent cancel and payment can't both win, and stock is never released twice.
- **Trends are averages of recorded price points** per period. A point is recorded when a listing is created or its price, name, unit or category changes.
- **Rate limits:** 50 requests per 15 minutes on `/api/auth` and 300 per minute on the rest of `/api`. Both are off when `NODE_ENV=test`.
