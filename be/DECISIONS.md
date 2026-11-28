# Design Decisions — Reliable Checkout & Rewards Service

This document records the invariants, ambiguities, and material design decisions for the
service. It is updated as implementation proceeds; the “Implemented vs deferred” section
is the authoritative status list.

---

## System invariants

1. `product.inventory >= 0` at all times, enforced by a DB `CHECK` and a conditional
   decrement (`... WHERE inventory >= quantity`).
2. A cart has at most one order (`orders.cart_id UNIQUE`).
3. A checkout either fully commits — order, inventory decrement, coupon redemption, cart
   status — or fully rolls back.
4. Inventory is decremented by exactly the ordered quantity, once per order.
5. `totalCents = subtotalCents - discountCents`, with `0 <= discountCents <= subtotalCents`
   and `totalCents >= 0`.
6. Order lines are immutable snapshots of product name, unit price, quantity, and line
   total; later product edits never rewrite order history.
7. At most one coupon per milestone (`coupons.milestone UNIQUE`), generated only when the
   milestone has been reached and not already rewarded.
8. A coupon is marked `REDEEMED` only by the order that commits in the same transaction.
9. Report reads never mutate state and reconcile with persisted orders and coupons.
10. An idempotent replay returns the original status and body; the same key with a
    different request fingerprint is rejected.

---

## Ambiguities and chosen semantics

| Ambiguity | Chosen semantics |
|---|---|
| Price changes between add-to-cart and checkout | Cart shows snapshot and current price with `priceChanged`; checkout re-prices from current rows and returns `409 PRICE_CHANGED` unless `acceptPriceChanges: true`. |
| Availability changes between add-to-cart and checkout | Checkout validates current inventory; shortage always returns `409 INSUFFICIENT_INVENTORY` (no override). |
| What “every nth order” counts | Successfully placed orders only; failed or rolled-back checkouts never count. |
| Coupon lifetime | No expiry by default (`expiresAt = null`); schema and validation support expiry but it is not enabled. |
| Coupon discount basis | Percentage of order subtotal, rounded down to whole cents, capped at the subtotal. |
| Coupon ownership | Global pool; any cart may redeem an available coupon once. Per-customer ownership is deferred. |
| Payment | A successful checkout is treated as payment success; no payment provider is integrated. |
| Rounding | Integer cents only; discount rounds down in favour of the merchant. |
| Retried checkout after commit but before response | Same idempotency key replays the stored response; a different key on an already checked-out cart returns the existing order id in error details. |

---

## Material decisions

### Decision: PostgreSQL is the correctness authority; Redis only coordinates

**Context:** Checkout must remain correct under retries, concurrent requests, and multiple
service instances.

**Options considered:**
- Option A: Keep state in memory with process-level locks.
- Option B: Use Redis as the primary store and locking mechanism.
- Option C: Use PostgreSQL transactions and row locks as the source of truth, with Redis
  for fast cross-instance coordination.

**Choice:** Option C.

**Why:** In-memory state cannot survive restarts or scale across instances. Redis alone is
not transactional with order writes and can lose data under eviction. PostgreSQL gives
atomic multi-row updates, `SELECT ... FOR UPDATE`, and durable constraints.

**Consequences:** Checkout fails closed with `503` if Redis is unavailable, but correctness
does not depend on Redis. Horizontal scaling is possible without redesigning invariants.

---

### Decision: Idempotent checkout via `Idempotency-Key` plus a persisted record

**Context:** Clients retry checkouts after timeouts and must not create duplicate orders or
double-decrement inventory.

**Options considered:**
- Option A: Rely on the unique `orders.cartId` constraint alone.
- Option B: Store idempotency records keyed by client-supplied key, with request hashing.
- Option C: Only use a short-lived Redis lock.

**Choice:** Option B, complemented by a Redis lock and the unique cart-order constraint.

