# Adviento API — Guía de Integración Frontend

Base URL local: `http://localhost:3000/api/v1`

Todos los endpoints están bajo el prefijo global `/api/v1` y tienen CORS habilitado.

---

## 1. Autenticación, Tokens y Resiliencia

La API maneja **dos tipos de token** distintos según el consumidor:

| Consumidor | Header | Token |
| --- | --- | --- |
| **Sitio público** (calendario, wallet, canje) | `Authorization: Bearer <Firebase ID token>` | Obtenido con `user.getIdToken()` de Firebase Auth (anónimo, Google o email/password). Si `FIREBASE_APP_CHECK_ENABLED=true`, enviar también `X-Firebase-AppCheck: <token>`. |
| **Admin / Superadmin** (`@tinya-code/gas-admin-ui`) | `Authorization: Bearer <session token>` | Token opaco devuelto por `POST /auth/login` o `POST /auth/firebase`. |

### Renovación deslizante de sesión (`meta.renewedToken`)
- Las sesiones duran 1 hora (`SESSION_TTL_SECONDS=3600`).
- Si un request autenticado llega cuando faltan **≤ 15 minutos** para vencer, la API emite un nuevo token y lo incluye en el JSON de respuesta dentro de `meta.renewedToken` (en respuestas de objeto). El frontend debe reemplazar el token guardado por `meta.renewedToken`.

### Contrato de errores

- **Rutas públicas (`/public/**`, `/campaigns/**`, `/coupons/**`, `/health`)**: JSON plano `{ "statusCode": number, "message": string }` (excepto `409` y `410` de canje, que devuelven `{ "redeemedAt" }` y `{ "validUntil" }`).
- **Rutas admin/auth/super (`/auth/**`, `/admin/**`, `/super/**`)**:
  ```json
  {
    "error": {
      "status": 401,
      "message": "Session expired",
      "path": "/api/v1/auth/me",
      "code": "AUTH_EXPIRED"
    }
  }
  ```
  Códigos de `error.code`: `AUTH_EXPIRED`, `AUTH_REQUIRED`, `AUTH_INVALID`.
- **Bootstrap contract (`/admin/**` sin header `Authorization`)**: devuelve **401 plano** `{ "statusCode": 401, "message": "Unauthorized" }` (sin llave `error`), para que el app-initializer no redirija a `/login` a visitantes anónimos.
- **Resiliencia ante caída/falta de Firebase (`503 Service Unavailable`)**: si Firebase no está configurado o pierde conectividad, la API no se cae; responde `503` (con `{ statusCode: 503, message }` en rutas públicas y `{ error: { status: 503, message, path } }` en rutas admin/auth/super).

---

## 2. Health Check

### `GET /health`
- **Auth**: Ninguna.
- **Response `200 OK`**:
  ```json
  {
    "status": "ok",
    "firebase": {
      "configured": true
    }
  }
  ```
  Si Firebase no está configurado:
  ```json
  {
    "status": "ok",
    "firebase": {
      "configured": false,
      "error": "Firebase credentials not configured..."
    }
  }
  ```

---

## 3. Auth (`/auth`)

### 1. `POST /auth/login`
- **Auth**: Pública.
- **Request**:
  ```json
  {
    "email": "admin@aviento.com",
    "password": "secret"
  }
  ```
- **Response `201 Created`**:
  ```json
  {
    "token": "9f8c...opaque-hex-token...",
    "user": {
      "id": "u_abc123",
      "email": "admin@aviento.com",
      "name": "Ana Admin",
      "role": "admin",
      "tenantId": "t_aviento"
    }
  }
  ```
- **Errores**: `401` (`AUTH_INVALID`), `403` (usuario no provisionado o desactivado).

### 2. `POST /auth/firebase`
Intercambia un Firebase ID token (Google o email/password) por un session token de la API.
- **Auth**: Pública.
- **Request**:
  ```json
  {
    "idToken": "<Firebase ID token>"
  }
  ```
- **Response `201 Created`**: mismo formato que `POST /auth/login`.
- **Errores**: `401` (`AUTH_INVALID`), `403` (usuario no provisionado o `active === false`).

### 3. `POST /auth/logout`
- **Auth**: `Authorization: Bearer <session token>` (opcional).
- **Response `200 OK`**:
  ```json
  { "ok": true }
  ```

