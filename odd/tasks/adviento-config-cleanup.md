# adviento-config-cleanup — Quitar UI del API y hacer coherente el seed

Objetivo: la API deja de escribir/servir config que es UI del frontend (`nieve`, `intro` extra, `diseno` extra), el frontend la tolera con defaults locales, el seed valida como la capa HTTP, y el contenido por defecto pasa a temática de salón de belleza con descuentos sensatos.
Repos: `adviento-api` (rama `feat/user-registration-phone-login`) + `tinya-adviento` (rama `feat/migracion-angular`).
Tests: `adviento-api` → `pnpm test` (vitest) · `tinya-adviento` → `npx ng test --watch=false`.

## Specs

### S1 — La API no setea ni sirve `nieve`
Cita del usuario (verbatim): "veo que se esta utilizando esto guardato en firebase nieve: {
        activa: true,
        cantidad: 140,
        velocidad: 1,
        tamano: 2.5,
        viento: 0.3,
        color: '#ffffff',
      },  lo cual no es correcto por que se sube o setea creo en /Users/alejandro/Desktop/trabajo/adviento-api/src/campaigns/default-campaign.factory.ts esos valores viven en el frontend seteado ya que son parte de la ui y la api no deberia de importarle"
Aceptación: `buildDefaultCampaign` no escribe `config.nieve`; `sanitizeCampaignConfig` la elimina de toda respuesta pública (campañas viejas incluidas); el tipo `CampaignConfig` del API no la declara; specs actualizados.

### S2 — `intro` queda sólo con `animacion`
Cita (verbatim): "intro: {
        activa: true,
        animacion: 'santa',
        globo: '¡Jo, jo, jo!',
        duracion: 6,
        frecuencia: 'siempre',
        mensajes: { ... },
      },  eso tampoco debri de venir en la api excepto animacion: 'santa', que si pertenece para escoger eltipo de animaicon o nose. lo demas lo maneja el frontend ya que son datos basura que no son necesario guradarlos"
Aceptación: factory escribe `intro: { animacion: 'santa' }`; sanitizer descarta `activa`, `globo`, `duracion`, `frecuencia`, `mensajes` al servir; el resto vive con defaults en el frontend (S4).

### S3 — `diseno` queda sólo con `tipo`
Cita (verbatim): "diseno: {
        tipo: 'arbol',
        icono: '🎁',
        columnas: 6,
        separacion: 12,
        radio: 14,
        mezclar: false,
        semilla: 7,
        mosaico: [ ... ],
        tetrisColumnas: 8,
        mapa: [ ... ],
      },  aqui lo mismo solo el tipo nomas es necesairo"
Aceptación: factory escribe `diseno: { tipo: 'arbol' }`; sanitizer descarta el resto al servir; el frontend provee los valores faltantes (S4).

### S4 — El frontend tolera config sin esos campos (primero en el despliegue)
Cita (verbatim): "si vamos con lo que propones" (plan: defaults locales en `tinya-adviento` ANTES de que el API deje de servirlos, patrón ya existente `SNOW_DEFAULT` en `public-layout.ts:48`).
Aceptación: un config de campaña sin `nieve`, con `diseno: {tipo}` parcial y `intro: {animacion}` parcial no rompe ningún consumidor (`calendar-board`, `campaign-rules`, `campaign-theme`, `loading-screen`, `public-layout`); los defaults viven en `campaign.constants.ts`; tests del front en verde.

### S5 — Seed coherente con la capa HTTP + id de seed
Citas (verbatim): "el seed tambien deberia de pasar por la api para que sea cooherente creo que ahora el seed de la api no lo es y puede causar problemas" / "la seed setea el id que no es haseado o nose osea no utiliza le de firebase qe crea"
Aceptación: los DTOs que el seed pasa a los servicios se validan con la MISMA instancia `globalValidationPipe` que aplica `main.ts` (hoy el seed llama servicios sin pasar por ningún pipe); el id explícito del tenant (`SEED_TENANT_ID`, default `t_aviento`) se MANTIENE — es la llave de idempotencia de `seed.service.ts:96` (supuesto marcado: cambiarlo por id auto de Firebase rompería la re-ejecución segura del seed; se documenta en código).

### S7 — Login por teléfono exige scope de negocio
Cita (verbatim): "SI aplica las 2 correcciones" (corrección 1 propuesta: "exigir scope en `loginByPhone` (400 sin él)" — `auth.service.ts:215-221` hace `limit(1)` global sin scope → match arbitrario cross-tenant).
Aceptación: `loginByPhone` sin `campaignSlug` ni `tenantId` rechaza con 400; con scope filtra por tenant como hoy; el único caller del front (`client-login-modal.ts:57`) ya manda `campaignSlug`.