**Why:** The unique constraint prevents a second order for the same cart but cannot return
the original response or distinguish a legitimate retry from a key-reuse error. A persisted
record stores the original status and body, and request hashing rejects key reuse with a
different payload.

**Consequences:** A small crash window exists between commit and recording the response;
the residual case is handled by returning the existing order id in `CART_ALREADY_CHECKED_OUT`
details. Records are given a TTL so the table does not grow without bound.

---

### Decision: Single transaction with sorted pessimistic locks and conditional decrement

**Context:** Concurrent checkouts must not oversell inventory, and concurrent transactions
must not deadlock.

**Options considered:**
- Option A: Optimistic version columns with retry loops.
- Option B: Pessimistic `SELECT ... FOR UPDATE` in a single transaction, locking products
  in sorted id order.
- Option C: `SERIALIZABLE` isolation with retries.

**Choice:** Option B, with a conditional `UPDATE ... WHERE inventory >= quantity` as a
second guard.

**Why:** Sorted lock ordering prevents deadlocks between carts that share products. The
conditional update asserts exactly one row is affected per line, so an inventory violation
cannot slip through even if a read is stale.

**Consequences:** Contended products serialise briefly; correctness is explicit and easy to
test. Long transactions can outlive Redis locks, but PostgreSQL remains authoritative.

---

### Decision: Snapshot prices in carts and re-price at checkout with explicit consent

**Context:** Product prices can change after an item is added, and silently charging a
different price is unsafe.

**Options considered:**
- Option A: Always charge the price snapshot at add time.
- Option B: Always charge the current price.
- Option C: Detect price drift and require `acceptPriceChanges: true` to proceed.

**Choice:** Option C.

**Why:** Option A can under- or over-charge relative to the catalog. Option B silently
changes the customer's expected total. Option C makes the change explicit and returns
per-item details so the client can decide.

**Consequences:** Checkout may need one extra round trip after a price change. Orders always
snapshot the prices actually charged.

---

### Decision: Coupon generation serialised by advisory lock and unique milestone

**Context:** Two administrators (or concurrent requests) may try to generate the coupon for
the same milestone.

**Options considered:**
- Option A: Check-then-insert without a lock.
- Option B: `UNIQUE(milestone)` alone and handle the constraint error.
- Option C: `pg_advisory_xact_lock` around the read/compute/insert, plus `UNIQUE(milestone)`.

**Choice:** Option C.

**Why:** The advisory lock serialises generation so the earliest unrewarded milestone is
computed consistently. The unique constraint remains the final safety net if the lock is
bypassed.

**Consequences:** Coupon generation is briefly serialised; repeated calls without a new
eligible milestone return `409 MILESTONE_NOT_ELIGIBLE` with the current count and next
milestone.

---

### Decision: Redeem coupons inside the checkout transaction

**Context:** A coupon must never be consumed by a checkout that fails, and must not be
redeemed twice under concurrency.

**Options considered:**
- Option A: Mark the coupon redeemed before the order transaction.
- Option B: Lock the coupon row and mark it redeemed in the same transaction as the order.
- Option C: Use a separate redemption table updated asynchronously.

**Choice:** Option B.

**Why:** Marking before the transaction risks losing the coupon on rollback. Asynchronous
redemption complicates read consistency and the “at most once” guarantee.

**Consequences:** A failed checkout leaves the coupon `AVAILABLE`; concurrent redemptions
serialise on the row lock and exactly one wins.

---

### Decision: Integer cents with floor rounding

**Context:** Money calculations must be exact and order totals must never go negative.

**Options considered:**
- Option A: Store decimal/currency strings and use a decimal library.
- Option B: Store integer minor units (`bigint` cents) and compute with integers.
- Option C: Store JavaScript floats.

**Choice:** Option B.

**Why:** Integers avoid floating-point drift. `bigint` in PostgreSQL and a transformer to
`number` keep values exact below `2^53`. Floats are unacceptable for money.

**Consequences:** Discounts round down (`floor(subtotal * percent / 100)`), favouring the
merchant, and totals are clamped so they can never be negative.

