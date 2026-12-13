# NestJS API + Firebase — endpoint contract

Every endpoint the Angular app already calls or the admin engine declares, so the NestJS API can
be built without guessing. Derived from the frontend sources of truth: `src/app/data/apis/rest-*`,
`src/app/domain/contracts.ts`, `src/app/schemas/*.schema.ts`, and `@tinya-code/gas-admin-ui`
(driver `rest`). The JSON files in `src/app/data/mocks/json/` are the exact response bodies this
API must serve.

Base URL: `environment.apiUrl` = `http://localhost:3000/api/v1` → **all paths below are prefixed
with `/api/v1`**.

## Quick path

1. NestJS with `setGlobalPrefix('api/v1')`; modules: `auth`, `campaigns`, `coupons`, `admin`,
   `super`, `upload`.
2. Firebase Admin SDK for auth (verify ID tokens) + Firestore as the database.
3. Implement the 9 public/auth endpoints first (they unblock the public site), then the 25 admin
   ones.
4. Verify against the mocks: point `environment.useMocks` to `false` and run `ng test` +
   `ng build`.
5. Run the acceptance criteria (AC) of each section against the running API.

## Token & session model

The API handles **two distinct token types**. Mixing them up is the #1 integration bug.

| Token | Used by | Issued by | Verified by API |
| --- | --- | --- | --- |
| **Firebase ID token** | Public site (`RestCampaignApi`, `RestCouponApi`) | Firebase Auth (anonymous, Google, or password) — client calls `getIdToken()` | `adminAuth.verifyIdToken(idToken)` on every request |
| **Session token** | Admin engine (`gas-admin-ui` REST driver) | `POST /auth/login` or `POST /auth/firebase` — your API signs its own JWT or opaque token | Your guard: look up token in `sessions` collection / verify your own JWT |

### Firebase ID token (public site)

- The public app signs in **anonymously** (or Google/password via the login modal) and sends
  `Authorization: Bearer <Firebase ID token>`.
- The API must call `adminAuth.verifyIdToken(token)` and use `uid` as the **client identity**
  (`clientId`) for `openedDays` and coupon issuance.
- When `appCheckSiteKey` is configured, also verify the `X-Firebase-AppCheck` header with
  `adminAppCheck.verifyToken(appCheckToken)`.
- **No session store needed** for public endpoints — Firebase ID tokens are stateless.

### Session token (admin engine)

- `POST /auth/login` → `{ token, user }`; `POST /auth/firebase` → `{ token, user }` (same shape).
- The token can be an opaque random string stored in Firestore `sessions/{token}` (with `uid`,
  `role`, `tenantId`, `expiresAt`) **or** a self-signed JWT with claims `{ sub, role, tenantId }`.
  Either works; the engine only treats it as an opaque bearer token.
- **Expiry**: recommend 1 h sliding window. On each request, if the token is within 15 min of
  expiry, include a fresh one in the response as `meta.renewedToken` — the engine swaps it in
  automatically (`renewedTokenOf()` reads `body.meta.renewedToken`).
- `GET /auth/me` → `{ user }`: the engine calls this on reload to restore the session (the REST
  driver special-cases it as a GET — `buildAuthRequest()`). Returns
  401 `{ error: { code: "AUTH_EXPIRED" } }` when the token is invalid/expired, which triggers a
  redirect to `/login`.
- `POST /auth/logout`: delete the session server-side (the client clears localStorage regardless).

### Auth error codes (admin engine)

The engine's `apiErrorInterceptor` reads `body.error.code` and reacts:

| Code | Engine behaviour |
| --- | --- |
| `AUTH_EXPIRED` | Saves the current URL as return URL, clears session, redirects to login |
| `AUTH_REQUIRED` | Clears session, redirects to login |
| `AUTH_INVALID` | Clears session, redirects to login |

Return these inside the admin error envelope (below).

## User & identity model — who exists and how each user is created

There is **no self-registration endpoint**. Every identity is created through one of exactly
three paths, and the API owns two of them:

| Actor | How the identity is created | When | API endpoint involved |
| --- | --- | --- | --- |
| **Public visitor** | **Firebase anonymous sign-in, client-side only** (`signInAnonymously()` in `core/auth/id-token.ts`). The API never creates this user — it only verifies the ID token and reads `uid`. | First request that needs a token (campaign load, first day open) | **None** — Firebase Auth creates the user |
| **Logged-in customer** (`usuario`) | Login modal: **Google popup** or **email/password via Firebase Auth** when `environment.firebase.apiKey` is set; **plain password** against the API's user store when it is not. Firebase Auth creates/validates the identity; the API only verifies. | User clicks "In" on the landing | `POST /auth/login` or `POST /auth/firebase` (session token only) |
| **Admin / superadmin** | **Created by a superadmin through `POST /super/admins`.** The API must: (1) create the Firebase Auth user with the given email + generated/temporary password, (2) set custom claims `{ role, tenantId }`, (3) write `users/{uid}` = `{ email, name, role, tenantId, active: true }`. | Onboarding from `/super/tenants` or `/super/admins` UI | `POST /super/admins` (endpoint 31) — **the only user-creation endpoint** |

