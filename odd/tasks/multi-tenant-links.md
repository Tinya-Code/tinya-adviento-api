# multi-tenant-links — desacoplar el front de un negocio + links/QR por negocio

Objetivo: eliminar `environment.campaignSlug` (el proyecto no debe estar atado a un negocio),
resolver el tenant una sola vez desde la ruta, directorio de negocios en `/`, widget de
link/QR en el dashboard y sesiones por tenant. Sin subdominios, sin billing.
Ramas: `adviento-api@feat/user-registration-phone-login`, `tinya-adviento@feat/migracion-angular`.
Estrategia de entrega: `feature-branch-chain` (elegido 2026-12-17; forecast > 400 líneas,
commits slice a slice en las ramas feature + PR final).
Runner: api `set -o pipefail; pnpm test` + `pnpm build`; tinya `npm test -- --watch=false`
(fallos base conocidos: 3 en `src/app/pages/landing/landing.spec.ts`).

## Specs

### S1 — El proyecto no está atado a un negocio
Cita (verbatim): "que el proyecto no este atado a un negocio que segun dices es como esta ahora y no deberia de ser asi"
Aceptación: `campaignSlug` desaparece de `src/environments/environment.ts` y `environment.prod.ts`
y de los 12 puntos que hoy hacen fallback a él (`app.routes.ts:16`, `campaign.store.ts:76`,
`tenant.guard.ts:22,32,37`, `roles.guard.ts:29`, `session-auth.guard.ts:15`,
`public-auth.guard.ts:33`, `auth-orchestrator.service.ts:75`, `landing-page.ts:53`,
`login-modal.ts:27`, `client-login-modal.ts:24`); `/` renderiza la landing sin redirigir a
ningún negocio; `**` redirige a `/`; sin slug no hay tenant y ningún guard asume uno.

### S2 — La ruta paramétrica es la única fuente de tenant (sin subdominios)
Cita (verbatim): "plantealo bien sin considerar sub dominios" · "lo correcto seria tener rutas personalizadas no? o como seria ? para cada negocio? asi poder usar qr y liks ?"
Aceptación: `/c/:slug` sigue siendo la única resolución de tenant en rutas públicas;
`ensureLoaded(slug)` pierde el default (sin slug = sin carga); el resolvedor de la ruta padre
valida el slug contra la API antes de que corra la lógica de negocio; los guards leen el slug
de la ruta, nunca de `environment`.

### S3 — Directorio de negocios en `/` (opción A aprobada)
Cita (verbatim): "osea la landig si tiene los form o nose como lo planteas por que la landing tendria para poder entrar no?" → aprobación verbatim: "si vamos con eso"
Aceptación: nuevo endpoint público `GET /public/campaigns` que devuelve `slug`, nombre y logo
sólo de campañas `status: 'live'` (los datos ya son públicos vía `GET public/campaigns/:slug`);
la landing en `/` muestra esa lista y el clic navega a `/c/:slug`; en `/c/:slug` el flujo
actual (hero, modales, `[slug]="slug()"`) no cambia; el login admin por email/contraseña
sigue funcionando sin slug (el backend resuelve el tenant por credenciales).

### S4 — Widget de link y QR en el dashboard
Cita (verbatim): "en schema del front seria agregar el widllet"
Aceptación: en `src/app/schemas/campaign.schema.ts`, sección `business`, aparece el link
`${location.origin}/c/${slug}` del negocio y su QR (mismo patrón de QR que
`coupon-ticket.ts:77`, librería `qrcode`), con acción de copiar; el slug proviene de la
campaña cargada por el admin, no de `environment`.

### S5 — Teléfonos repetidos: sesiones por tenant
Cita (verbatim): "ademas de eso seria manejar el tema de telefonos repetidos"
Aceptación: `sessionStorage` deja de tener un único `session_token` y pasa a un mapa
`{ [tenantId]: token }`; navegar de un negocio a otro reutiliza el token de ese negocio en
vez de borrarlo (hoy S8 lo borra y obliga re-login); el aislamiento se mantiene: cada token
sigue siendo el de su tenant y el gate S8 del API sigue cortando cross-tenant; cada API
client (`rest-campaign-api`, `rest-coupon-api`) y el guard eligen el token por el tenant de
la URL. TTL policy en Firestore sobre `expiresAt` para sesiones huérfanas.