### 4. `GET /auth/me`
Restaura la sesión al recargar la página.
- **Auth**: `Authorization: Bearer <session token>`.
- **Response `200 OK`**:
  ```json
  {
    "user": {
      "id": "u_abc123",
      "email": "admin@aviento.com",
      "name": "Ana Admin",
      "role": "admin",
      "tenantId": "t_aviento"
    },
    "meta": {
      "renewedToken": "opcional-si-esta-por-vencer"
    }
  }
  ```
- **Errores**: `401` (`AUTH_REQUIRED`, `AUTH_INVALID`, `AUTH_EXPIRED`).

---

## 4. Campañas Públicas (`/public/campaigns`, `/campaigns`)

Requieren `Authorization: Bearer <Firebase ID token>`.

### 5. `GET /public/campaigns/:slug`
- **Response `200 OK`** (DTO directo, sin wrapper):
  ```json
  {
    "id": "c_aviento",
    "slug": "aviento",
    "status": "live",
    "config": {
      "negocio": { "prefijo": "EN" },
      "calendario": { "totalDias": 24, "fechaInicio": "2026-12-01" },
      "canje": { "vence": "2026-12-31" },
      "dias": {
        "1": { "day": 1, "tipo": "mensaje", "titulo": "Bienvenida", "texto": "..." }
      }
    },
    "openedDays": [1, 2]
  }
  ```
- **Errores**: `401`, `404` (`Campaign not found`).

### 6. `POST /campaigns/:id/days/:n/open`
Idempotente y transaccional. Si el día es `tipo: "cupon"`, emite el cupón (o devuelve el existente para ese `uid`).
- **Request**: sin body.
- **Response `201 Created`**:
  - Día con cupón:
    ```json
    {
      "openedDays": [1, 2, 6],
      "coupon": {
        "code": "EN-06-K3F9-7QX2M",
        "campaignId": "c_aviento",
        "day": 6,
        "status": "issued",
        "validFrom": "2026-12-06",
        "validUntil": "2026-12-31",
        "titulo": "20% off",
        "beneficio": "20% de descuento",
        "condiciones": "Válido en tienda"
      }
    }
    ```
  - Día sin cupón (`mensaje`, `link`, `reto`, etc.):
    ```json
    {
      "openedDays": [1, 2, 7]
    }
    ```
- **Errores**: `400` (`Invalid day`), `401`, `404` (`Campaign not found`).

---

## 5. Cupones Públicos (`/coupons`, `/public/campaigns/:id/coupons`)

Requieren `Authorization: Bearer <Firebase ID token>`. El estado `expired` se calcula en tiempo de lectura usando la zona horaria `America/Lima`.

### 7. `GET /coupons/:code`
- **Response `200 OK`**:
  ```json
  {
    "code": "EN-08-K3F9-7QX2M",
    "campaignId": "c_aviento",
    "day": 8,
    "status": "issued",
    "validFrom": "2026-12-08",
    "validUntil": "2026-12-31",
    "titulo": "Café gratis",
    "beneficio": "Un café de cortesía"
  }
  ```
- **Errores**: `400` (código malformado), `404` (no encontrado).

### 8. `GET /public/campaigns/:id/coupons`
Wallet del cliente autenticado (ordenado por `day` ascendente).
- **Response `200 OK`**: `Coupon[]`.

### 9. `POST /coupons/:code/redeem`
Canje transaccional (single-winner).
- **Request**: sin body.
- **Response `200 OK`**:
  ```json
  {
    "code": "EN-08-K3F9-7QX2M",
    "campaignId": "c_aviento",
    "day": 8,
    "status": "redeemed",
    "validFrom": "2026-12-08",
    "validUntil": "2026-12-31",
    "titulo": "Café gratis",
    "beneficio": "Un café de cortesía",
    "redeemedAt": "2026-12-10T15:30:00.000Z"
  }
  ```
- **Errores**:
  - `400`: código malformado
  - `404`: cupón no encontrado
  - `409 Conflict`: `{ "redeemedAt": "2026-12-09T10:00:00.000Z" }`
  - `410 Gone`: `{ "validUntil": "2026-12-09" }`

---