Rules:

- **Roles**: `usuario` (public), `admin` (one tenant), `superadmin` (all tenants). Stored in
  `users/{uid}.role` and mirrored as a Firebase custom claim for admins.
- **Tenants**: created via `POST /super/tenants` (endpoint 26). An admin's `tenantId` is assigned
  at creation (`superAdminsSchema` makes it a required relation); it is **not** editable by the
  admin themselves.
- **Deactivation** (endpoint 33) sets `active: false` and revokes the Firebase refresh token
  (`adminAuth.revokeRefreshTokens(uid)`); it never hard-deletes — audit data must survive.
- **Passwords are never returned** in any response, and `auth/users.json` in the repo is
  **mock-only** seed data, not a production store.
- The public site does not need a user directory at all: identity = Firebase `uid`, nothing else.

### Identity resolution on every authenticated request — `uid` is the key, never the email

Firebase **already validated the token** before your API sees it: `adminAuth.verifyIdToken(idToken)`
checks signature, expiry, audience and revocation. Your API does **no credential comparison of its
own** — it resolves *who* the token belongs to and *what* they may do:

```
Request carries  Authorization: Bearer <Firebase ID token>
        │
        ▼
adminAuth.verifyIdToken(idToken)          ← Firebase owns validation (signature/expiry/revocation)
        │  returns { uid, email, ... }
        ▼
Firestore  users/{uid}                    ← LOOKUP BY uid (the doc ID), not by email
        │  returns { email, name, role, tenantId, active }
        ├─ doc missing      → 401/403 (identity exists in Firebase Auth but was never
        │                      provisioned — only POST /super/admins creates users)
        ├─ active === false → 403 (also revoked via revokeRefreshTokens at deactivation)
        └─ ok               → attach { uid, role, tenantId } to the request, proceed
```

Rules:

- **`uid` is the stable key.** `users/{uid}` is created with the Firebase `uid` as its document ID
  (`POST /super/admins`), so the lookup is a single deterministic read. The **email is display
  data only**: users can change or verify a new email in Firebase Auth at any time, so resolving
  by email would break logins on rename, require case/alias normalization, and could collide.
  Never match `users` by `email` — if the doc ID is not the `uid`, that is a data bug to fix, not
  a fallback to implement.
- **Email comparison is not authentication.** The token's `email` is *Firebase's* assertion and is
  already trustworthy; comparing it against a Firestore field adds no security, only a way to
  fail. You may *sync* it (`users/{uid}.email = token.email` on login, for freshness) but never
  *gate* on it.
- **Authorization comes from Firestore, not from the token.** Roles and `tenantId` live in
  `users/{uid}`; the API re-reads them on every request (or on a short cache) so disabling an
  admin takes effect immediately. Custom claims `{ role, tenantId }` are a convenience mirror for
  rules/lookups — **Firestore stays authoritative**; a revoked admin must not keep access because a
  stale claim said otherwise.
- **Anonymous visitors have no `users/{uid}` doc — that is correct.** The public site's identity is
  the bare `uid`: it scopes `openedDays` and coupon issuance and is never provisioned into the
  user directory. A missing doc for an anonymous `uid` must therefore **not** be treated as an
  error on public endpoints — only admin-scoped endpoints require a provisioned user.
- **Same endpoint, two consumers.** `POST /auth/firebase` (admin exchange) resolves `uid` exactly
  as above and additionally issues the app session token; the public site skips the exchange and
  sends the ID token directly. The `uid` resolution logic must be one shared service — duplicating
  it in both paths is how the two drift apart.

## Conventions

| Topic | Contract |
| --- | --- |
| Auth header (public site) | `Authorization: Bearer <Firebase ID token>` + optional `X-Firebase-AppCheck` |
| Auth header (admin engine) | `Authorization: Bearer <session token>` |
| **Response envelope (public)** | **Bare DTOs** — no wrapper. `GET /public/campaigns/:slug` returns the `Campaign` object directly; the client calls `response.json()` and uses it as-is. |
| **Response envelope (admin)** | **Bare DTOs by default** — the engine unwraps `data` only when `DEFAULT_RESPONSE_UNWRAP` is configured (this app does not). Return `{ items: [...] }` only if you also configure the unwrap; otherwise return arrays/objects directly. |
| Admin verbs (engine) | `list`/`listPage` → GET, `get` → GET, `create` → POST, `update` → PUT, `remove` → DELETE; `{key}` in the path is URL-encoded |
| List query params | GET list bodies become query params (`view`, `params[…]`); the shipped list view calls plain GET with none — pagination is optional |
| List pagination (optional) | Response may carry `nextCursor` / `total` / `hasMore` (or under a `meta` key) |
| Admin error envelope | `{ "error": { "status", "message", "path"?, "code"?, "errors"? } }` — `code` drives session handling: `AUTH_EXPIRED`, `AUTH_REQUIRED`, `AUTH_INVALID` |
| Public error envelope | Flat JSON; the client only reads the HTTP status (plus `redeemedAt`/`validUntil` on specific codes) |
| Token renewal (optional) | Any response may include `meta.renewedToken`; the engine swaps it in |
| Dates | Campaign dates are plain ISO strings `YYYY-MM-DD`; datetimes are ISO 8601 UTC. Expiry comparisons happen in **America/Lima** (the mock uses `todayInLima()`) |