---

### Decision: Fastify HTTP adapter

**Context:** The service needs a high-throughput HTTP layer with modern plugin support.

**Options considered:**
- Option A: NestJS default Express adapter.
- Option B: NestJS Fastify adapter (`@nestjs/platform-fastify`).

**Choice:** Option B.

**Why:** Fastify provides lower overhead and first-class plugins for security headers and
CORS. NestJS supports it fully, including Swagger.

**Consequences:** Middleware and Swagger setup must use Fastify-compatible patterns; raw
Express middleware is not available.

---

### Decision: Stable error envelope with machine-readable codes

**Context:** Clients need to distinguish validation failures, conflicts, and dependency
outages, and error responses must not leak internals.

**Options considered:**
- Option A: Ad-hoc messages and default framework errors.
- Option B: A single envelope with `error.code`, `error.message`, optional `details`,
  `requestId`, and `timestamp`.

**Choice:** Option B.

**Why:** Stable codes let clients branch reliably; a request id ties client reports to
server logs. A global filter maps unknown errors to `INTERNAL_ERROR` without exposing stack
traces or SQL.

**Consequences:** Every controller and filter must use the shared error model. Logging is
required for diagnosability because clients see only the sanitised envelope.

---

## Transaction, concurrency, and idempotency strategy

1. Require an `Idempotency-Key`; acquire `lock:idem:{key}` in Redis with a bounded wait.
2. Look up the idempotency record: replay completed same-hash requests, reject reused keys,
   reject fresh in-progress keys, take over stale ones.
3. Acquire `lock:checkout:cart:{cartId}` as a fast-fail optimisation.
4. In one PostgreSQL transaction: lock the cart, load items, lock products in sorted id
   order, validate existence/price/inventory, lock and validate any coupon, compute totals,
   conditionally decrement inventory, insert order and snapshots, mark the cart checked out,
   and redeem the coupon.
5. Record the completed response; release Redis locks in `finally` using compare-and-delete.

PostgreSQL row locks and constraints are authoritative; Redis only shortens contention.

---

## Money and rounding rules

- All amounts are integer cents; no floats, `parseFloat`, or `toFixed`.
- `lineTotalCents = unitPriceCents * quantity`.
- `subtotalCents = sum(lineTotalCents)`.
- `discountCents = min(subtotalCents, floor(subtotalCents * discountPercent / 100))`.
- `totalCents = subtotalCents - discountCents`, always `>= 0`.
- Database `bigint` values are converted to `number` through a transformer.

---

## Error model

Responses use:

```json
{
  "error": {
    "code": "INSUFFICIENT_INVENTORY",
    "message": "Not enough inventory for product ...",
    "details": { "productId": "...", "requested": 2, "available": 1 }
  },
  "requestId": "...",
  "timestamp": "2026-..."
}
```

Status codes: `400` validation, `401` auth, `404` missing, `409` state/conflict, `422`
business-rule violation, `503` dependency unavailable. Codes are stable strings; stack
traces and SQL are never returned.

---

## Implemented vs deferred

**Implemented:** _(updated as work lands)_

- Project scaffold with NestJS on the Fastify adapter and strict TypeScript.
- Fail-fast configuration with Joi validation and typed config access.
- Docker Compose for PostgreSQL 16 and Redis 7.
- TypeORM data source and connection bootstrap with `synchronize: false`.
- Entities for products, carts, cart items, orders, order items, coupons, and
  idempotency records, with a safe `bigint` → `number` transformer.
- Hand-written migration encoding uniqueness, foreign keys, and money/quantity checks.
- Idempotent seeder with five products, including one limited to three units.
- Stable error codes, `DomainError`, global exception filter, and request-ID hook.
- Admin API key guard using constant-time comparison.
- Integer money helpers, canonical request hashing, and timing-safe comparison.
- Redis service with `SET NX PX` lock acquisition, Lua compare-and-delete release, and
  bounded wait.