### S6 — La landing es presentación del sitio, no del negocio
Cita (verbatim): "el tema de la landing si es en local osea es la presentacion del sitio  no del neocio como tal"
Aceptación: la landing conserva `LANDING_CONFIG` local y **no** inyecta `CampaignStore`
(el test existente "renders from its own local config, without injecting the campaign store"
se mantiene verde); el directorio de S3 es el único contenido de negocio que se agrega en `/`.

### S7 — Multitenant SaaS sin billing
Cita (verbatim): "el multitenant coom un sass nose osea no vamos a cobrar sus cripcion ni nada de eso"
Aceptación: no se agrega gating por plan, feature flags por tenant ni estado de suscripción;
tenant = negocio; el aislamiento sigue viviendo en el backend (`loginByPhone` con scope
obligatorio S7, gate S11a, `PublicCampaignResponse.tenantId` + guard S8) y se agregan tests
cross-tenant que prueben el rechazo, no sólo la UI.

### S8 — La sesión del admin lleva el slug de su negocio (supuesto, marcado como supuesto)
Supuesto (derivado de la exploración, no pedido explícito): `SessionUser`
(`src/common/types/auth.types.ts:3-11`) hoy sólo tiene `tenantId` y `tenantName`, por lo que
los 6 redirects de admin no pueden ir al negocio propio sin `environment.campaignSlug`.
Aceptación: `enrichSessionUser` (`auth.service.ts:104`) agrega `campaignSlug` resolviéndolo
para el tenant de la sesión, y los redirects de `tenant.guard`, `roles.guard` y
`session-auth.guard` usan ese slug (o `/` si no hay). Si el supuesto se rechaza, S1 se
resuelve sólo con redirect a `/`.

## Tasks

| ID | Specs | Ruta | Estado | Commit |
|----|-------|------|--------|--------|
| T1 | S1, S2 | inline — sin unidades paralelas (secuenciales) ni backstop de contexto → inline | hecho — `a3d92ee` (tinya), review nativo **approved** (autoridad quemada) | `a3d92ee` |
| T2 | S8 | inline (adviento-api + 3 guards) | hecho — `744aa02` (api) + `eb6783a` (tinya) | `744aa02` / `eb6783a` |
| T3 | S3 | inline (endpoint + lista en landing) | hecho — `e56f0af` (api) + `0574e3d` (tinya) | `e56f0af` / `0574e3d` |
| T4 | S4 | inline (widget en schema) | hecho — `8b748cc` (api) + `6c69ea9` (tinya) | `8b748cc` / `6c69ea9` |
| T5 | S5 | inline (auth: guard + 2 API clients + modal) | hecho — `bcfb2c1` (tinya) | `bcfb2c1` |
| T6 | S5 | inline (TTL Firestore en API) | hecho — `8e1ef29` (api) | `8e1ef29` |
| T7 | S1-S7 | inline — baterías completas + commits + push | hecho — api 40/40 (257/257) + build OK; tinya 47/48 (367/370, 3 fallos baseline `landing.spec.ts`) + build OK | — |

## Log

L1 (2026-12-17, verbatim): "SI aplica las 2 correcciones y con respecto al link o Qr del negocio en el dashboar del negocio osea en schema del front seria agregar el widllet ademas si ademas explicame mas del link y QR que maneja y a donde lleva? segun se ese link por negocio no esta implmentado y si lleva al espaci del negocio creo que un guard redirecciona"
L2 (2026-12-17, verbatim): "si pero existe un link personalizado por negocio ? o solo seria un ruta generica? y si alguien entra el guard lo vota al home?"
L3 (2026-12-17, verbatim): "entonces nose como plantearlo segun el multitenant lo correcto seria tener rutas personalizadas no? o como seria ? para cada negocio? asi poder usar qr y liks ? ademas de eso seria manejar el tema de telefonos repetidos. el tema de la landing si es en local osea es la presentacion del sitio  no del neocio como tal . dame el planteamiento y si es factible o que hay que modificar"
L4 (2026-12-17, verbatim): "plantealo bien sin considerar sub dominios  y que el proyecto no este atado a un negocio que segun dices es como esta ahora y no deberia de ser asi . tambien investigar en buenas practicas para este proyecto osea con respecto al forntend y al multitenant coom un sass nose osea no vamos a cobrar sus cripcion ni nada de eso"
L5 (2026-12-17, verbatim): "osea la landig si tiene los form o nose como lo planteas por que la landing tendria para poder entrar no?"
L6 (2026-12-17, verbatim): "si vamos con eso"