## 1. Auth (`auth` module)

Used by both the public login modal and the admin engine (`auth.schema.ts`).

| # | Method | Path | Request | Response | Notes |
| --- | --- | --- | --- | --- | --- |
| 1 | POST | `/auth/login` | `{ email, password }` | `{ token, user, meta? }` | Email+password against your user store. `user`: `{ id, email, name, role, tenantId? }`, roles `usuario` \| `admin` \| `superadmin`. Never returns passwords (mock file `auth/users.json` is mock-only) |
| 2 | POST | `/auth/firebase` | `{ idToken }` | `{ token, user, meta? }` | Exchanges a Firebase ID token (Google or password via Firebase Auth) for the app session token. Declared as `exchangeEndpoint` in `auth.schema.ts` |
| 3 | POST | `/auth/logout` | — | 2xx | Invalidates the session server-side (client clears storage regardless) |
| 4 | GET | `/auth/me` | Bearer session token | `{ user }` | Session restore on reload; 401 with `code: AUTH_EXPIRED` when invalid. The engine always issues this as **GET** (`buildAuthRequest()`), never POST |

### Request / response examples

```jsonc
// POST /auth/login  →  201
{ "email": "admin@aviento.com", "password": "secret" }

// 201
{
  "token": "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": {
    "id": "u_abc123",
    "email": "admin@aviento.com",
    "name": "Ana Admin",
    "role": "admin",
    "tenantId": "t_aviento"
  },
  "meta": { "renewedToken": "eyJ..." }   // optional: sliding refresh
}

// POST /auth/firebase  →  201  (same response shape)
{ "idToken": "<Firebase ID token from getIdToken()>" }

// GET /auth/me  →  200  (engine calls on reload)
// Request: Authorization: Bearer <session token>
{ "user": { "id": "u_abc123", "email": "admin@aviento.com", "name": "Ana Admin", "role": "admin", "tenantId": "t_aviento" } }

// 401 (token expired)
{ "error": { "status": 401, "message": "Session expired", "code": "AUTH_EXPIRED" } }
```

### Acceptance criteria

- [ ] **AC-1.1** Given valid credentials, `POST /auth/login` returns 201 with `token` + `user`
      containing `role` and (for admins) `tenantId`; the response body never contains a password
      field.
- [ ] **AC-1.2** Given an expired/invalid session token, `GET /auth/me` returns 401 with
      `error.code = "AUTH_EXPIRED"`.
- [ ] **AC-1.3** Given a valid Firebase ID token, `POST /auth/firebase` returns the same shape as
      `/auth/login` and the returned session token is accepted by `GET /auth/me`.
- [ ] **AC-1.4** After `POST /auth/logout`, the previous token is rejected by `GET /auth/me`
      with `AUTH_EXPIRED`.
- [ ] **AC-1.5** A session token within 15 min of expiry gets `meta.renewedToken` on any admin
      response, and the renewed token works while the old one is rejected after expiry.

## 2. Public campaigns (`campaigns` module)

Implemented by `RestCampaignApi`; shapes in `src/app/domain/campaign.types.ts`.

| # | Method | Path | Response | Errors | Notes |
| --- | --- | --- | --- | --- | --- |
| 5 | GET | `/public/campaigns/:slug` | `Campaign` = `{ id, slug, status, config, openedDays }` | 404 `Campaign not found` | `status`: `draft`\|`live`\|`paused`. `openedDays` = days opened **by the calling client** (from its ID token) |
| 6 | POST | `/campaigns/:id/days/:n/open` | `{ openedDays: number[], coupon?: Coupon }` | 400 invalid day | **Idempotent**: same campaign+day+client → same result. Records the open AND, when the day is a coupon day, issues the coupon — atomically (transaction) |

Endpoint 6 is called **twice for the same coupon day** by the frontend, and both calls hit the
same path:

1. `CalendarOrchestratorService.abrir()` → `openDay` when the cell is clicked (any day type);
2. `CouponDayComponent`'s effect → `issue` the moment the modal renders a `tipo: 'cupon'` day.