## 6. Admin (`/admin`)

Requieren `Authorization: Bearer <session token>` con rol `admin` o `superadmin`. Un `superadmin` puede pasar `?tenantId=<id>` para consultar un tenant específico.

### 10. `GET /admin/dashboard`
- **Response `200 OK`**:
  ```json
  {
    "totalOpens": 42,
    "totalRedemptions": 18,
    "redeemedToday": 3,
    "redemptionRate": 42.9
  }
  ```

### 11. `GET /admin/campaigns/current`
- **Response `200 OK`**: objeto `Campaign` del tenant (sin `canje.pin`, `canje.secreto`, `fechaSimulada`, `modo`).
- **Errores**: `404` si el tenant no tiene campaña.

### 12. `PUT /admin/campaigns/current`
- **Request**:
  ```json
  {
    "status": "live",
    "config": {
      "negocio": { "prefijo": "EN" },
      "calendario": { "totalDias": 24, "fechaInicio": "2026-12-01" },
      "canje": { "vence": "2026-12-31" },
      "dias": {}
    }
  }
  ```
  *(También acepta el objeto `config` directamente en la raíz del body).*
- **Response `200 OK`**: `Campaign` actualizado.
- **Errores**: `400` si incluye `fechaSimulada`, `modo`, `canje.pin` o `canje.secreto`.

### 13–17. Días del calendario (`/admin/campaigns/current/days`)
- **13. `GET /admin/campaigns/current/days`** → `DayContent[]` ordenado por `day`.
- **14. `GET /admin/campaigns/current/days/:key`** → `DayContent` (`404` si no existe).
- **15. `POST /admin/campaigns/current/days`** → `201 Created`:
  ```json
  {
    "day": 6,
    "tipo": "cupon",
    "titulo": "20% off",
    "beneficio": "20% de descuento",
    "discount": { "type": "percentage", "value": 20 },
    "condiciones": "Válido en tienda",
    "vence": "2026-12-31"
  }
  ```
  (`400` si `day` está fuera de `1..31` o ya existe).
- **16. `PUT /admin/campaigns/current/days/:key`** → `200 OK` con `DayContent` actualizado (`400` si intenta cambiar `day`).
- **17. `DELETE /admin/campaigns/current/days/:key`** → `204 No Content`.

### 18. `POST /admin/campaigns/current/apply-deadline`
Aplica `config.canje.vence` a todos los días `tipo: "cupon"` cuyo `vence` sea distinto.
- **Response `200 OK`**:
  ```json
  { "updated": 5 }
  ```

### 19–23. Cupones y Redenciones (solo lectura)
- **19. `GET /admin/campaigns/current/coupons`** → `AdminCoupon[]` (incluye `clientId`, `issuedAt`, `expiresAt?`, `usedAt?`).
- **20. `GET /admin/campaigns/current/coupons/:key`** → `AdminCoupon` (`404` si no pertenece al tenant).
- **21. `GET /admin/campaigns/current/redemptions`** → `Redemption[]`:
  ```json
  [
    {
      "id": "EN-08-K3F9-7QX2M",
      "couponId": "EN-08-K3F9-7QX2M",
      "redeemedBy": "u_cashier",
      "at": "2026-12-10T15:30:00.000Z"
    }
  ]
  ```
- **22. `GET /admin/campaigns/current/redemptions/:key`** → `Redemption`.
- **23. `GET /admin/campaigns/current/redemptions.csv`** → `200 OK` con `Content-Type: application/json` y body string JSON-encoded (`"id,couponId,redeemedBy,at\n..."`).

---

## 7. Superadmin (`/super`)

Requieren `Authorization: Bearer <session token>` con rol `superadmin` (`403` para `admin` o `usuario`).

### 24–28. Tenants (`/super/tenants`)
- **24. `GET /super/tenants`** → `Tenant[]` (`{ id, name, status, createdAt }`).
- **25. `GET /super/tenants/:key`** → `Tenant`.
- **26. `POST /super/tenants`** → Request: `{ "name": "Cafetería Sol", "status": "active" }` → `201 Created` `Tenant`.
- **27. `PUT /super/tenants/:key`** → Request: `{ "name"?, "status"? }` → `200 OK` `Tenant`.
- **28. `DELETE /super/tenants/:key`** → `204 No Content` (`409 Conflict` si el tenant tiene admins activos o una campaña).