### S8 — El guard público valida el tenant de la sesión contra la campaña de la URL
Cita (verbatim): "SI aplica las 2 correcciones" (corrección 2 propuesta: "que el guard compare el `tenantId` del token con el slug de la ruta" — hoy `public-auth.guard.ts` sólo confirma `/auth/me` sin comparar tenant).
Aceptación: `GET /auth/me` + campaña pública exponen `tenantId`; `publicAuthGuard`, tras confirmar el token, redirige a `/c/:slug` y limpia el token si `session.tenantId !== campaign.tenantId` (sólo cuando AMBOS están presentes — misma tolerancia legacy que S11a en el server); `ensureLoaded` acepta slug para cargar la campaña de la RUTA, no la del env.

### S6 — Contenido por defecto: salón de belleza, descuentos sensatos
Cita (verbatim): "y ese tema seria ponerlos pesado para una manicurista epluquera o salon de bellesa y los descuentos sesatos sin regalar mucho" + decisión del usuario: "Armo yo la propuesta (Recomendado)".
Aceptación: los 12 días de `buildDefaultCampaign` pasan a temática manicurista/peluquera/salón con descuentos moderados (sin 2x1 regalados); la propuesta se muestra al usuario PARA REVISAR ANTES DE COMMITEAR.

## Tasks

| ID | S# | Ruta | Estado | Commit |
|----|----|------|--------|--------|
| T1 | S4 | inline (tinya-adviento): defaults `DESIGN_DEFAULT`/`INTRO_DEFAULT` + normalización en `CampaignStore.load` + tipos opcionales + tests | ✅ GREEN 343/343 (3 fallos preexistentes en `landing.spec.ts`, base también los tiene) | sin commit (espera aprobación) |
| T2 | S1-S3 | inline (adviento-api): factory slim + `sanitizeCampaignConfig` strip + `stripUiOwnedGroups` + specs | ✅ GREEN 236/236 (helper spec actualizado al nuevo contrato) | sin commit (espera aprobación) |
| T3 | S5 | inline (adviento-api): seed valida DTOs con `globalValidationPipe` + test e2e | ✅ GREEN 239/239 (3 tests nuevos en `seed.service.spec.ts`) | sin commit (espera aprobación) |
| T4 | S6 | inline (adviento-api): contenido 12 días salón → presentar antes de commit | ✅ GREEN 240/240 (contenido aplicado, test de temática+descuentos pineado) | sin commit (espera aprobación) |
| T5 | all | ambas baterías (`pnpm test`, `ng test --watch=false`, builds) → reporte → commit con aprobación del usuario | ⏳ baterías corridas: api 240/240 + `nest build` OK; tinya 343/346 (3 fallos `landing.spec.ts` preexistentes en base) | — |
| T6 | S7 | inline (adviento-api): `loginByPhone` exige scope → 400 + tests | ✅ GREEN 243/243 (test RED: sin scope → 400; 5 tests existentes actualizados al scope explícito) | sin commit (espera aprobación) |
| T7 | S8 | inline (ambos): `tenantId` en respuesta pública + `publicAuthGuard` compara tenant + `ensureLoaded(slug)` + tests | ✅ GREEN api 243/243 + build · tinya 348/351 (3 fallos `landing.spec.ts` preexistentes); `orchestrators.spec` stubbea el store (mismo patrón que el stub de LoadingScreenService) | tinya `581ad75` (amend incluye corrección R4) — review nativo aprobado, pusheado `9346d6a..581ad75` |

## Log