Therefore: **always** record the open and return `openedDays`; include `coupon` **only when**
`config.dias[n].tipo === 'cupon'`. A missing `coupon` on a non-coupon day is correct, not an
error. (The client's `issue()` throws if a coupon day's response lacks `coupon` — that is the
only case where it is a bug.)

```jsonc
// GET /public/campaigns/aviento  →  200  (bare Campaign, no wrapper)
{
  "id": "c_aviento",
  "slug": "aviento",
  "status": "live",
  "config": { /* full CampaignConfig — same shape as mock JSON */ },
  "openedDays": [1, 2, 3, 4, 5]
}

// POST /campaigns/c_aviento/days/6/open  →  201  (day 6 is tipo "cupon")
{ "openedDays": [1, 2, 3, 4, 5, 6],
  "coupon": { "code": "EN-06-K3F9-7QX2M", "campaignId": "c_aviento", "day": 6,
               "status": "issued", "validFrom": "2026-12-06", "validUntil": "2026-12-31",
               "titulo": "20% off", "beneficio": "20% de descuento" } }

// POST /campaigns/c_aviento/days/7/open  →  201  (day 7 is tipo "mensaje")
{ "openedDays": [1, 2, 3, 4, 5, 6, 7] }   // no "coupon" key
```

### Acceptance criteria

- [ ] **AC-2.1** Given an unknown slug, `GET /public/campaigns/:slug` returns 404.
- [ ] **AC-2.2** Given a valid slug, the response is the **bare** `Campaign` object (no
      `data`/`items` wrapper) and `openedDays` contains only days opened by the **calling**
      `uid` — never another client's.
- [ ] **AC-2.3** Opening the same day twice returns the same `openedDays` (idempotent, no
      duplicates) and, for coupon days, the **same coupon code** both times.
- [ ] **AC-2.4** Opening a day `n` outside `1..config.calendario.totalDias` returns 400.
- [ ] **AC-2.5** Opening a non-coupon day returns `openedDays` without a `coupon` key.

## 3. Public coupons (`coupons` module)

Implemented by `RestCouponApi`; shapes in `src/app/domain/contracts.ts`.

### 3.1 Coupon lifecycle — when a coupon is created

A coupon is created **only** by endpoint 6 (`POST /campaigns/:id/days/:n/open`), and only when
**all** of these hold — this mirrors `MockCouponApi.issue()`:

1. `n` is within `1..config.calendario.totalDias`, **and**
2. `config.dias[n].tipo === 'cupon'`, **and**
3. no coupon already exists for `(campaignId, n, clientId)` — checked inside the same transaction
   that writes it (idempotency).

Everything else about creation:

- **Trigger in the UI**: automatic. The `CouponDayComponent` fires `issue()` once per modal
  instance as soon as a coupon day's modal renders. The server never has to prompt; it just has
  to be idempotent.
- **Never created by**: the admin (endpoints 19–23 are read-only), the wallet, the cashier, or
  any bulk/job endpoint. There is no "create coupon" admin verb — **by design**.
- **Code format**: `{prefix}-{day:02d}-{clientId}-{5 random}` e.g. `EN-06-K3F9-7QX2M`, where
  `prefix` is `config.negocio.prefijo` sanitized. **Server-generated only** — the browser never
  signs codes (PLAN-FASES L7). The 4-char `clientId` segment is per-issuance entropy, not an
  identity; identity lives in the coupon doc's `clientId` field (the Firebase `uid`).
- **`validFrom`**: `fechaInicio + (n - 1)` days, as `YYYY-MM-DD`.
- **`validUntil`**: `config.dias[n].vence ?? config.canje.vence`. If both are empty/absent, the
  field is **omitted** (no expiry).
- **`titulo` / `beneficio` / `condiciones`**: snapshots taken at issue time, copied from
  `DayContent`. `beneficio` is the **display label derived from `discount`**
  (`benefitLabel(discount)`) falling back to the free-text `beneficio` — so the label can never
  contradict the math. Later admin edits do **not** rewrite issued coupons.

### 3.2 Coupon status machine

```
                 (endpoint 6, first open of a coupon day)
                              │
                              ▼
                          ┌────────┐   redeem succeeds    ┌──────────┐
                          │ issued │ ───────────────────▶ │ redeemed │  (terminal)
                          └────────┘                      └──────────┘
                              │                                ▲
                              │ now > validUntil               │
                              ▼                                │
                        ┌──────────┐   redeem attempt → 410 ───┘ (never stored)
                        │ expired  │   GET may report it for display
                        └──────────┘
```

- `redeemed` is the only stored terminal transition; it happens exclusively via endpoint 9.
- `expired` is **derived at read time** (`now > validUntil`, compared in America/Lima): `GET`
  may return `status: "expired"` for display, and `redeem` must reject with 410 **regardless of
  the stored status**. Do not store `expired` — validity is a function of the clock, not of a
  write.