Análisis (2026-12-17): mapeo verificado — 12 puntos con fallback a `environment.campaignSlug`
(ver S1); el login del cliente YA manda el slug de la ruta
(`landing-page.html:46-47` → `[slug]="slug()"` → `client-login-modal.ts:57`); el login admin
no necesita slug; el único hueco de S2 es `campaign-live.guard.ts:24` (`ensureLoaded()` sin
slug); `SessionUser` no tiene `campaignSlug` (S8). Investigación de buenas prácticas: path
prefix como patrón recomendado sin subdominios, resolver el tenant antes de la lógica de
negocio, aislamiento en el backend no en la UI, evitar singletons que escondan el contexto de
tenant, patrón session-header descartado. Fuentes: tanstackship.com, builtux.com,
vasuyashii.com, samioda.com, zentricsolutions.com.

Progreso T1 (2026-12-17): implementación completa de T1 (S1+S2) en tinya-adviento.
RED observado: `TS2339 Property 'campaignSlug' does not exist` en 28 sitios tras regenerar
los environments sin `CAMPAIGN_SLUG` (backup de `.env` en `/tmp/env.backup`). Punto 13
descubierto fuera del mapeo inicial: `coupon-view.ts:47` llamaba `ensureLoaded()` sin slug
(cargaba el negocio del env en `/v/:code`) — removido; el test de regresión
R3-cashier-routes-never-load-campaign se reescribió a la nueva regla ("no asume un negocio
sin :slug") porque el nombre del negocio se muestra sólo cuando el store ya tiene la campaña
(mismo tab); follow-up anotado: `campaignSlug` en `PublicCoupon` (campo aditivo del API)
lo restauraría en recargas frescas. `campaign-live.guard.spec.ts`: el stub sólo exponía
`snapshot.paramMap` (el guard ahora lee `route.paramMap`) — stub corregido + test nuevo que
pinea S2 (`ensureLoaded` recibe `'aviento'`, la ruta, nunca un default). Interpretación de
S2 "resolvedor": `campaignLiveGuard` + `CampaignStore` validan el slug contra la API antes
de la lógica de negocio del subárbol guardado; no se agrega un resolver Angular separado
porque S6 prohíbe que la landing inyecte el store. Evidencia: `npm test -- --watch=false`
352/355 (sólo los 3 fallos base conocidos de `landing.spec.ts`: logo del header, nombre en
config local, step-cards 2≠3) y `npm run build` OK. Diff T1: 237 inserciones + 105
borrados en 23 archivos (forecast del feature >400 → estrategia de entrega a decidir antes
del primer commit).

Entrega T1 (2026-12-17): estrategia elegida por el usuario → `feature-branch-chain`
(commits slice a slice en las ramas feature + PR final). Commit `a3d92ee` en
`tinya-adviento@feat/migracion-angular` (22 archivos, 341 líneas; los archivos ajenos
`.atl/*`, `docs/rest-contract.md`, `odd/tasks/rest-corrections.md` quedaron fuera).
Review nativo RDD (línea `review-03cbcb5f2f957b19`, lentes risk+resilience+reliability):
**approved**, autoridad quemada (`gentle-ai.review-acknowledged/v1`), 0 bloqueadores,
5 advisories no bloqueantes anotados: `R3-coupon-view-positive-path-untested` (mismo-tab
del cupón sin aserción), `R3-live-guard-parent-fallback-untested` (fallback
`route.parent` sin ejecutar en tests), `R3-navigate-no-slug-untested` (branch sin slug
de `navigateAfterLogin` sin test), `R3-public-auth-no-slug-untested` (branch sin slug
de `publicAuthGuard` sin test), `R4-coupon-view-no-load` (recarga fresca de `/v/:code`
pierde el nombre del negocio — degradación documentada con follow-up).

- **Entrega T2–T7 (multi-tenant-links completado):** Se completaron `T2` (`744aa02` api / `eb6783a` tinya), `T3` (`e56f0af` api / `0574e3d` tinya), `T4` (`8b748cc` api / `6c69ea9` tinya), `T5` (`bcfb2c1` tinya) y `T6` (`8e1ef29` api con `expiresAt` en `Date`/Firestore `Timestamp` + `firestore.indexes.json` + doc en `README.md`). En `T7`, las baterías completas pasaron con: `adviento-api` `40/40` archivos (`257/257` tests) + `nest build` OK; `tinya-adviento` `47/48` archivos (`367/370` tests, únicamente los 3 fallos baseline preexistentes en `src/app/pages/landing/landing.spec.ts`) + `ng build` OK.