### 29–33. Admins (`/super/admins`)
- **29. `GET /super/admins`** → `AdminUser[]` (`{ uid, email, name?, role, tenantId, active }`).
- **30. `GET /super/admins/:key`** → `AdminUser`.
- **31. `POST /super/admins`** → Request:
  ```json
  {
    "email": "nuevo@tienda.com",
    "name": "Nuevo Admin",
    "password": "opcional-si-no-se-genera",
    "role": "admin",
    "tenantId": "t_123"
  }
  ```
  → `201 Created` `AdminUser` (`400` si `tenantId` no existe; crea usuario en Firebase Auth + custom claims + doc `users/{uid}` con rollback automático si falla). Si se omite `password`, la API genera una contraseña aleatoria y la devuelve **una sola vez** en la respuesta como `temporaryPassword` (no se almacena en texto plano ni se expone en listados).
- **32. `PUT /super/admins/:key`** → Request: `{ "email"?, "name"?, "password"?, "role"?, "tenantId"?, "active"? }` → `200 OK` `AdminUser`. `password` (opcional) rota la contraseña en Firebase Auth + `passwordHash`; si se omite, la actual queda intacta. Nunca se refleja en la respuesta.
- **33. `DELETE /super/admins/:key`** → `204 No Content` (desactiva con `active: false` y revoca refresh tokens en Firebase Auth; conserva el documento).

---

## 8. Seed inicial y datos por defecto

### Seed inicial en Firebase (`pnpm seed` o `SEED_ON_BOOT=true`)
La API incluye un seed idempotente que crea en Firebase Auth y Firestore:
1. **Tenant por defecto** (`tenants/t_aviento`, configurable con `SEED_TENANT_ID` y `SEED_TENANT_NAME`), creado a través de `SuperTenantsService.createTenant` — el mismo servicio que usa `POST /super/tenants` — de modo que el seed y la API dejen Firestore en el mismo estado.
2. **Campaña por defecto en estado `draft`** (`campaigns/aviento`, configurable con `SEED_CAMPAIGN_SLUG`) con la plantilla de 12 días dentro de `config.dias`. Como al crear un tenant por API, el seed **no** escribe la subcolección `days` (los endpoints de días leen `config.dias` cuando esa subcolección está vacía).
3. **Primer `superadmin`** en Firebase Auth (con custom claims `{ role: "superadmin", tenantId }`) y en Firestore `users/{uid}` (con `passwordHash` para que funcione tanto `POST /auth/login` como `POST /auth/firebase`).
   - **Requiere `SEED_SUPERADMIN_PASSWORD`** en `.env`: el seed se niega a crear el superadmin con una contraseña por defecto (email configurable con `SEED_SUPERADMIN_EMAIL`).
4. **Primer `admin`** en Firebase Auth (con custom claims `{ role: "admin", tenantId }`) y en Firestore `users/{uid}`, para poder probar el login de admin de punta a punta.
   - **Requiere `SEED_ADMIN_PASSWORD`** en `.env`: misma negativa a una contraseña por defecto. Email configurable con `SEED_ADMIN_EMAIL` (por defecto `alejandroleonpedro7@gmail.com`) y nombre con `SEED_ADMIN_NAME`.
   - Ambos usuarios pasan por el mismo servicio de provisioning (`AdminProvisioningService`), que reutiliza un usuario que ya exista, refresca los custom claims y solo escribe el documento `users/{uid}` si falta.

### Datos por defecto al crear Tenants y Admins
- **`POST /super/tenants`**: crea el tenant y además crea automáticamente una **campaña por defecto en estado `draft`** para ese `tenantId`, de modo que `GET /admin/campaigns/current` nunca devuelva `404` al entrar por primera vez.
- **`POST /super/admins`**: crea el usuario en Firebase Auth + custom claims + `users/{uid}` (con `name` por defecto derivado del email si se omite, `role: "admin"` por defecto, y `passwordHash` guardado). Si se omite `password`, genera una contraseña aleatoria y la incluye una sola vez en la respuesta como `temporaryPassword`. Si el tenant aún no tiene campaña, también crea la campaña `draft` por defecto.