### 3.3 Endpoints

| # | Method | Path | Response | Errors | Notes |
| --- | --- | --- | --- | --- | --- |
| 7 | GET | `/coupons/:code` | `Coupon` | 404 not found · 400 malformed | Cashier lookup (`/v/:code`); may be called without a session — still requires a valid ID token or is public per deployment (the client sends whichever token it has) |
| 8 | GET | `/public/campaigns/:id/coupons` | `Coupon[]` | 401/403 | Wallet: coupons issued to the calling client (`uid`), sorted by `day` |
| 9 | POST | `/coupons/:code/redeem` | `Coupon` (with `redeemedAt`) | 409 `{ redeemedAt }` already redeemed · 410 `{ validUntil }` expired · 404 · 400 | **Transactional**: only one cashier wins (Firestore transaction on the coupon doc) |

`Coupon`: `{ code, campaignId, day, status: issued|redeemed|expired, validFrom, validUntil?,
titulo, beneficio, condiciones?, redeemedAt? }`.

Redemption rules (endpoint 9), evaluated **in order** inside one transaction:

1. Code not found (or malformed) → **404** / **400**.
2. `status === 'redeemed'` → **409** with `{ "redeemedAt": "<iso>" }` (the client shows who/when
   already happened — `coupon-view.ts` reads exactly this field).
3. `validUntil` present and `now(America/Lima) > validUntil` → **410** with
   `{ "validUntil": "YYYY-MM-DD" }`.
4. Otherwise → set `status: "redeemed"`, `redeemedAt: <iso now>`, `redeemedBy: <uid or cashier
   identifier>` and return the coupon.

```jsonc
// GET /coupons/EN-08-K3F9-7QX2M  →  200  (bare Coupon)
{ "code": "EN-08-K3F9-7QX2M", "campaignId": "c_aviento", "day": 8,
  "status": "issued", "validFrom": "2026-12-08", "validUntil": "2026-12-31",
  "titulo": "Café gratis", "beneficio": "Un café de cortesía" }

// POST /coupons/EN-08-K3F9-7QX2M/redeem  →  200
{ ...same, "status": "redeemed", "redeemedAt": "2026-12-10T15:30:00Z" }

// 409 already redeemed
{ "redeemedAt": "2026-12-09T10:00:00Z" }

// 410 expired
{ "validUntil": "2026-12-09" }
```

### Acceptance criteria

- [ ] **AC-3.1** Given a coupon day opened twice by the same `uid`, both responses carry the
      **identical** `code` (idempotent issuance; no second document).
- [ ] **AC-3.2** Given a day whose `tipo` is not `cupon`, opening it creates **no** coupon
      document and returns no `coupon` in the body.
- [ ] **AC-3.3** Given two different `uid`s opening the same coupon day, each gets their **own**
      coupon (two docs, two codes) — coupons are per-client, not global per day.
- [ ] **AC-3.4** `GET /public/campaigns/:id/coupons` returns only the calling client's coupons,
      sorted by `day`; it never leaks another client's codes.
- [ ] **AC-3.5** Given an `issued` coupon, `POST /coupons/:code/redeem` returns 200 with
      `status: "redeemed"` and `redeemedAt`.
- [ ] **AC-3.6** Two concurrent redeems of the same code → **exactly one** 200; the other gets
      409 with the winner's `redeemedAt` (transaction, single-winner).
- [ ] **AC-3.7** Given `now > validUntil`, redeem returns 410 with `validUntil`; a second redeem
      of an already-redeemed **but expired** coupon returns 409 (redeemed check precedes
      expiry — order matters, see rules above).
- [ ] **AC-3.8** An unknown code returns 404; a syntactically malformed code returns 400; a
      valid code from another campaign still resolves (codes are global, keyed by `code`).
- [ ] **AC-3.9** Issued coupons snapshot `titulo`/`beneficio`/`condiciones` at issue time:
      editing the day afterwards does not change existing coupon docs.
- [ ] **AC-3.10** No response of any endpoint contains `pin`, `secreto`, or a signature the
      client could forge (PLAN-FASES L8).

## 4. Admin — dashboard & campaign (`admin` module)

Declared in `src/app/schemas/{dashboard,campaign}.schema.ts`. `/admin/**` requires role `admin`
or `superadmin`; `current` = the campaign of the caller's tenant.

> **Bootstrap contract (no session).** `ConfigService`'s app-initializer fires
> `GET /admin/dashboard` and `GET /admin/campaigns/current` for **every visitor on every route**,
> before any login. When such a request carries **no `Authorization` header**, it must fail as a
> **plain HTTP 401 with no `{ error }` envelope**. The engine's `apiErrorInterceptor` only calls
> `applyAuthCode()` for envelope bodies, so an envelope 401 would send every anonymous visitor to
> `/login`. When a token *is* presented and rejected, the envelope **is** required
> (`code: AUTH_EXPIRED`) so a genuinely dead session does navigate. Same rule for
> `POST /admin/upload-signature`.