- Health endpoint checking PostgreSQL and Redis, returning `503` when either is down.
- Seed, migration, test, lint, and typecheck scripts.
- Initial decision record (this file).
- Cart view with snapshot + current price + `priceChanged` flag.
- Idempotent checkout via `Idempotency-Key` header, Redis lock, and persisted response record.
- Single transaction with sorted pessimistic locks and conditional inventory decrement.
- Coupon redemption inside the checkout transaction (ensuring atomicity, exactly-once redemption, and that failed checkouts never consume a coupon).
- `skipMiddie` Fastify adapter option to avoid `@fastify/middie` ESM incompatibility with Jest and ensure testability.
- Admin API endpoints: `POST /admin/coupons/generate` with `X-Admin-Key` guard, `GET /admin/reports/summary` returning reconciled financial metrics.
- Coupon generation serialised by `pg_advisory_xact_lock` with `UNIQUE(milestone)` as safety net.
- Admin reports are read-only `SELECT` queries that never mutate state.
- Swagger/OpenAPI documentation at `/docs` (Basic auth via `WWW-Authenticate: Basic`), `/docs-json`, `/docs-yaml`.
- Money/rounding utilities with integer cents, BigInt-safe math, and discount capping.
- Report reconciliation: net = gross − discounts; counts match persisted rows; repeated GET is read-only.
- Idempotent retry: same key replays original response; different key on checked-out cart returns existing order id.
- Concurrent inventory: sorted lock ordering prevents deadlocks; oversell prevented by conditional decrement.
- Coupon double-redeem: unique milestone constraint + advisory lock; failed checkout leaves coupon AVAILABLE.

**Deferred (intentional):**

- Real payment provider, refunds, tax, shipping, multi-currency.
- Shopper accounts and full shopper authentication; only admin key and docs auth.
- Coupon expiry campaigns, per-customer ownership, coupon stacking.
- Horizontal autoscaling, read replicas, outbox/event streaming, analytics warehouse.
- Full observability stack (Prometheus/Grafana/OpenTelemetry) beyond health and logs.
- Rate limiting if the timebox does not allow it.

---

## Multiple instances and production scale

Redis locks coordinate instances and reduce contention, while PostgreSQL transactions and
constraints preserve correctness if locks expire or a process dies. For production scale:
run migrations as a separate deploy step, use a least-privilege database role, enable Redis
auth/TLS, add connection pooling, and monitor lock wait times and constraint conflicts.
Idempotency records and orders can be partitioned or archived as they grow. A later
evolution would add an outbox for downstream events, but the checkout path remains
transactional.

---

## AI usage

AI assistance was used to draft the scaffold, configuration, schema, utilities, and this
decision record. All generated code is reviewed, typechecked, linted, and tested.

---

### Decision: Entity organization — centralize in `src/database/entities/`

**Context:** Entity files existed in two locations: `src/modules/*/entities/` and `src/database/entities/`. TypeORM was configured to load from both paths. This duplication caused confusion and potential inconsistencies when importing entities from service files.

**Options considered:**
- Option A: Keep entities in both locations and update all imports to use the module-relative path.
- Option B: Remove module-level entities and centralize all entities in `src/database/entities/`, updating all import paths to use `../../database/entities/`.
- Option C: Keep module-level entities and add `autoLoadEntities: true` only, removing explicit entity paths.

**Choice:** Option B.

**Why:** Centralizing entities in `src/database/entities/` eliminates duplication, makes the TypeORM entity path configuration cleaner (`${__dirname}/entities/*.entity{.ts,.js}` only), and ensures all service files import from a single, consistent location. The repository files already import from `src/database/entities/`, so this alignment brings the whole codebase into a single pattern. The module-level entity files were redundant since TypeORM discovers entities via the data source options, not module exports.