L1 (verbatim, 2026-12-16): "el seed tambien deberia de pasar por la api para que sea cooherente creo que ahora el seed de la api no lo es y puede causar problemas tambien veo que se esta utilizando esto guardato en firebase nieve: { activa: true, cantidad: 140, velocidad: 1, tamano: 2.5, viento: 0.3, color: '#ffffff' },  lo cual no es correcto por que se sube o setea creo en /Users/alejandro/Desktop/trabajo/adviento-api/src/campaigns/default-campaign.factory.ts esos valores viven en el frontend seteado ya que son parte de la ui y la api no deberia de importarle nose hay que revisar bien eso por que hay cosas que depor si el frontend ya tiene seteado y no requiere que la api lo mande o lo setee"
L2 (verbatim, 2026-12-16): "si vamos con lo que propones y tambien la seed setea el id que no es haseado o nose osea no utiliza le de firebase qe crea . y intro: { ... } eso tampoco debri de venir en la api excepto animacion: 'santa', que si pertenece para escoger eltipo de animaicon o nose. lo demas lo maneja el frontend ya que son datos basura que no son necesario guradarlos. diseno: { ... } aqui lo mismo solo el tipo nomas es necesairo. const dias: Record<string, DayContent> = { y ese tema seria ponerlos pesado para una manicurista epluquera o salón de bellesa y los descuentos sensatos sin regalar mucho"
L3 (2026-12-16) — Mapeo: seed llama servicios en proceso (`seed.cli.ts:8-14`), sin pipes; `nieve` escrito en factory `:181-188` y servido porque `sanitizeCampaignConfig` no lo strippea; el front NADIE consume `nieve` del API (landing usa `LANDING_CONFIG` local `landing-page.ts:57-58`, layout usa `SNOW_DEFAULT`), pero SÍ consume `diseno.*` (`calendar-board.ts:56,70,91,122-125`, `campaign-rules.ts:42,53`, `campaign-theme.ts:17-18`) e `intro.*` (`loading-screen.service.ts:31,46,48,69,78`, `campaign-rules.ts:83`) → S4 primero. Supuesto S5: id de seed explícito se mantiene (idempotencia). Decisión S6: propuesta del agente, revisada por el usuario antes de commitear.
L4 (2026-12-16) — T1-T4 GREEN: tinya 343/343 (3 fallos `landing.spec.ts` preexistentes en base, verificado con stash), api 240/240 + `nest build` OK. `mergeCampaignUpdate` ya llama a `sanitizeCampaignConfig`, por lo que el strip extra en `admin-campaign.service.ts` se revirtió (redundante) y el write path queda limpio vía sanitizer; 2 tests del helper spec se actualizaron al contrato slim (`diseno`→`tipo`, arrays pineados con clave genérica `etiquetas`). Seed: `validateDto` usa la instancia exportada `globalValidationPipe` con `CreateTenantDto`/`CreateSuperAdminDto` (async → `await`/`rejects`). T4: contenido de salón aplicado al factory, test "salon-themed days with moderate discounts, no giveaways" pinea 5 cupones `percent|fixed ≤15`, día 1 Manicura gel 10%, día 5 Corte y peinado S/10, día 12 agradece. Pendiente: aprobación del usuario sobre los 12 días → commit/push.
L5 (2026-12-17, verbatim): "SI aplica las 2 correcciones y con respecto al link o Qr del negocio en el dashboar del negocio osea en schema del front seria agregar el widllet ademas si ademas explicame mas del link y QR que maneja y a donde lleva? segun se ese link por negocio no esta implmentado y si lleva al espaci del negocio creo que un guard redirecciona" — S7/S8 añadidos. Implementado: `loginByPhone` lanza 400 `campaignSlug or tenantId is required` sin scope (el único caller del front ya manda slug); `PublicCampaignResponse.tenantId` (opcional, sólo si el doc lo tiene), `Campaign.tenantId` en el front, `ensureLoaded(slug?)` slug-aware y `publicAuthGuard` compara `session.tenantId` vs `campaign.tenantId` con regla both-present (mismo criterio que S11a), limpiando token y redirigiendo a `/c/:slug` ante mismatch. Tests: 1 RED API (scope) + 1 RED API (tenantId) + 1 RED front (mismatch) → GREEN api 243/243 + build, tinya 347/350 (3 preexistentes). El check del live guard sigue atado al slug del env (pendiente del feature de link/QR por negocio — reportado al usuario).
L6 (2026-12-17) — Commits y review nativo: api `5c71d7d` pusheado en `feat/user-registration-phone-login` (RDD clone-local OFF); tinya `e8cbfa2` → amend `581ad75` tras la corrección del review, pusheado en `feat/migracion-angular`. Review nativo tinya (4 lentes + refuter): finding CRITICAL `R4-stale-campaign-tenant-logout` — si `ensureLoaded(slug)` falla el store conserva la campaña de OTRO slug y el guard comparaba contra ese tenant viejo, destruyendo una sesión válida (regresión vs el `return true` del baseline). Corrección acotada (plan de 6 líneas, 1 sola): el guard sólo compara cuando `store.campaign()?.slug === slug`; test RED→GREEN nuevo en `public-auth.guard.spec.ts`. Baterías finales: api 243/243 + build, tinya 348/351 (3 preexistentes `landing.spec.ts`). Resultado: **approved**, autoridad quemada (`gentle-ai.review-acknowledged/v1`), 15 findings advisories no bloqueantes (telemetría del logout, docs apilados en `ensureLoaded`, copy duplicado INTRO/seed, tests que pinean literales — futuros, no reabren este review). Explicación de link/QR entregada al usuario: sólo existe QR de cupón `${origin}/v/:code`; no hay link/QR por negocio; landing y `campaignLiveGuard` siguen atados al slug del env (feature aparte); widget propuesto en `campaign.schema.ts` pendiente de decisión.