| # | Method | Path | Response | Notes |
| --- | --- | --- | --- | --- |
| 10 | GET | `/admin/dashboard` | `{ totalOpens, totalRedemptions, redeemedToday, redemptionRate }` | `redemptionRate` = redeemed/issued in % |
| 11 | GET | `/admin/campaigns/current` | `Campaign` (admin view) | Singleton; key field `id`, title field `slug` |
| 12 | PUT | `/admin/campaigns/current` | updated `Campaign` | Full `config` body — validate: no `fechaSimulada`/`modo`, no `canje.pin`/`secreto` (secrets stay server-side) |

```jsonc
// GET /admin/dashboard  →  200
{ "totalOpens": 42, "totalRedemptions": 18, "redeemedToday": 3, "redemptionRate": 42.9 }
```

### Acceptance criteria

- [ ] **AC-4.1** `redemptionRate` = `totalRedemptions / totalOpens * 100` rounded to 1 decimal;
      `0/0` returns `0`, never `null`/`NaN`.
- [ ] **AC-4.2** An `admin` of tenant A gets only tenant A's numbers; `superadmin` sees all
      tenants (or the selected one).
- [ ] **AC-4.3** `PUT /admin/campaigns/current` rejects bodies containing `canje.pin`,
      `canje.secreto`, or `fechaSimulada` (400) and never persists them.
- [ ] **AC-4.4** `GET /admin/campaigns/current` returns 404 (not a fallback to another tenant's
      campaign) when the caller's tenant has no campaign.

## 5. Admin — calendar days (`admin` module)

`days.schema.ts`; collection keyed by `day` (1–31). `DayContent`:
`{ day, tipo, titulo?, icono?, texto?, beneficio?, discount?, condiciones?, vence?, url?, boton? }`.

| # | Method | Path | Response | Notes |
| --- | --- | --- | --- | --- |
| 13 | GET | `/admin/campaigns/current/days` | `DayContent[]` | List view |
| 14 | GET | `/admin/campaigns/current/days/:key` | `DayContent` | Detail by day number |
| 15 | POST | `/admin/campaigns/current/days` | created `DayContent` | `day` required 1–31, not editable on update |
| 16 | PUT | `/admin/campaigns/current/days/:key` | updated `DayContent` | |
| 17 | DELETE | `/admin/campaigns/current/days/:key` | 204 | |
| 18 | POST | `/admin/campaigns/current/apply-deadline` | `{ updated? }` | Custom action: applies the campaign's default `canje.vence` to coupon days |

### Acceptance criteria