**Consequences:** All service files, view transformers, and test helpers must import entities from `../../database/entities/` instead of module-relative paths. The removed module-level entity files are: `cart.entity.ts`, `cart-item.entity.ts`, `order.entity.ts`, `order-item.entity.ts`, `product.entity.ts`, `coupon.entity.ts`, `idempotency-record.entity.ts`. TypeORM no longer loads entities from the modules path.

---

## What to examine first with two more hours

1. Stress the idempotency crash window and decide whether to add a recovery sweep.
2. Add property-based tests for money rounding and discount capping.
3. Evaluate whether `SERIALIZABLE` or retry-aware optimistic locking outperforms pessimistic locking under realistic contention.
4. Add rate limiting and structured request logging with redaction tests.
5. Verify that cart view price-change detection and idempotent replay work correctly across instance restarts.
6. Verify coupon generation idempotency under concurrent admin requests and report reconciliation correctness.
7. Evaluate whether to add a test framework compatible with the Jest/TypeScript setup, consolidate coverage with unit and e2e tests.
8. Verify that cart view price-change detection and idempotent replay work correctly across instance restarts and Redis lock expiry scenarios.
9. Assess coupon generation concurrency under realistic admin load and report reconciliation correctness.

---

## Senior-review flaws found and fixed

- **ESM-only framework vs test runtime.** NestJS 12 could not be loaded by Jest on Node 22;
  aligned on NestJS 11 (CommonJS) so unit and integration tests run reliably.
- **Duplicate not-found handler.** A custom Fastify handler conflicted with the one Nest
  registers; removed it and relied on Nest's exception path, which feeds the global filter
  and still returns the standard envelope.
- **Stale incremental build output.** A TypeScript-version change left an old
  `tsbuildinfo`, producing an incomplete `dist`; cleared the cache and rebuilt.
- **Bigint values arrive as strings.** PostgreSQL returns `bigint` as text; a transformer
  converts values to safe integers and rejects values above `Number.MAX_SAFE_INTEGER`.
- **`@fastify/middie` ESM incompatibility.** Jest could not `require` the ESM-dependent
  `@fastify/middie`; resolved by using the FastifyAdapter `skipMiddie` option and
  configuring the adapter without the middie plugin for testability and production safety.
- **Admin API key guard scope.** The `AdminApiKeyGuard` applies to all `/admin/*` routes;
  ensure no other routes accidentally require admin authentication.

## Database Structure

### Entities

Entities are defined in `src/database/entities/` directory and mapped to PostgreSQL tables using TypeORM. The following entities are provided:

- `Product` - product catalog with price and inventory
- `Cart` - shopping cart with ACTIVE/CHECKED_OUT status
- `CartItem` - cart items with snapshot prices
- `Coupon` - reward coupons with milestone-based generation
- `Order` - placed orders linked to a cart (unique cart_id)
- `OrderItem` - order line items with snapshotted product data
- `IdempotencyRecord` - idempotency key tracking for checkout retries

Each entity uses a `bigint` transformer for `price_cents` and `total_cents` columns to ensure exact integer cents representation without floating-point precision issues.

**Note:** Entity files were relocated from `src/modules/*/entities/` to `src/database/entities/` during implementation. All service files, view transformers, and test helpers now import from `../../database/entities/`. The module-level entity files have been removed.

### Repositories

Repository pattern is implemented in `src/database/repositories/` directory to provide a clean abstraction layer over TypeORM's data access operations. The following repositories are provided:

- `ProductRepository` - product search and creation (by SKU, ID, existence check)
- `CartRepository` - cart management (find active, update status)
- `CartItemRepository` - cart item management (find by cart, existence check)
- `CouponRepository` - coupon management (find by milestone, code, order association)
- `OrderRepository` - order management (find by cart, status updates, counting)
- `OrderItemRepository` - order item management (find by order, product associations)
- `IdempotencyRecordRepository` - idempotency tracking (find by key, status management, cleanup)

Repositories encapsulate TypeORM's `Repository` operations (`find`, `findOne`, `save`, `remove`, `count`) and provide domain-specific methods for business logic, ensuring data access patterns are consistent across the application.