- [ ] **AC-5.1** `POST` with `day` outside 1–31, or a duplicate `day`, returns 400.
- [ ] **AC-5.2** `PUT` cannot change `day` (ignored or 400 — pick one and document it in the
      API's own README).
- [ ] **AC-5.3** `apply-deadline` returns `{ updated: N }` where N = number of `tipo: 'cupon'`
      days whose `vence` changed; the toast in the admin UI reads this number.
- [ ] **AC-5.4** Changing a day's `tipo` from `cupon` to another type does **not** delete or
      modify coupons already issued for that day (they keep their snapshots).

## 6. Admin — coupons & redemptions (read-only)

`coupons.schema.ts` and `redemptions.schema.ts`. **No create/update/delete**: coupons are issued
only by endpoint 6 and redeemed only by endpoint 9.

| # | Method | Path | Response | Notes |
| --- | --- | --- | --- | --- |
| 19 | GET | `/admin/campaigns/current/coupons` | `Coupon[]` | Admin DTO exposes `clientId`, `issuedAt`, `expiresAt`, `usedAt` (map from `validFrom`/`validUntil`/`redeemedAt`) |
| 20 | GET | `/admin/campaigns/current/coupons/:key` | `Coupon` | Key = `code` |
| 21 | GET | `/admin/campaigns/current/redemptions` | `Redemption[]` = `{ id, couponId, redeemedBy, at }` | Derived from redeemed coupons (no dual-write) |
| 22 | GET | `/admin/campaigns/current/redemptions/:key` | `Redemption` | |
| 23 | GET | `/admin/campaigns/current/redemptions.csv` | JSON-encoded CSV string | Export; header row + one row per redemption. **Wire format**: the body is a JSON string (`"id,couponId,…"`), not a raw `text/csv` body — the engine requests `responseType: 'json'`, so a raw CSV body fails `JSON.parse`. The engine wraps it in a `text/csv` Blob for download (`admin-actions.ts`) |

### Acceptance criteria

- [ ] **AC-6.1** Endpoints 19–23 reject POST/PUT/DELETE (405 or 404) — coupons are never
      writable from the admin.
- [ ] **AC-6.2** Admin coupon list never returns another tenant's coupons.
- [ ] **AC-6.3** `redemptions.csv` has a header row and one row per redeemed coupon; `at` is ISO
      8601; the **downloaded file** is `text/csv`. On the wire the response body is a
      JSON-encoded string (the engine sets `responseType: 'json'`, so a raw `text/csv` body
      fails `JSON.parse`); `admin-actions.ts` wraps that string in a `text/csv` Blob.
- [ ] **AC-6.4** A coupon redeemed between two list refreshes shows up in `redemptions` on the
      next read (derived query, no cache lag).

## 7. Admin — tenants & super-admins (`super` module)

`tenants.schema.ts`, `super-admins.schema.ts`. Role `superadmin` only.

| # | Method | Path | Body / Response |
| --- | --- | --- | --- |
| 24 | GET | `/super/tenants` | `Tenant[]` = `{ id, name, status, createdAt }` |
| 25 | GET | `/super/tenants/:key` | `Tenant` |
| 26 | POST | `/super/tenants` | created `Tenant` |
| 27 | PUT | `/super/tenants/:key` | updated `Tenant` |
| 28 | DELETE | `/super/tenants/:key` | 204 |
| 29 | GET | `/super/admins` | `AdminUser[]` = `{ uid, email, role, tenantId, active }` |
| 30 | GET | `/super/admins/:key` | `AdminUser` |
| 31 | POST | `/super/admins` | created `AdminUser` (also creates the Firebase Auth user + custom claims) |
| 32 | PUT | `/super/admins/:key` | updated `AdminUser` |
| 33 | DELETE | `/super/admins/:key` | 204 (deactivates; keeps audit data) |

### Acceptance criteria

- [ ] **AC-7.1** Any request to `/super/**` without role `superadmin` returns 403 — even with a
      valid `admin` session.
- [ ] **AC-7.2** `POST /super/admins` creates **both** the Firestore `users/{uid}` doc **and**
      the Firebase Auth user with custom claims `{ role, tenantId }`; if either step fails, the
      whole request fails and no partial user is left behind (compensating rollback).
- [ ] **AC-7.3** `DELETE /super/admins/:key` sets `active: false` **and** revokes the target's
      refresh tokens; the `users/{uid}` doc still exists afterwards.
- [ ] **AC-7.4** An admin cannot be created without a `tenantId` that exists in `tenants`
      (400/422), and cannot later be moved to another tenant via `PUT` by a non-superadmin.
- [ ] **AC-7.5** `DELETE /super/tenants/:key` refuses (409) while the tenant still has active
      admins or a campaign — document the chosen behavior if you allow cascade instead.

## 8. Upload (`upload` module)

| # | Method | Path | Request | Response |
| --- | --- | --- | --- | --- |
| 34 | POST | `/admin/upload-signature` | `{ resource, field? }` | `{ api_key, timestamp, signature, folder, allowed_formats, upload_url }` |

The engine POSTs the file to `upload_url` (Cloudinary-style signed upload) and reads
`secure_url` from that response. Sign with your storage secret server-side; never accept unsigned
uploads.

### Acceptance criteria

- [ ] **AC-8.1** The signature is short-lived (≤ 15 min) and bound to `resource` + `folder`; a
      signature for `resource A` is rejected when used for `resource B`.
- [ ] **AC-8.2** `allowed_formats` matches what the admin schema permits (images only where the
      field expects an image URL).

## Firestore data model

Client apps never touch Firestore directly — only the NestJS Admin SDK does.

| Collection | Doc ID | Fields |
| --- | --- | --- |
| `campaigns` | `slug` (e.g. `aviento`) | `id`, `slug`, `status`, `tenantId`, `config` (whole `CampaignConfig` map, incl. `dias`), `createdAt` |
| `campaigns/{slug}/days` | day number (`"8"`) | `DayContent` fields — used by endpoints 13–17 |
| `coupons` | `code` (e.g. `EN-08-K3F9-7QX2M`) | `campaignId`, `day`, `status`, `clientId`, `validFrom`, `validUntil`, `titulo`, `beneficio`, `condiciones`, `issuedAt`, `redeemedAt`, `redeemedBy` |
| `tenants` | auto-id | `name`, `status`, `createdAt` |
| `users` | `uid` | `email`, `name`, `role`, `tenantId`, `active` — directory behind `/super/admins` |
| `sessions` *(if opaque tokens)* | token string | `uid`, `role`, `tenantId`, `expiresAt` |

`redemptions` is **not** a collection: endpoint 21 queries `coupons` where
`status == 'redeemed'` (for the tenant) and maps to `{ id: code, couponId: code, redeemedBy, at: redeemedAt }`.

Recommended indexes: `coupons(campaignId, day, clientId)` for issuance idempotency,
`coupons(campaignId, status)` for dashboard/redemptions, `coupons(clientId, campaignId)` for the
wallet.

### Transactions & invariants

- **Open day (6)**: one transaction — read `coupons` for `(campaignId, day, clientId)`; if it
  exists return it; else, **only when `config.dias[day].tipo === 'cupon'`**, generate the code
  and write the coupon; always bump `openedDays` for that client. One transaction covers both
  writes (coupon + openedDays) so they can never diverge.
- **Redeem (9)**: one transaction — reject when `status != 'issued'` (409 with `redeemedAt`),
  reject when `now > validUntil` (410 with `validUntil`), else set `status: 'redeemed'`,
  `redeemedAt`, `redeemedBy`. Two concurrent redeems must serialize on the same doc: one wins,
  the other observes `status == 'redeemed'` and gets 409.
- **Codes are server-generated**: no `pin`/`secreto` in any response (PLAN-FASES L8).
- **`openedDays` is per-client**: never a campaign-global counter on the public response.
- **Snapshots over references**: issued coupons copy `titulo`/`beneficio`/`condiciones`; later
  day edits don't propagate.

### Security rules (Firestore)

```
rules_version = '2';
service cloud.firestore {
  match /databases/{db}/documents {
    // No client access: the API is the only writer/reader (Admin SDK bypasses rules).
    match /{document=**} { allow read, write: if false; }
  }
}
```

Firebase Auth handles identities (anonymous for visitors, Google/password for the login modal,
custom claims `role`/`tenantId` for admins). App Check (`X-Firebase-AppCheck`) is verified
server-side on public endpoints when `appCheckSiteKey` is configured.

## End-to-end acceptance criteria

Scenarios that span modules — run these against a real API before calling the contract done:

- [ ] **E2E-1 (anonymous visitor)**: fresh browser → landing → login modal → calendar opens a
      coupon day → coupon appears with a code → wallet lists exactly that coupon. All with no
      prior user creation (Firebase anonymous).
- [ ] **E2E-2 (two clients)**: two browsers (two anonymous uids) open the same coupon day →
      two distinct codes → each wallet shows only its own.
- [ ] **E2E-3 (cashier)**: `/v/:code` lookup shows the coupon → redeem → 200 → reload shows
      `redeemed` → second redeem from another device → 409 with the first `redeemedAt`.
- [ ] **E2E-4 (expiry)**: a coupon past `validUntil` → cashier redeem → 410 with `validUntil`,
      the UI shows the expired state and hides the redeem button for non-`issued` status.
- [ ] **E2E-5 (admin role)**: `admin` login → `/admin/dashboard` shows only own-tenant numbers;
      navigating to `/super/tenants` redirects back to the public root (rolesGuard).
- [ ] **E2E-6 (superadmin onboarding)**: create tenant → create admin (Firebase Auth user
      appears with claims) → that admin logs in at `/login` and lands on `/admin/dashboard` with
      the right tenant.
- [ ] **E2E-7 (session expiry)**: expired session token → next admin request returns
      `AUTH_EXPIRED` → engine redirects to `/login` preserving the return URL.
- [ ] **E2E-8 (paused campaign)**: `status: paused` → public calendar URL redirects to the
      landing; admin still reads/writes the campaign.

## Checklist

- [ ] `setGlobalPrefix('api/v1')`; all 34 endpoints respond with the shapes above
- [ ] **Two auth guards**: public endpoints verify Firebase ID token (`verifyIdToken`); admin endpoints verify session token (your JWT / Firestore lookup)
- [ ] `ng test` + `ng build` green with `environment.useMocks: false` and real Firebase credentials
- [ ] Error statuses for coupons: 400/401/403/404/409/410 exactly as mapped in `RestCouponApi.fail`
- [ ] Admin error envelope `{ error: { status, message, code } }` with `AUTH_EXPIRED` etc.
- [ ] Session token sliding refresh: include `meta.renewedToken` when within 15 min of expiry
- [ ] Firestore rules deny all client access; only Admin SDK talks to the database
- [ ] Open-day and redeem are transactions (idempotent / single-winner)
- [ ] App Check verified on public endpoints when `appCheckSiteKey` is configured
- [ ] Coupons created **only** by endpoint 6, only for `tipo: 'cupon'` days, only per `(campaign, day, client)`
- [ ] No self-registration endpoint; `POST /super/admins` is the only user-creation path
- [ ] All AC-* and E2E-* items above verified against a running instance

## Next step

Scaffold the NestJS app (`nest new` with `setGlobalPrefix('api/v1')`), wire Firebase Admin from a
service account, and implement §1–3 first — the public site works end-to-end with only those 9
endpoints. Then walk §3 AC-3.1–3.10 with a second browser before opening the admin modules.
