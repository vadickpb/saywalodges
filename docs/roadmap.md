# Saywa Direct — Roadmap técnico

Sistema de reservas directas que se **instala por cliente** (una instalación por alojamiento, con garantía de 3 meses
y mantenimiento mensual; [ADR 0010](adr/0010-installation-per-client.md)) para que alojamientos independientes en Perú
conviertan consultas de WhatsApp/Instagram en reservas directas pagadas. Internamente conserva el modelo multi-tenant
(`org_id` + RLS) con una organización por instalación. Fuera de alcance del MVP: PMS completo, channel manager por API,
marketplace, precios dinámicos.

Decisiones de arquitectura: [`docs/adr/`](adr/). Workflow por ticket: skill `ticket` (`.claude/skills/ticket`).

## Convenciones de tickets

- **Id**: `SD-<fase><nn>` (SD-101 = Fase 1, ticket 01). Rama: `<type>/SD-101-slug`.
- **Tamaño**: `S` ≤ 1 día · `M` 2–3 días · `L` 4–5 días. Un `L` que crece se divide.
- **Review**: `R` = `reviewer` · `R+S` = `reviewer` + `security-reviewer`.
- **Estado**: `[ ]` pendiente · `[~]` en curso · `[x]` hecho · `[-]` descartado (con motivo).

### Definition of Done (todos los tickets)

- Criterios de aceptación cumplidos y verificados.
- `lint`, `typecheck`, `test`, `build` (y `supabase test db` si hay migraciones) en verde en CI.
- Tests exigidos por la skill `testing`.
- Review aplicado según el ticket; hallazgos críticos resueltos.
- Sin secretos, sin `any`, sin errores de BD expuestos al cliente.
- PR con plantilla completa; squash merge con Conventional Commit.

## Hitos

| Hito | Tickets | Resultado visible |
|---|---|---|
| **M0 · Base sólida** | Fase 0 | Sitio actual reproducible, con CI y esquema versionado |
| **M1 · Multi-tenant** | Fase 1 | Saywa Lodges y un tenant demo servidos por host, con login real |
| **M2 · Contenido y tarifas** | Fase 2 | Dueño edita su sitio y sus tarifas desde el dashboard |
| **M3 · Calendario sin dobles reservas** | Fase 3 | Calendario único sincronizado con Airbnb/Booking |
| **M4 · Primera reserva directa** 🎯 | Fase 4 | Link de reserva + pago por voucher en producción para Saywa |
| **M5 · Pago en línea** | Fase 5 | Mercado Pago por instalación (ADR 0010) |
| **M6 · Listo para clientes** | Fase 6–7 | CRM, check-in, hardening, portafolio |
| **M8 · Finanzas** | Fase 8 (SD-801–805) | Ingresos, egresos, reportes estilo Airbnb y Excel para el contador |
| **M10 · Vendible por instalación** | Fase 10 | Cliente nuevo instalado con script, actualizado y vigilado de forma central; demo pública; WhatsApp automático |

---

## Fase 0 — Estabilizar (M0)

### [x] SD-001 · chore: commit Supabase content migration and reactivate project
`S` (real: `M` — ver nota) · Depende: — · Review: `R+S`
- **Objetivo**: dejar en `main` el trabajo pendiente (contenido en Supabase, `/api/admin/*`) y la BD operativa.
- **Alcance**: revisar el diff pendiente, reactivar el proyecto Supabase, commit en rama propia.
- **Criterios**
  - [x] El proyecto Supabase está activo y el sitio carga en local con datos reales.
  - [x] El trabajo pendiente está mergeado en `main` en commits coherentes.
  - [x] Las imágenes borradas de `public/images` están efectivamente en Storage.
- **Nota de cierre**: el proyecto Supabase estaba activo pero con 0 filas en las 6 tablas — solo se
  había creado el esquema, nunca se cargó contenido. Se recuperó el contenido real y las 27 fotos
  desde el propio historial de git (`HEAD` previo) con `scripts/seed-content.mjs` (verificado:
  1 propiedad, 10 espacios, 27 fotos, 4 tarifas, 6 amenities, 6 distancias, mapeo foto↔habitación
  correcto). `security-reviewer` encontró un **XSS almacenado crítico** (JSON-LD sin escapar, ahora
  alimentado por contenido editable) más URLs sin validar (`javascript:` en `mapsUrl`/`airbnbUrl`),
  falta de zod en los 4 payloads de `/api/admin/*` y uploads sin validar MIME/tamaño; `reviewer`
  encontró que el panel admin no revisaba `res.ok` (mostraba "Saved ✓" aunque la BD rechazara el
  cambio). Todo esto se corrigió dentro de este ticket (no se difirió) por ser explotable de inmediato
  en producción: `lib/json-ld.ts` (escape), `lib/validation/admin.ts` (zod + validación de uploads),
  `lib/api-error.ts` (errores genéricos), fixes en `app/admin/page.tsx`. Esto adelanta la mayor parte
  del alcance de SD-005 — ver nota ahí.

### [x] SD-002 · chore(db): version current schema with Supabase CLI
`M` · Depende: SD-001 · Review: `R+S`
- **Objetivo**: poder reconstruir la BD desde cero.
- **Alcance**: `supabase init`, `supabase db pull` → `supabase/migrations`, `seed.sql` con el contenido de Saywa,
  tipos generados, tipar el cliente actual con ellos.
- **Criterios**
  - [x] `npx supabase start && npx supabase db reset` levanta el sitio en local sin el proyecto remoto.
  - [x] Los tipos generados se usan en `lib/supabase.ts` (sin `select("*")` sin tipar).
  - [x] README documenta el setup local.
- **Nota de cierre**: tipos en `lib/database.types.ts` (no `lib/supabase/database.types.ts` — ese
  directorio no existe hasta el refactor de SD-103; mover entonces). El remoto tenía 2 migraciones
  registradas de cuando se creó el esquema fuera de este repo, sin archivos locales; se repararon
  con `supabase migration repair --status reverted` (solo metadata, sin tocar esquema/datos) antes
  de poder pullear. `syncTable()` en `app/api/admin/content/route.ts` necesitó un `as never` acotado
  para las operaciones genéricas sobre las 4 tablas (documentado in situ); no es un bypass de
  validación — zod ya corre antes, en el `PUT`.
  **Hallazgo para Fase 1**: el esquema real tiene `GRANT` amplio (INSERT/UPDATE/DELETE/SELECT) a
  `anon` y `authenticated` en las 6 tablas (default del table editor de Supabase). Hoy no es
  explotable porque RLS está activo sin políticas (deniega todo), pero SD-102 debe estrechar estos
  GRANTs al definir las políticas reales, no asumir que el grant por defecto es seguro.

### [x] SD-003 · chore: tooling baseline
`S` · Depende: SD-001 · Review: `R+S`
- **Alcance**: scripts `typecheck` y `test`; Vitest configurado; `lib/env.ts` con zod (falla al arrancar si falta una
  variable); eliminar `ws` y subir `@types/node` a 24 (verificar runtime de Vercel); eliminar `vercel.json` y dejar headers
  solo en `next.config.ts` sin `X-XSS-Protection`; acotar `images.remotePatterns` al host del proyecto.
- **Criterios**
  - [x] `npm run typecheck` y `npm run test` existen y pasan (19 tests reales, no solo de humo).
  - [x] Arrancar sin `SUPABASE_URL` produce un error claro.
  - [x] Headers de seguridad presentes en una respuesta (verificado con `curl -I`).
- **Nota de cierre**: `R+S` porque el diff toca variables de entorno (regla de delegación de `CLAUDE.md`), aunque
  el plan original decía solo `R`. Los tests de `lib/json-ld.ts` y `lib/validation/admin.ts` formalizan la
  verificación manual de SD-001 (cerraba un pendiente explícito de la nota de SD-005). `images.remotePatterns`
  ahora deriva el host de `env.SUPABASE_URL` en vez de un ref hardcodeado, para no romper si cambia el proyecto.
  Confirmado que Node ≥22 tiene `WebSocket` global nativo (se usaba `ws` solo como polyfill), pero
  `package.json` declara `engines.node >= 24` para que coincida con `@types/node` y con el runtime real
  de Vercel (si no, el typecheck aceptaría APIs de Node 24 inexistentes en un runtime de Node 22 —
  hallazgo de `reviewer`, corregido).

### [x] SD-004 · ci: GitHub Actions pipeline
`S` · Depende: SD-002, SD-003 · Review: `R`
- **Alcance**: workflow en PR y push a `main`: install con caché, lint, typecheck, test, Supabase local + `supabase test db`, build.
- **Criterios**
  - [x] Un PR con error de tipos falla el CI.
  - [x] Badge de CI en el README.
  - [ ] Protección de rama `main`: requiere CI verde. **Acción manual pendiente del usuario** — no
        automatizable sin `gh`/API de GitHub: Settings → Branches → Add rule → `main` → "Require status
        checks to pass" → marcar `lint, typecheck, test, build` y `supabase db reset, pgTAP`.
- **Nota de cierre**: dos jobs en paralelo (`app`: lint/typecheck/test/build; `db`: `supabase start` +
  `db reset` + `test db`), no uno secuencial — más rápido y sin que `build` dependa de que el stack de
  Supabase esté arriba. `build` nunca llega a conectarse a Supabase de verdad (todas las rutas que leen
  contenido son dinámicas, no prerenderizadas — confirmado en el output de `next build`), así que usa
  credenciales *placeholder* solo para pasar la validación de `lib/env.ts`; verificado localmente con
  esos mismos valores antes de confiar en que funcionaría en CI. `supabase test db` fallaba con
  "NOTESTS" porque no había ningún test pgTAP todavía — se agregó `supabase/tests/0001_rls_enabled.test.sql`
  (verifica que RLS sigue habilitado en las 6 tablas; sin políticas aún, así que no prueba aislamiento,
  solo que nadie lo desactivó por error) para que el paso tenga algo real que ejecutar en vez de fallar
  siempre por definición.

### [x] SD-005 · fix(security): harden current production surface
`S` · Depende: SD-001 · Review: `R+S`
- **Objetivo**: cerrar lo explotable mientras el sitio actual sigue en producción.
- **Ya resuelto en SD-001** (adelantado por hallazgos de review, no re-hacer): JSON-LD escapado
  (`lib/json-ld.ts`), errores genéricos en vez de `error.message` (`lib/api-error.ts`), MIME/tamaño
  validados en uploads (`lib/validation/admin.ts`), zod en los 4 payloads de `/api/admin/*`.
- **Alcance restante**: filtrar por `property_id` en `PUT/DELETE /api/admin/photos` (hoy son IDOR de
  bajo impacto real porque solo existe una propiedad — se vuelve relevante recién en Fase 1).
- **Nota de cierre**: el test unitario de `toJsonLd()` ya cubría el escape de `</script>` desde SD-003;
  el cambio de este ticket limita todas las mutaciones de fotos al `property_id` resuelto por el handler.
  Verificado de punta a punta contra Supabase local (no solo lectura de código): se sembró una segunda
  propiedad con una foto propia y se invocó el handler `DELETE` real con ese id — con el código viejo
  **sí la borraba** (IDOR real, no solo teórico); con el fix, devuelve 404 y la fila sobrevive. Lo mismo
  para `PUT` (fijar hero / reordenar): responde 200 pero no toca la fila de la otra propiedad.
- **Criterios**
  - [x] Un nombre de propiedad con `</script>` no rompe el HTML (test unitario en `lib/json-ld.test.ts`).
  - [x] Subir un SVG o un archivo de 10 MB devuelve 400.
  - [x] Borrar una foto con un id de otra propiedad devuelve 404.

### [x] SD-006 · docs: README, ADRs and roadmap
`S` · Depende: — · Review: `R`
- **Alcance**: README del proyecto (qué es, stack, arquitectura, setup, scripts), ADR 0001–0004, este roadmap.
- **Criterios**
  - [x] Una persona nueva levanta el proyecto siguiendo solo el README.
- **Nota de cierre**: hecho junto con SD-002 (el setup local de Supabase era la pieza que faltaba
  para que el README fuera completo). ADRs y roadmap ya existían desde el setup de Claude Code.

---

## Fase 1 — Multi-tenant y autenticación (M1)

### [x] SD-101 · feat(db): organizations, memberships and org scoping
`L` · Depende: SD-002 · Review: `R+S`
- **Alcance**: tablas `organizations`, `memberships (role owner|staff)`; función `is_member(org_id)`
  (`security definer`, `search_path = ''`); `org_id not null` + índice en todas las tablas existentes con backfill
  a la org `saywa-lodges`; columnas `subdomain`, `custom_domain`, `published` en `properties`.
- **Criterios**
  - [x] Migración aplicada sobre datos existentes sin pérdida (verificado con seed).
  - [x] Seed con dos orgs: `saywa-lodges` y `demo`, cada una con su propiedad y usuario owner.
  - [x] pgTAP: `is_member` devuelve true/false correctamente.
- **Nota de cierre**: la app **no se tocó para leer/autorizar por org** — eso es SD-104/SD-105. Sí fue
  necesario actualizar los 2 `insert` existentes que ya escribían en tablas ahora con `org_id not null`
  (`app/api/admin/{content,photos}/route.ts`), o `main` no compilaría; `lib/property.ts` ahora expone
  `orgId`. Seed: dos orgs reales (`Saywa Lodges` y `Demo Org`), cada una con su propiedad y un usuario
  en `auth.users` con `memberships.role = 'owner'` (contraseña de desarrollo fija — solo corre contra
  Supabase local, nunca contra el remoto). Las filas existentes de Saywa Lodges en `seed.sql` no se
  reescribieron fila por fila: un `DEFAULT` temporal en `org_id`/`subdomain` las completa, luego se
  elimina — las mutaciones reales de la app siempre pasan `org_id` explícito. pgTAP simula sesión de
  cada owner vía `request.jwt.claims` + `set local role authenticated` (ver `supabase/tests/0002_is_member.test.sql`).

### [~] SD-102 · feat(db): row level security on all tables
`L` · Depende: SD-101 · Review: `R+S`
- **Alcance**: RLS en las 8 tablas (las 6 de negocio + `organizations`/`memberships`); políticas por operación
  con `is_member(org_id)`; lectura `anon`/`authenticated` solo de propiedades `published` y su contenido.
  **Incluye** estrechar los `GRANT` heredados (hoy INSERT/UPDATE/DELETE/SELECT abierto a `anon`/`authenticated`
  en las 6 tablas — ver nota de cierre de SD-002) a lo mínimo que cada política realmente necesita; la FK
  compuesta `(property_id, org_id)` que cierra el hallazgo de consistencia de SD-101 (necesaria ahora: sin
  ella, una policy de insert con `is_member(org_id)` permitiría colar `org_id` propio con `property_id` ajeno);
  y un `check` de formato (minúsculas, DNS-válido) + lista de reservados (`app`, `www`, `api`, …) en
  `properties.subdomain`/`custom_domain`, antes de que SD-105 enrute por host.
- **Fuera de alcance (movido a SD-202)**: políticas de RLS en `storage.objects` y migrar las rutas reales de
  Storage a un prefijo por org. Hoy el admin usa siempre la `service_role` key (ignora RLS), así que esas
  políticas no tendrían efecto práctico hasta SD-103/104; mover archivos reales de producción merece su propio
  ticket, revisado con el mismo cuidado que SD-001, junto con la reescritura del gestor de fotos.
- **Criterios**
  - [x] pgTAP por tabla: owner de `demo` no lee ni escribe datos de `saywa-lodges`.
  - [x] `anon` no ve propiedades `published = false`.
  - [ ] `get_advisors` (security) sin alertas de RLS en remoto: falta evidencia registrada.
- **Hecho**: RLS, grants mínimos y FKs compuestas de propiedad/org y foto/habitación; helpers en schema `private`.
  Contenido publicado es público; solo miembros escriben su org. Alta y dominio de propiedades reservados a service-role.
  Checks HTTPS en `maps_url`, `airbnb_url` y `site_url`; aislamiento y privilegios en `0003_org_isolation.test.sql` (22 aserciones).
  Revisiones R+S y comprobación local con sesiones reales registradas en el historial de SD-102.
- **Pendiente**: verificar el advisor de seguridad remoto tras el despliegue aprobado por el dueño (`docs/workflow.md`).
- **Seguimiento**: límites de longitud en BD e introspección de privilegios pasan a SD-108.

### [x] SD-103 · feat(auth): Supabase Auth and data access layer
`M` · Depende: SD-101 · Review: `R+S`
- **Alcance**: `@supabase/ssr`; `lib/supabase/{server,browser,admin}.ts`; `lib/dal/session.ts` con
  `verifySession()` y `requireMembership(orgId)` usando `cache()`; página `/login` (email + contraseña, recuperación
  de contraseña), logout. `admin.ts` marcado `server-only`.
- **Criterios**
  - [x] Ruta del dashboard sin sesión redirige a `/login`. Verificado contra Supabase local con una sesión
        real (login vía GoTrue con `owner@saywalodges.com`, sembrado en SD-101): `/app` sin cookie → 307 a
        `/login`; con cookie → renderiza; logout limpia la cookie y vuelve a redirigir.
  - [x] Llamar una server action sin sesión devuelve error de autorización (test). `lib/dal/session.test.ts`
        testea `requireSession`/`requireMembership` directamente (mock de `lib/supabase/server.ts`): sin
        sesión, sin membresía, y el caso feliz, los tres lanzan/devuelven lo esperado. (La primera versión
        de este ticket dejaba `requireSession`/`requireMembership` sin ningún caller real ni test propio —
        hallazgo de `reviewer`, corregido.)
  - [x] `lib/supabase/admin.ts` no se importa desde ningún componente ni página (regla ESLint
        `no-restricted-imports`). Amplida para cubrir también `lib/supabase.ts` (el shim de compatibilidad
        hacia `admin.ts`), con excepción para `app/api/admin/**` (deuda de SD-104) — la versión inicial solo
        bloqueaba la ruta nueva, dejando el shim como escape sin aviso (hallazgo de `security-reviewer`).
- **Nota de cierre**:
  - **Excepción puntual a la regla "no negociable" de `proxy.ts`** (aprobada explícitamente antes de
    implementarse): `@supabase/ssr` documenta el patrón de middleware como "mandatory" — sin él, un refresh
    de token que ocurre renderizando un Server Component no se puede escribir de vuelta a las cookies (son
    de solo lectura ahí), causando pérdida silenciosa de sesión. `proxy.ts` ahora llama a
    `supabase.auth.getClaims()` en cada request (menos rutas admin) solo para refrescar/persistir la cookie
    — nunca decide nada con el resultado. `CLAUDE.md` documenta la excepción explícitamente, acotada a ese
    uso exacto.
  - **`proxy.ts` tenía un bug real de enrutamiento**, encontrado verificando a mano: `/app` (fuera de
    `app/[lang]`) se reescribía a `/en/app` por la lógica de locale antes de que `verifySession()` pudiera
    redirigir a `/login`. Arreglado con una lista explícita de rutas sin locale (`/app`, `/login`,
    `/forgot-password`, `/update-password`, `/auth`).
  - **`proxy.ts` tenía un segundo bug, encontrado por `reviewer`**: la rama sin locale usaba
    `NextResponse.next()` sin `{ request }`, así que la mutación de cookies que `refreshSession()` ya había
    hecho sobre `request.cookies` nunca llegaba al render de la misma request — el propio patrón que el
    comentario del archivo dice estar evitando. Arreglado pasando `{ request }`, igual que ya hacía la rama
    de locale.
  - **`lib/supabase/browser.ts` no podía funcionar para su propio caso de uso** (hallazgo de ambos
    revisores): importaba `lib/env.ts`, cuyo schema también valida `SUPABASE_SERVICE_ROLE_KEY` (secreto de
    servidor). Next.js no inyecta esa variable al bundle del navegador, así que el primer Client Component
    que importara `createClient()` de ahí habría reventado al evaluar el módulo. Arreglado leyendo
    `process.env.NEXT_PUBLIC_*` como acceso literal (lo que sí inyecta Next.js), sin pasar por `lib/env.ts`.
    Sigue sin usarse en ningún Client Component todavía — el primer caso real llega con el dashboard.
  - **`supabase/config.toml` tenía self-signup habilitado**, contradiciendo "no self-signup en el MVP"
    (hallazgo de `security-reviewer`): con la `anon key` pública, cualquiera podía crear una cuenta propia
    vía `/auth/v1/signup` y entrar a `/app` (sin membresía, así que sin acceso a datos de ninguna org, pero
    sí abría superficie de ataque y enumeración de emails). Al corregirlo casi se rompe el login: poner
    `enable_signup = false` bajo `[auth.email]` deshabilita el proveedor de email **completo** en esta
    versión del CLI de Supabase (confirmado golpeando `/auth/v1/token` directo: `email_provider_disabled`),
    no solo el signup. La bandera correcta es la de nivel `[auth]` (`enable_signup = false`); `[auth.email]`
    se dejó en `true`. **Pendiente en el proyecto remoto**: este archivo solo controla el stack local;
    verificar/replicar en el Dashboard de Supabase (Auth → Providers) antes de ir a producción — Claude no
    puede tocar el proyecto remoto.
  - **`secure_password_change = true`** (estaba en `false`): sin esto, con solo la cookie de sesión (las de
    `@supabase/ssr` no son `httpOnly` por diseño) alguien podía cambiar la contraseña vía `/update-password`
    sin reautenticarse, convirtiendo un robo temporal de cookie en una toma de cuenta permanente. Verificado
    de punta a punta contra Supabase local (con el cambio activo) que el flujo real de recuperación —
    `/forgot-password` → email real vía Mailpit → `/auth/callback` (PKCE) → `/update-password` — sigue
    funcionando: una sesión de recuperación cuenta como suficientemente "fresca". Se agregó además
    `supabase.auth.signOut({ scope: "others" })` tras un cambio de contraseña exitoso, para que también
    cierre cualquier otra sesión activa (hallazgo de `security-reviewer`).
  - **Hallazgo preexistente, no de este diff**: `npm run dev` da 500 en `/[lang]` (sitio público) porque
    `.env.local` tiene `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` apuntando al proyecto remoto desactualizado
    (`gqqjaoarvpkiisikcopq.supabase.co`, el mencionado como `INACTIVE` en SD-001) mientras que las nuevas
    `NEXT_PUBLIC_SUPABASE_*` de este ticket apuntan correctamente al stack local — confirmado por `reviewer`
    leyendo el env real del proceso. El cliente admin (usado por `lib/property.ts` vía el shim) y los
    clientes de sesión nuevos están hablando con dos bases de datos distintas. Acción pendiente del usuario:
    alinear las 4 variables en `.env.local` al mismo proyecto.
  - **Gap conocido, fuera de alcance de este ticket**: no hay rate limiting ni captcha propio en
    `signIn`/`requestPasswordReset` — GoTrue limita por IP de **servidor** (no del atacante), así que el
    límite se comparte entre todos los usuarios reales que salen por la misma IP de Vercel (fuerza bruta
    diluida entre todos, y un atacante con ~30 intentos agota el cupo de *todos* por 5 minutos; con SMTP
    gestionado, 2 emails/hora agota el cupo de reset para todo el proyecto). Mitigación real (captcha
    Turnstile vía `options.captchaToken`, o rate limit propio por IP+email) queda para un ticket dedicado
    cuando el flujo de pagos/CRM esté más cerca y haya tráfico real que justifique la complejidad.
  - Verificación manual completa contra Supabase local con sesiones reales (no solo pgTAP, que no aplica —
    este ticket no toca migraciones): login correcto/incorrecto, logout, `/app` protegido, y el flujo
    completo de recuperación de contraseña (reset → email real vía Mailpit → exchange PKCE → nueva
    contraseña → sesión activa en `/app`). `lint`/`typecheck`/`test` (35/35)/`build` en verde;
    `supabase db reset` + `supabase test db` (37/37, sin cambios de esquema en este diff) en verde.

### [x] SD-104 · refactor: move data reads into the DAL
`M` · Depende: SD-102, SD-103 · Review: `R+S`
- **Alcance**: `lib/property.ts`, `lib/spaces.ts`, `lib/photos.ts` → `lib/dal/public/*` (cliente anon, propiedad
  explícita) con `cache()` para deduplicar por request. Eliminar la constante `PROPERTY_SLUG`.
- **Criterios**
  - [x] El sitio de Saywa renderiza idéntico. Verificado contra Supabase local en modo producción
        (`npm run build && npm start`): `/es`/`/en` dan 200, mismo `<title>`, mismas fotos (`property-photos`
        presente en el HTML).
  - [x] Cada request hace una sola consulta de propiedad (verificado con logs). Confirmado con un
        `console.log` temporal (ya removido): **1** consulta real en modo producción. En `npm run dev` salían
        2 — es el doble-render conocido de Turbopack dev mode, no un fallo de `cache()` (que solo dedupe
        dentro de una misma request/render, y en dev cada render-pass es técnicamente una request nueva para
        ese propósito); `reviewer` confirmó esta lectura contra la documentación de Next.js sobre `cache()`.
  - [x] Ningún archivo fuera de `lib/dal` importa clientes Supabase. Verificado con `grep`: solo
        `lib/dal/**`, `lib/supabase/**` y `proxy.ts` (excepción ya aprobada de SD-103, documentada en
        `CLAUDE.md`) importan `@supabase/supabase-js`/`@supabase/ssr` directamente.
- **Nota de cierre**:
  - **Dos desviaciones del texto literal del criterio, intencionales**, señaladas por `reviewer`:
    1. "Eliminar la constante `PROPERTY_SLUG`" — no se eliminó, se **trasladó** a `config/site.ts`,
       documentada como temporal hasta SD-105 (que la sustituye por resolución real desde el host). El
       espíritu del criterio sí se cumple: `getProperty()` ya no la lee internamente, la recibe como
       parámetro explícito — los callers son quienes la importan ahora.
    2. Los 3 route handlers de `app/api/admin/{content,logo,photos}/route.ts` siguen importando el shim de
       service-role (`@/lib/supabase`) para sus propias mutaciones — solo cambió de dónde obtienen
       `property.id`/`org_id` (ahora vía el DAL público, antes vía el mismo `getProperty()` pero con
       service-role). Un DAL propio para el dashboard/admin no existe todavía (Fase 2, SD-201/202); hacerlo
       aquí habría sido alcance fuera de este ticket.
  - **Hallazgo real de `reviewer`, corregido**: como consecuencia del punto 2, las 7 llamadas a
    `getProperty(PROPERTY_SLUG)` en esas 3 rutas quedaron sin `try/catch` — antes usaban service-role
    (ignora RLS, nunca falla por `published`), ahora usan el cliente anon (sujeto a `is_member(org_id) OR
    published`). Si la propiedad alguna vez tuviera `published = false` (mantenimiento, o antes del primer
    publish), estas rutas habrían devuelto un error no controlado en vez del JSON genérico que define
    `lib/api-error.ts`. Se envolvieron las 7 llamadas en `try/catch` + `serverError(...)`, consistente con
    el resto de cada handler.
  - **Hallazgo real de `security-reviewer`, corregido**: `lib/dal/public/*` (pensado como 100% cliente
    `anon`) dependía de `lib/supabase/admin.ts` solo para `getPublicPhotoUrl`/`PHOTOS_BUCKET` — ninguna
    fuga real (es construcción pura de URL, sin llamada de red), pero contradecía el objetivo del ticket.
    Se movieron a `lib/storage.ts`, sin ningún cliente Supabase (verificado que `encodeURI(...)` sobre la
    URL completa replica exactamente lo que hace `@supabase/storage-js` internamente).
  - **Segundo hallazgo de `security-reviewer`, corregido**: la regla ESLint `no-restricted-imports` solo
    comparaba el specifier exacto (`paths`), así que un import relativo (`../lib/supabase/admin`) la
    esquivaba. Se añadieron `patterns` (`**/lib/supabase/admin`, `**/lib/supabase/anon`) para cerrarlo —
    verificado que ahora sí dispara contra un import relativo de prueba.
  - `lint`/`typecheck`/`test` (35/35)/`build` en verde. Sin migraciones → sin `supabase test db`.

### [x] SD-105 · feat(routing): host-based tenant resolution
`L` · Depende: SD-104 · Review: `R+S`
- **Alcance**: `proxy.ts` reescribe `{sub}.<root>` y dominios propios a `/sites/[host]/[lang]/...`,
  `app.<root>` a `/app/...`; mover `app/[lang]` a `app/sites/[host]/[lang]`; `<html lang>` en el layout del sitio
  (sin `headers()` en el root); `getSiteByHost()` cacheado; metadata, `sitemap.ts`, `robots.ts` y JSON-LD por host;
  `ROOT_DOMAIN` en `lib/env.ts`.
- **Criterios**
  - [x] `saywa-lodges.localhost:3000/es` y `demo.localhost:3000/es` muestran contenido distinto. Verificado
        con `curl -H "Host: ..."` contra Supabase local: nombres/fotos/rooms de cada property seminada aparecen
        correctamente (p. ej. "Demo Lodge"/"Demo Room" solo en el segundo).
  - [x] Host desconocido → 404; propiedad no publicada → 404. Verificado: host inexistente → 404; se
        despublicó `saywa-lodges` directo en la BD → 404, se revirtió → 200 de nuevo.
  - [x] `sitemap.xml` y canonical usan el host del tenant. Verificado con curl para ambos subdominios
        (hosts distintos en las URLs devueltas); el canonical/og:url tenían un bug real (ver nota de cierre,
        hallazgo F1) ya corregido y reverificado.
  - [x] ADR 0001 actualizado si cambia algo del diseño. Se añadió la mecánica concreta (`ROOT_DOMAIN`,
        `getSiteByHost`, root layouts múltiples, el hallazgo de seguridad sobre rutas compartidas).
- **Nota de cierre**:
  - **`ROOT_DOMAIN` con default en local**: inicialmente obligatorio, bloqueaba al usuario sin poder editar
    `.env.local` él mismo en el momento. Se le dio un default (`localhost:3000`, ya documentado en
    `CLAUDE.md`) para que el dev local funcione sin configuración — en producción, si falta de verdad
    (`NODE_ENV === "production"` sin la variable), `lib/env.ts` lanza en vez de degradar en silencio a
    "todo host real se trata como dominio propio desconocido" (hallazgo de `security-reviewer`, H5).
  - **Tres hallazgos reales de `security-reviewer`, corregidos antes de cerrar**:
    1. El header `Host` es controlable por quien hace la request (no solo por navegadores normales) y el
       parser HTTP de Node acepta ahí caracteres que no son válidos en un hostname real. Sin validarlo,
       un `Host` como `x/../../app` podía, en teoría, hacer que el rewrite a `/sites/${siteIdentifier}...`
       se saliera de ese árbol. Se añadió una validación estricta de formato hostname antes de usar el
       valor para cualquier cosa, con `encodeURIComponent` también al construir el path del rewrite.
    2. `/sites/*` era alcanzable como ruta literal en el dominio raíz (la rama "landing" no filtraba el
       path) — cualquiera podía abrir `<ROOT_DOMAIN>/sites/<tenant>/es` y ver el sitio de un tenant bajo el
       dominio de la plataforma. No expone datos ocultos (RLS solo deja ver propiedades publicadas), pero
       permite contenido duplicado y suplantación visual. Ahora `/sites/*` siempre da 404 como ruta de
       entrada — solo es alcanzable internamente, vía `NextResponse.rewrite`.
    3. **El más serio de los tres**: las rutas compartidas (`/login`, `/app`, `/admin`, etc.) se servían en
       cualquier host, incluido un futuro dominio propio de un tenant (SD-604). Una vez exista esa
       posibilidad, un tenant podría mandar a alguien a `https://su-dominio.com/login` (página legítima,
       TLS válido) y quedarse con las cookies de sesión (`sb-*`) o las credenciales Basic Auth de `/admin`
       asociadas a su propio dominio. Hoy no es explotable (nadie puede escribir `custom_domain` todavía),
       pero el arreglo es gratis ahora y evita tener que tocar `proxy.ts` otra vez cuando SD-604 exista:
       estas rutas ahora solo responden en `app.<ROOT_DOMAIN>` (o la raíz, para `/admin`); en cualquier
       otro host, 404.
  - **Hallazgo real de `reviewer`, corregido**: `app/sites/[host]/[lang]/layout.tsx` usaba el route param
    `[host]` (que es solo el `siteIdentifier` sin el sufijo, p. ej. `"saywa-lodges"`) para construir
    `canonical`/`og:url`/JSON-LD `url` — producía URLs rotas como `https://saywa-lodges/es` (sin el dominio
    completo). Se corrigió leyendo el host real vía `headers()` solo para esto (no para `<html lang>`, que
    sigue viniendo del route param como pide el ADR) — reverificado con curl que el canonical ahora es
    `http://saywa-lodges.localhost:3000/es`, correcto.
  - **Otros hallazgos menores de ambos revisores, corregidos**: errores de BD en `getSiteByHost` y en los
    `catch` de `resolveSite`/`SitePage` se tragaban sin loguear (un fallo real de Supabase se habría visto
    igual que "host desconocido", sin rastro en logs) — ahora todos logean con `console.error` antes de
    devolver `null`/`notFound()`; `app/sitemap.ts`/`app/robots.ts` duplicaban la lógica de extraer el
    `siteIdentifier` del host — se extrajo a `siteIdentifierFromHost()` en `lib/dal/public/site.ts`,
    compartida entre los dos (no con `proxy.ts`, que se mantiene deliberadamente sin importar `lib/dal`,
    autocontenido y sin tocar la BD, por diseño del ADR); comentario desactualizado en
    `lib/validation/admin.ts` que referenciaba la ruta vieja `app/[lang]/layout.tsx`.
  - `lint`/`typecheck`/`test` (38/38)/`build` en verde. Sin migraciones → `supabase test db` (37/37) sin
    cambios, solo para confirmar que nada se rompió.

### [x] SD-106 · feat(dashboard): authenticated dashboard shell
`M` · Depende: SD-103, SD-105 · Review: `R+S`
- **Alcance**: shadcn/ui inicializado; layout del dashboard mobile-first (navegación: Reservas, Calendario, Cotizar,
  Huéspedes, Sitio, Tarifas, Ajustes, con secciones vacías); selector de org si el usuario tiene más de una; enlace
  "Ver mi sitio".
- **Criterios**
  - [x] Usable a 375 px de ancho. Verificado con capturas reales (Chrome headless), logueado: sidebar en
        desktop, barra inferior en móvil, selector de org y tarjetas de página, todo legible a 375px.
  - [x] Usuario sin membresías ve un estado vacío claro, no un error. Verificado creando un usuario de
        prueba local sin `memberships` (borrado después): mensaje centrado + botón de cerrar sesión, sin
        sidebar ni nav.
- **Nota de cierre**:
  - El chequeo de sesión real y autoritativo sigue en cada página (`verifySession()`, como ya documentaba
    `lib/dal/session.ts`) — el layout también lo llama, pero solo para construir el shell visual (nombre de
    org, nav, enlace al sitio), consistente con que las layouts no se re-ejecutan en navegación parcial.
  - `lib/dal/organizations.ts` (nuevo): `getUserOrganizations`, `getOrgProperty` — mismo patrón que
    `session.ts` (funciones puras que reciben el cliente Supabase, testeables con un stub). Sin migración
    nueva: las políticas RLS existentes (`private.is_member`) ya permiten estas lecturas.
  - `lib/domain/org-selection.ts` (nuevo): `resolveActiveOrgId` pura, probada por separado del I/O de la
    cookie (`active-org-id`, mismo mecanismo que `dashboard-theme` de SD-107).
  - `lib/dal/organizations.ts#requireActiveOrg` (nuevo): única forma sancionada de obtener "la org activa de
    este request" — sesión + membresías + cookie, todo verificado contra la BD. `app/app/layout.tsx` y
    `app/app/page.tsx` lo usan en vez de repetir la lógica a mano, para que ningún ticket futuro (SD-406,
    SD-303, …) acabe leyendo `cookies().get("active-org-id")` directo y confiando en un valor que el cliente
    puede manipular.
  - **Decisión de arquitectura real, no anticipada en el plan**: los 7 `NavItem` (con sus iconos de
    `lucide-react`) viven dentro de `components/dashboard/dashboard-nav.tsx` ("use client"), no en
    `app/app/layout.tsx` (servidor). Un componente de ícono es una referencia a función; pasarlo como prop
    de servidor a cliente rompe el build ("Only plain objects can be passed to Client Components...").
    Se detectó probando el login real, no solo por tipos — `tsc`/build no lo marcan porque `NavItem` tipa
    `icon` como `LucideIcon`, válido en ambos lados.
  - `components/dashboard/` usa solo `components/ui/*`, igual que el resto del dashboard (sin estilos
    sueltos). `components/dashboard/org-switcher.tsx` valida el `orgId` en el servidor antes de guardar la
    cookie — nunca confía en el valor del cliente.
  - **Hallazgos de `security-reviewer`, corregidos**: `setActiveOrg` no validaba su entrada con zod (el
    tipo `orgId: string` solo existía en TypeScript) y reimplementaba a mano la comprobación de membresía
    que ya existe en `lib/dal/session.ts#requireMembership` — se cambió a
    `z.object({ orgId: z.uuid() }).parse(...)` + `requireMembership(orgId)`, y se quitó `isOrgMember`
    (duplicaba `getMembership`). Además, el riesgo señalado de que un ticket futuro confiara en la cookie
    sin pasar por una comprobación de membresía real quedó resuelto con `requireActiveOrg` (arriba).
  - **Hallazgos de `reviewer`, corregidos**:
    - `<html lang="en">` con todo el contenido en español (copiado del placeholder de SD-103). Se cambió a
      `lang="es"` en las dos ramas del layout. Decisión explícita, no un olvido: el dashboard queda en
      español fijo en este ticket (sin `dictionaries/`) — confirmado con el usuario antes de implementar;
      localizarlo es un ticket aparte, para cuando haya páginas con contenido real que lo justifique.
    - `getUserOrganizations` convertía un error de BD en lista vacía, indistinguible de "el usuario
      legítimamente no tiene organizaciones" — con un blip transitorio de Supabase, un miembro real vería
      "pídele a alguien que te invite" en vez de un error genérico. Ahora `getUserOrganizations` lanza en
      ese caso (documentado como excepción deliberada al patrón de `lib/dal/*`); `app/app/layout.tsx`
      atrapa el error con `unstable_rethrow()` primero (para no interceptar el redirect a `/login` de
      `verifySession()`) y muestra un mensaje distinto ("no pudimos cargar tu organización, intenta de
      nuevo") en vez de la copy de "sin organización".
    - Sin `order by` en `getUserOrganizations`, el fallback "primera org" de `resolveActiveOrgId` (sin
      cookie, primer login) no era estable entre cargas. Se ordena por antigüedad de la membresía.
    - `OrgProperty.subdomain` tipado `string | null` cuando la columna es `not null` — ajustado a `string`.
    - Enlace "Ver mi sitio" (`target="_blank"`) sin indicación para lectores de pantalla — se agregó texto
      `sr-only` ("se abre en una pestaña nueva").
    - No corregido, anotado para cuando `/app/bookings` y el resto tengan contenido real: cambiar de
      org desde una sección que no sea el home redirige a `/app` en vez de quedarse en esa sección.
  - `lint`/`typecheck`/`test` (64/64)/`build` en verde. Sin migraciones → sin `supabase test db`.

### [x] SD-107 · feat(ui): dashboard design system
`M` · Depende: — (hacerlo antes o junto con SD-106, que lo usa) · Review: `R`
- **Objetivo**: que el dashboard se vea como un producto profesional y consistente desde la primera pantalla, no
  como un formulario de administración.
- **Alcance**: shadcn/ui sobre Tailwind v4; tokens de diseño en un solo lugar (CSS variables en `app/globals.css`:
  primario, acento, neutros, éxito/alerta/error, radios, sombras, tipografía), de modo que la paleta de Saywa
  Direct se cambie sin tocar componentes; modo claro y oscuro. Componentes base: botones, inputs, select, selector
  de fechas, tablas con estados vacío/cargando/error, tarjetas de métricas, badges de estado (confirmada,
  pendiente, bloqueada), toasts, diálogos de confirmación, sidebar en escritorio y barra inferior en móvil.
  Página interna `/app/ui` (solo en desarrollo) que muestra todos los componentes. Guía breve en `docs/design.md`
  (paleta, tipografía, espaciado, cuándo usar cada componente).
- **Criterios**
  - [x] Cambiar 1–2 variables recolorea todo el dashboard (verificado con una paleta alternativa). Verificado de
        verdad, no solo por construcción: cambié `--primary`/`--accent` a verde temporalmente, reconstruí, y
        confirmé en el CSS compilado que el hex viejo desaparece por completo (0 ocurrencias) y el nuevo aparece
        en las 10 utilidades que usan `var(--primary)` — luego revertí.
  - [x] Contraste de texto AA (WCAG) en modo claro y oscuro. Calculado programáticamente (luminancia relativa
        W3C): los 8 pares principales (texto/fondo, texto sobre `primary`, texto secundario, texto sobre
        `accent`) y los 6 pares de `StatusBadge`/`MetricCard` — los 14, ≥4.5:1 en ambos modos.
  - [x] Las pantallas del dashboard usan solo componentes de `components/ui` (sin estilos sueltos). Auditoría
        con `grep`: cero hex/rgb hardcodeado en `components/ui/*` ni en `app/app/{page,layout,ui/page}.tsx`.
  - [~] Usable a 375 px de ancho. Los patrones responsive están ahí (`hidden md:flex`/`md:hidden`,
        `overflow-x-auto` en la tabla, `truncate` en las etiquetas de la barra inferior) y verificados por
        código, pero **no confirmados visualmente** — no hay navegador/herramienta de captura en este entorno.
        Pendiente de que el usuario lo confirme en DevTools antes de considerarlo cerrado de verdad.
- **Nota de cierre**:
  - **Decisión de arquitectura**: los tokens del dashboard viven en `.dashboard`/`.dashboard.dark` (nunca en
    `:root`), para no colisionar con los tokens del sitio público (mismos nombres semánticos que usa shadcn:
    `--background`, `--primary`, etc., ya en uso por `app/globals.css` desde antes de este ticket).
  - **Modo oscuro sin `next-themes`**: esa librería asume que controla `<html>` globalmente; el modo oscuro
    aquí es solo del dashboard. `next-themes` se instaló solo (dependencia transitiva del wrapper de `sonner`
    de shadcn) — se desinstaló y se editó `components/ui/sonner.tsx` a mano para recibir `theme` por prop.
    Mecanismo real: cookie `dashboard-theme` leída server-side en `app/app/layout.tsx`.
  - **Hallazgo real de `reviewer`, corregido**: `StatusBadge` y el indicador de tendencia de `MetricCard`
    usaban `bg-success/bg-warning/bg-destructive text-white` — un verde/ámbar sólido con texto blanco no pasa
    AA en ninguno de los dos modos (hasta 2.15:1 en oscuro, verificado independientemente). No existe un color
    que sirva a la vez como "fondo sólido con texto blanco" y "texto plano sobre el fondo de página" en ambos
    temas, así que se quitaron `--success`/`--warning` como tokens compartidos y se usan paletas literales de
    Tailwind por contexto (`green-100`/`green-800` + `dark:green-950`/`dark:green-300`, etc.), cada combinación
    verificada por separado — todas ≥4.5:1.
  - **Otros hallazgos de `reviewer`, corregidos**: `aria-current="page"` faltante en el link activo de
    `SidebarNav`/`MobileBottomNav`; cookie de tema sin `Secure` (ahora condicional a `https:`, para no romper
    el dev local sobre `http`); nota añadida en `docs/design.md` aclarando que `cn` viene del paquete npm
    `"cn"`, no de `@/lib/utils` (esta versión del CLI de shadcn no genera ese archivo).
  - Fuera de alcance, anotado para otro ticket: 13 vulnerabilidades de `npm audit` (1 crítica) preexistentes
    en el árbol de dependencias — Next.js 16.2.6 pinneado vs 16.4.2 con fixes, tooling de eslint. Ninguna viene
    de los paquetes añadidos en este ticket (shadcn/Radix/sonner/date-fns/react-day-picker/`cn`).
  - `app/app/page.tsx` (la página protegida mínima de SD-103) se restyled con `Card`/`Button` del sistema
    nuevo — fuera del alcance literal original, pero es la única página real donde un usuario logueado puede
    ver el sistema, así que se incluyó deliberadamente para que no quedara una isla con el estilo viejo.
  - `lint`/`typecheck`/`test` (35/35)/`build` en verde. Sin migraciones → sin `supabase test db`.

### [ ] SD-108 · security(db): field length limits and privilege assertions
`S` · Depende: SD-104 · Review: `R+S`
- **Alcance**: replicar en BD los límites de longitud de zod pendientes de SD-102 y añadir introspección de grants.
- **Criterios**
  - [ ] Escrituras directas que superan los límites se rechazan también sin pasar por la DAL (pgTAP).
  - [ ] `table_privs_are`/`column_privs_are` fijan los privilegios mínimos de las tablas afectadas.

---

## Fase 2 — Contenido, unidades y tarifas (M2)

### [x] SD-201 · feat(dashboard): property settings
`M` · Depende: SD-106 · Review: `R+S`
- **Alcance**: formulario de información, contacto/WhatsApp, dirección y coordenadas, SEO es/en, logo, tema
  (color primario/acento); server actions + zod; `revalidateTag('property:<id>')` al guardar.
- **Criterios**
  - [x] Cambios visibles en el sitio público tras guardar, sin redeploy. Verificado de verdad: guardé un
        meta title nuevo desde el dashboard y `saywa-lodges.localhost:3000/es` lo mostró en el `<title>`
        al instante, sin reiniciar el servidor — la ruta pública ya es 100% dinámica, no hay nada que
        invalidar (ver nota de `revalidateTag` abajo).
  - [x] Validación de errores por campo en la UI. Probado con un `mapsUrl` inválido (`javascript:...`):
        error inline en rojo bajo el campo, sin guardar, sin toast.
  - [x] Staff puede editar; un usuario de otra org no. Lo primero, probado en el navegador con
        `owner@saywalodges.com`. Lo segundo lo garantiza RLS (`properties_update using
        is_member(org_id)`), con test pgTAP real: `supabase/tests/0005_property_settings_isolation.test.sql`
        (ver nota de cierre — `0003_org_isolation.test.sql` no probaba UPDATE sobre `properties`, solo
        sobre `rooms`; corregido tras el hallazgo de `security-reviewer`).
- **Recortes de alcance frente al texto de arriba, documentados antes de implementar (ver también el plan
  aprobado de este ticket)**:
  - **Sin logo todavía.** `storage.objects` no tiene ninguna policy de RLS para `authenticated` — es
    trabajo explícito de SD-202 ("movido desde SD-102"), que además define el prefijo `{org_id}/...` que
    esas policies van a exigir. La única alternativa sería la service-role key en una server action de
    usuario, prohibido por `CLAUDE.md`. `logo_path` ya tiene grant de `update` desde antes de este ticket
    (`20261016230028_row_level_security_policies.sql`), así que el selector de logo se puede sumar a esta
    misma página cuando SD-202 agregue esas policies, sin tocar el resto del formulario.
  - **Sin color primario/acento.** SD-210 es el ticket dedicado a todo el tema (presets, colores,
    tipografía, radio, aviso de contraste) — duplicarlo aquí con una versión reducida no tenía sentido.
    `theme`/`content` no tenían grant de escritura; SD-210 lo añade (migración pendiente de aplicar).
  - **Sin `revalidateTag`.** `app/sites/[host]/[lang]/page.tsx` ya es 100% dinámico (`ƒ`, sin ninguna
    directiva de cache) — no hay nada que invalidar hoy, confirmado arriba con la prueba real. Se agrega
    el día que el sitio público tenga una capa de cache de verdad.
- **Nota de cierre**:
  - **Bug real encontrado probando el flujo en el navegador, no por tipos/build**: al fallar la
    validación de un campo, el formulario perdía los cambios sin guardar de *todos* los demás campos
    también, no solo el inválido — `app/app/site/page.tsx` recarga `initial` fresco de la BD en cada
    render, y Next vuelve a renderizar ese segmento después de que corre la server action, lo que
    reaplica el `defaultValue` original a cada `<input>` no controlado. Arreglado haciendo que
    `updateSettings` devuelva los valores exactamente como se enviaron (`UpdateSettingsState.values`) y
    que `SettingsForm` los prefiera sobre `initial` una vez que hubo al menos un intento de guardado.
    Verificado con eventos de teclado reales (no solo asignar `.value` por JS) antes y después del fix.
  - `lib/dal/property.ts` (nuevo, autenticado) es deliberadamente distinto de `lib/dal/public/property.ts`
    (anon) — mismo patrón de separación ya usado para `lib/dal/organizations.ts`.
  - `components/ui/sonner.tsx#Toaster` se monta ahora en `app/app/layout.tsx` (antes solo se usaba en la
    página de muestra `/app/ui`) — este es el primer ticket del dashboard real que necesita confirmar un
    guardado; queda disponible para cualquier página futura.
  - **Hallazgos de `security-reviewer`, corregidos**:
    - El criterio "un usuario de otra org no puede editar" se daba por cubierto por un test que en
      realidad solo probaba `rooms`, no `properties` (que es justo la tabla que escribe este ticket).
      Migración nueva `20261022060256_property_org_id_unique.sql` (`unique(org_id)` en `properties` — ver
      punto siguiente) + test nuevo `0005_property_settings_isolation.test.sql`, con la aserción real:
      un UPDATE de otra org sobre `properties.name` afecta 0 filas.
    - `updatePropertySettings` reportaba éxito aunque el UPDATE afectara 0 filas (RLS filtrando una
      escritura entre orgs, o una org sin propiedad) — se le agregó `.select("id")` y se verifica
      `data.length === 1`.
    - `properties.org_id` no tenía `unique` — el código de este ticket escribe `where org_id = $1`
      asumiendo una propiedad por org, invariante real hoy pero nunca forzado en la BD. Se agregó el
      constraint (migración de arriba): si alguna vez una org tuviera dos propiedades, este UPDATE
      sobrescribiría ambas con los mismos datos sin avisar.
    - El `refine` de `httpsUrlOrEmpty` (`lib/domain/property-settings.ts`) aceptaba variantes
      (`HTTPS://…`, con espacio inicial) que el parser WHATWG normaliza pero que la CHECK de BD
      (`~ '^https://'`, sensible a mayúsculas) rechaza — guardar fallaría con un error genérico de BD en
      vez de un error de campo. Se agregó `startsWith("https://")` explícito, igual que la CHECK.
  - **Hallazgo crítico de `reviewer`, corregido**: al agregar el chequeo de filas afectadas de arriba, el
    parámetro de `updatePropertySettings` se llamaba `data` igual que la respuesta de Supabase — al
    destructurar solo `{ error }` (sin capturar `data` de la respuesta), `data.length` dentro del `if`
    resolvía al parámetro (sin `.length`), así que en runtime la función devolvía `{ ok: false }`
    *siempre*, aunque el guardado funcionara. `tsc` lo marcaba, pero valía confirmarlo con el flujo real:
    renombrado el parámetro a `settings` y la respuesta a `{ data: updated, error }`, y reverificado
    guardando un cambio real en el navegador antes de cerrar el ticket.
  - **Hallazgos menores de `reviewer`, corregidos**: `role="alert"` en los errores de campo (antes solo se
    anunciaban al tabular hasta el campo); label de `mapsUrl` sin "(opcional)" aunque el esquema sí lo
    permite vacío, igual que `airbnbUrl`; `<Toaster>` duplicado en `/app/ui` (ya lo provee
    `app/app/layout.tsx` para todo el dashboard).
  - `lint`/`typecheck`/`test` (78/78)/`build` en verde. `npx supabase db reset && npx supabase test db`
    en verde (47/47, incluye `0005_property_settings_isolation.test.sql`).

### [x] SD-202 · feat(dashboard): site content and photo manager
`L` · Depende: SD-201 · Review: `R+S`
- **Alcance**: migración `rooms` → `spaces`; CRUD de spaces, amenities y distances con reordenamiento; gestor de fotos
  (hero, galería, por espacio) con validación de tipo/tamaño, rutas nuevas con prefijo `{org_id}/...`, borrado de
  Storage consistente (RPC o compensación). **Incluye lo movido desde SD-102**: políticas de RLS en
  `storage.objects` (insert/update/delete solo si `(storage.foldername(name))[1]::uuid` es una org de la que el
  usuario es miembro; lectura pública sin cambios, el bucket ya es público) y migrar las 27 rutas reales de
  Saywa Lodges al nuevo prefijo — mover los objetos en Storage y actualizar `photos.storage_path`/
  `properties.logo_path` en una sola operación verificada (mismo patrón de script + verificación que
  `scripts/seed-content.mjs` en SD-001), confirmando que cada foto sigue cargando en el sitio después del move.
- **Criterios**
  - [x] Reordenar y guardar persiste el orden en el sitio (RPCs atómicas `reorder_*`; el sitio público es dinámico).
  - [x] Borrar un espacio borra sus fotos de BD y Storage (objetos primero, luego la fila; verificado contra Supabase local).
  - [x] Las fotos de espacios ya son editables (antes no lo eran).
  - [x] Las 27 fotos reales migradas a `{org_id}/...` en producción, según confirmación del usuario
        al iniciar SD-203 (main `6f2e772`). No se repitió la verificación remota en SD-203.
  - [x] Un usuario de otra org no puede subir/borrar en el prefijo de otra (pgTAP `0006` + prueba real con sesiones).
- **Entrega**: dos PRs. PR A (#9): rename `rooms`→`spaces`, bucket y políticas de `storage.objects`, rutas con prefijo
  de org, script de migración de producción, pgTAP `0006`. PR B: RPCs de orden/hero (`0007`), dominio
  `lib/domain/content-manager.ts`, DAL `lib/dal/content.ts` y `lib/dal/photos.ts`, y `/app/site/{spaces,amenities,distances,photos}`
  con logo, foto principal, reorden y borrado confirmado.
- **Nota de cierre**:
  - El borrado de Storage va por compensación en el DAL (sin service-role): subir = objeto y luego fila (si la fila
    falla se borra el objeto); borrar = objeto y luego fila (un fallo se puede reintentar). `storage.remove` devuelve
    éxito aunque RLS omita el objeto, así que se compara cuántos se borraron (hallazgo de review).
  - Borrar la foto principal promueve la siguiente del sitio.
  - Los formularios no se probaron en un navegador (no hay Playwright en el repo); sí las páginas con sesión real y el
    flujo del DAL contra Supabase local.
  - Fuera de alcance / pendiente: dos pestañas moviendo a la vez pueden perder un movimiento (read-modify-write sin
    versión); dos primeras subidas simultáneas podrían dejar dos `hero` (un índice único parcial lo evitaría).
    El script inicial de carga con rutas legacy se retiró en SD-203; el seed vigente es `supabase/seed.sql`.
  - Migraciones y rutas de fotos aplicadas en producción según confirmación del usuario al iniciar SD-203.
    Esta confirmación no sustituye la revisión remota de `get_advisors` pendiente en SD-102.

### [x] SD-203 · chore: remove legacy admin
`S` · Depende: SD-202 · Review: `R+S`
- **Alcance**: eliminar `app/admin`, `app/api/admin/*`, Basic Auth de `proxy.ts`, variables `ADMIN_*`.
- **Criterios**
  - [x] `/admin` → 404; sin referencias a las variables de credenciales de Basic Auth en archivos versionados.
- **Nota de cierre**:
  - Eliminados el panel antiguo, sus tres APIs, validaciones, alias de service-role, helper de errores sin
    consumidores y script inicial de carga. Retirada Basic Auth de `proxy.ts` y su excepción de ESLint;
    se conservan las restricciones de importación del cliente service-role.
  - Los hosts de plataforma usan rutas nativas (incluido 404 para rutas inexistentes); los tenants conservan
    enrutamiento por idioma y host, bloqueo de `/sites/*` directo y aislamiento de rutas de sesión/dashboard.
  - El usuario aceptó retirar temporalmente la edición de `rate_tiers`: los valores publicados siguen
    visibles; el modelo nuevo llega en SD-205/206 y la pantalla de edición en SD-207.
  - `lint`, `typecheck`, 99 tests y `build` en verde. Se regeneraron tipos de rutas con `next typegen`
    para eliminar referencias locales obsoletas; el build necesitó acceso de red para descargar Google Fonts.
  - HTTP contra el servidor de desarrollo local: `/admin` y las tres APIs devuelven 404 en hosts de plataforma,
    incluidas mutaciones; Saywa es/en y demo devuelven 200. Sin sesión, `/app/site` redirige al login;
    con el usuario owner local, las cinco pantallas de `/app/site/*` devuelven 200 con contenido esperado.
    Rutas de dashboard/login en tenant y acceso directo a `/sites/*` devuelven 404.
  - Revisiones `reviewer` y `security-reviewer` aprobadas; corregido un comentario obsoleto en el layout de plataforma.
    Sin cambios de esquema, migraciones ni BD remota; `.env.local` sin modificar.
  - Despliegue: el usuario retira las dos credenciales antiguas de Vercel después de desplegar este PR.
    Push y apertura del PR pendientes de confirmación; el cierre documental no implica merge ni despliegue.

### [x] SD-204 · feat: bookable units
`M` · Depende: SD-106 · Review: `R+S`
- **Alcance**: tabla `units` (kind `entire_place|room`, `max_guests`, `included_guests`, `active`); CRUD en dashboard;
  seed de Saywa (casa entera y/o habitaciones).
- **Criterios**
  - [x] Una propiedad admite múltiples unidades; desactivar una la excluye del inventario público activo.
        `lib/dal/public/units.ts#getActiveUnits` prepara la consulta para el futuro cotizador (SD-402/404);
        aún no hay cotizador en el que comprobar visualmente el selector.
  - [x] pgTAP de aislamiento, permisos y constraints: `0008_units.test.sql` (29 asserts).
- **Nota de cierre**:
  - Tabla `units` separada de los espacios de la galería: nombre, tipo, capacidades, estado y timestamps.
    FK compuesta `(property_id, org_id)`, RLS por operación y permisos por columna impiden cambiar
    identidad/organización/propiedad/timestamps por REST. Anon solo lee unidades activas de propiedades publicadas;
    los miembros administran también las inactivas y las de su propia propiedad no publicada.
  - Dashboard `Sitio → Unidades` (`/app/site/units`): listado, alta, edición, activar/desactivar y borrado confirmado.
    Server actions con sesión y membresía, zod, DAL con filtros por org y comprobación de filas afectadas.
    `ContentForm` admite ahora campos numéricos, reutilizando el patrón de errores y valores preservados.
  - Seed local: Saywa como casa completa para 13 huéspedes (13 incluidos como ejemplo hasta SD-205/207)
    y demo como habitación para 4 (2 incluidos). No se crean unidades ni se fijan precios en producción.
  - Migración nueva `20261022230307_bookable_units.sql`, reconstrucción local y tipos regenerados en
    `lib/database.types.ts` (ubicación vigente del repo). Reversión destructiva documentada en la migración.
  - `lint`, `typecheck`, 113 tests y `build` en verde; `supabase db reset --local` y 108 asserts pgTAP en verde.
    Prueba HTTP real con owner local: listado propio, formularios, creación, rechazo de capacidad inválida,
    edición, activación/desactivación y eliminación; unidad inactiva fuera de inventario público; acceso a
    unidad ajena o ID inválido → 404; página y acción sin sesión → login. Se retiraron los datos temporales.
  - `reviewer`: aprobado; `security-reviewer`: sin hallazgos. La interacción visual y el ancho móvil no se
    verificaron: Computer Use quedó pendiente de permisos del sistema; HTTP no sustituye esa verificación.
  - Sin cambios en BD remota ni `.env.local`. Para desplegar: aplicar primero la migración por el procedimiento
    del proyecto; crear las unidades reales desde el dashboard después del deploy (el seed es solo local).
    Publicación del PR y despliegue pendientes; el marcado del ticket refleja implementación y verificación local.

### [x] SD-205 · feat(db): seasons, unit rates and fees
`M` · Depende: SD-204 · Review: `R+S`
- **Alcance**: `seasons` (rango de fechas, prioridad), `unit_rates` (base o por temporada: `nightly_cents`,
  `weekend_nightly_cents`, `extra_guest_cents`, `min_nights`), `fees` (`per_stay|per_night|per_guest`),
  `currency` en `properties`; `check` constraints (montos ≥ 0, `end_date > start_date`).
- **Criterios**
  - [x] Constraints rechazan datos inválidos (pgTAP).
  - [x] Seed con tarifas de Saywa: referencias existentes USD 220/300 para base/alta y USD 500 por noche
        de feriado confirmado por el propietario. Incluye los 16 feriados nacionales del calendario 2027,
        prioridad 20 sobre 10 de temporada alta; sin puentes ni regionales. Cada fecha cubre su noche `[fecha, fecha+1)`.
        El año del seed, mínimo de 1 noche y extra de 0 siguen siendo ejemplos locales.

- **Avance de implementación**:
  - Migración aditiva `20261023030950_seasons_unit_rates_and_fees.sql`: moneda PEN/USD por propiedad,
    temporadas con fechas finitas `[inicio, fin)` y prioridades, tarifas base/temporada por unidad y cargos
    por estancia/noche/huésped. Sin tarifas nuevas en producción; no reemplaza todavía `rate_tiers`.
  - Importes enteros no negativos en céntimos; fin de semana nullable (usar tarifa normal), mínimo de noches
    positivo. Una base por unidad y una tarifa por unidad/temporada. Solapes entre temporadas de distinta
    prioridad permitidos, empates solapados rechazados. Detalles y cascadas en ADR 0005.
  - RLS por operación y grants por columna; FKs compuestas mantienen org/propiedad/unidad/temporada.
    Índices de exclusión/unicidad incluyen org_id para impedir inferencias de datos privados mediante
    errores distintos antes de validar FKs (hallazgo de revisión corregido y cubierto por regresiones).
  - Tipos regenerados desde Supabase local en `lib/database.types.ts`. Seed de dos organizaciones;
    feriado y cargo de demo expresamente ficticios; Saywa usa el precio de feriado confirmado por el propietario.
  - Verificación: reconstrucción local, 208 asserts pgTAP (100 nuevos), 113 pruebas unitarias, lint,
    typecheck y build en verde. `reviewer` aprobado; `security-reviewer` sin hallazgos tras correcciones.
  - No añade UI ni cotizador: motor en SD-206, editor en SD-207. Sin cambios en BD remota o `.env.local`.
    Precio de feriados confirmado por el usuario al completar el seed. PR y despliegue pendientes;
    el marcado refleja implementación y verificación local. Referencias de calendario en ADR 0005.

### [x] SD-206 · feat(domain): pricing engine
`M` · Depende: — (tipos de SD-205) · Review: `R`
- **Alcance**: `lib/domain/pricing.ts` puro: `quoteStay({ rates, seasons, fees, checkIn, checkOut, guests })` →
  desglose por noche, fees, total, adelanto (`deposit_percent`), errores tipados (mínimo de noches, capacidad).
  Temporada de mayor prioridad gana; fin de semana = noches de viernes y sábado.
- **Criterios**
  - [x] Cobertura ≥ 90 %: motor al 100 % en líneas, sentencias, funciones y ramas.
  - [x] Casos: cruce de temporadas, feriado dentro de temporada, huéspedes extra, mínimo de noches por temporada
        de la noche de llegada, redondeo del adelanto en céntimos.

- **Nota de cierre**:
  - `lib/domain/pricing.ts#quoteStay` puro, sin I/O: DTOs y resultado discriminado con errores tipados,
    validación zod, desglose por noche/cargo, total, adelanto y saldo. Fechas civiles `[entrada, salida)`
    de Lima representadas en UTC para aritmética, sin depender de la zona del equipo ni del día actual.
  - Temporada ganadora por prioridad; si falta su tarifa devuelve error sin sustituir por una inferior.
    Viernes/sábado usan el precio de fin de semana; null hereda el normal y cero es válido. Mínimo de
    noches según llegada; huéspedes extra por noche y cargos por estancia/noche/huésped (una vez por estancia).
  - Aritmética monetaria con BigInt y límites de enteros seguros; redondeo del adelanto al céntimo, mitad
    hacia arriba. `depositPercent` requerido en cada llamada, sin valor comercial fijado para Saywa ni
    persistencia nueva. Límite técnico explícito de 366 noches por llamada. Decisiones en ADR 0006.
  - 65 tests nuevos de precios, 178 totales; lint, typecheck y build en verde. Cobertura V8 del motor:
    94/94 sentencias, 71/71 ramas, 6/6 funciones y 75/75 líneas (100 %). CI ejecuta la suite con cobertura
    y exige 90 % en esas métricas. Dependencia de desarrollo `@vitest/coverage-v8` alineada con Vitest 5.0.3,
    justificada por el criterio de cobertura; informes excluidos de ESLint/Git.
  - `reviewer` aprobado, sin hallazgos.
  - Sin UI, migraciones, cambios de BD ni `.env.local`. La futura acción/route cargará precios y política
    de adelanto del servidor y recalculará; el motor no autoriza ni verifica disponibilidad.
    Publicación y despliegue pendientes; siguiente pantalla y simulador en SD-207.

### [x] SD-207 · feat(dashboard): rates and seasons management
`M` · Depende: SD-205, SD-206 · Review: `R`
- **Alcance**: UI de temporadas y tarifas por unidad; simulador de cotización en vivo usando `quoteStay`.
- **Criterios**
  - [x] El simulador coincide con el cálculo del servidor para las mismas entradas.
- **Nota de cierre**:
  - Dashboard `/app/rates`: listado, alta, edición y borrado confirmado de temporadas, tarifas por unidad
    y cargos. Moneda de la propiedad visible; precio base, viernes/sábado opcional, extra por huésped
    y mínimo de noches. Explica prioridades, fin de temporada excluido y borrado en cascada de sus tarifas.
  - Conversión decimal exacta a céntimos con zod y límites de enteros de Postgres. Errores seguros para
    duplicados y temporadas solapadas de igual prioridad; identidad de unidad inmutable al editar.
  - DAL con sesión, membresía y filtros por org/propiedad en cada operación; relaciones verificadas antes
    de escribir y respaldadas por las FKs existentes. Sin service-role, cambios de esquema ni BD remota.
  - Simulador en vivo: cada acción recarga capacidad, moneda, temporadas, tarifas y cargos guardados y
    llama a `quoteStay` en el servidor. Solo acepta unidad, fechas, huéspedes y porcentaje de prueba;
    no acepta importes de cotización del cliente. El adelanto no persiste una política comercial.
    Desglose por noche/cargo, total, adelanto y saldo; oculta respuestas de escenarios anteriores.
    Se cancela el reset nativo del formulario para conservar los campos tras cada respuesta.
  - Verificación: lint, typecheck, 237 tests (59 nuevos) y build en verde. Motor y validadores al 100 %
    en las cuatro métricas, mínimo 90 % por archivo en CI y `test:pricing`. Build con red para Google Fonts.
  - HTTP local con sesión: CRUD real, fechas inválidas, solapes, duplicados, identidad inmutable,
    rechazo de unidad ajena, páginas de edición ajenas sin formulario, borrados ajenos sin efecto y
    mutaciones anónimas redirigidas al login. Total 53531, adelanto 26766 y saldo 26765 céntimos coinciden
    con una llamada independiente al motor; importes manipulados en el formulario son ignorados.
    Datos temporales eliminados; dashboard y ambos sitios públicos responden correctamente.
  - Chrome local: cálculo automático 27–30/07/2027, 13 huéspedes: USD 1300 (300 + 500 + 500), adelanto
    de prueba al 50 % y saldo de USD 650. Con 14 huéspedes muestra capacidad máxima y conserva el campo;
    al volver a 13 oculta el resultado anterior y recalcula. `reviewer` y `security-reviewer` aprobados.
  - Sin cambios en `.env.local`, migraciones ni producción. Push, PR y despliegue pendientes de confirmación;
    el marcado refleja implementación y verificación local. La sección pública de tarifas sigue usando
    `rate_tiers` hasta SD-208; el simulador no comprueba disponibilidad ni crea reservas.

### [x] SD-208 · feat(site): data-driven rates section and theming
`M` · Depende: SD-207 · Review: `R`
- **Alcance**: sección Tarifas con "desde S/ X" derivado de datos numéricos; eliminar `rate_tiers`; componentes
  públicos movidos a `components/site`; textos de UI genéricos (sin copy de Saywa en `dictionaries/`).
  El tema por tenant (colores, tipografía) se hace en SD-209.
- **Criterios**
  - [x] El tenant `demo` muestra sus propios textos y tarifas.
  - [x] Ningún texto específico de Saywa queda en código.
- **Implementación (local, sin push)**: `lib/domain/public-rates.ts` calcula las tarjetas (tarifa general +
  temporadas vigentes) como el mínimo por noche entre unidades activas; `lib/dal/public/rates.ts` lee con la clave
  anon bajo RLS, por petición y por propiedad (sin caché compartida entre tenants). La moneda sale de
  `properties.currency` (`S/` o `US$`). Sin tarifa para una temporada no se muestra tarjeta; sin ninguna tarifa
  se oculta la sección (el CTA de disponibilidad y el calendario SD-308 se conservan). La barra móvil muestra
  «desde X». El diccionario ya era genérico desde SD-209 parte 1.
- **Limpieza futura (requiere autorización explícita del dueño)**: la tabla `rate_tiers` sigue existiendo y el
  seed la rellena, pero nada la lee. Eliminarla exige una migración destructiva (borra datos publicados);
  no se hizo. Al autorizarla: `drop table rate_tiers` en una migración, quitar sus filas del seed,
  políticas/tests pgTAP (`0001_rls_enabled`, `0003_org_isolation`) y regenerar `lib/database.types.ts`.
- **Evidencia de aceptación (HTTP)**: `scripts/test-public-rates-http.mjs`, solo lectura, contra Supabase LOCAL
  sembrado (puerto 3208, hosts `saywa-lodges.localhost` y `demo.localhost`, es/en). Comprueba titular y lema de
  cada tenant, moneda (`US$` Saywa, `S/` demo), tarjeta base (`US$ 220` / `S/ 100`), temporadas del seed
  (`US$ 300`, 16 feriados a `US$ 500`; `S/ 150`) y que ningún precio, moneda o temporada cruce de un tenant a otro.
  Integrado en el job `db` de CI (build con el entorno del stack local). **Pendiente hasta que CI lo ejecute en
  verde**: en la sesión de desarrollo Docker no respondía, así que no se corrió contra una BD local y no se
  afirma resultado HTTP; solo hay `node --check`, lint, typecheck, test y build.

### [x] SD-209 · feat(site): customizable public site template
`L` · Depende: SD-201, SD-208 · Review: `R+S`
- **Objetivo**: que el sitio de cada alojamiento se vea profesional, con la marca de cada dueño, y convierta
  visitas en consultas y reservas.
- **Alcance**: rediseño de la plantilla pública (`components/site`): hero con CTA de reserva y WhatsApp, galería,
  espacios, amenities, tarifas, ubicación, reseñas, FAQ y contacto; mobile-first. Tema por tenant en
  `properties.theme` (jsonb validado con zod): color primario, acento, fondo, 3–4 pares tipográficos predefinidos y
  radio de bordes; 4–6 paletas predefinidas más color personalizado. Editor en el dashboard (Sitio → Apariencia)
  con vista previa en vivo y advertencia si el contraste no cumple AA. Los valores se inyectan como CSS variables
  en el layout del sitio; no se acepta CSS arbitrario del usuario.
- **Criterios**
  - [ ] `saywa-lodges` y `demo` se ven con marcas distintas solo cambiando el tema, sin código.
  - [ ] Un color con contraste insuficiente muestra advertencia y el CTA sigue siendo legible.
  - [ ] El tema solo acepta valores validados (hex, presets); intentar inyectar CSS falla (test).
  - [x] Lighthouse móvil ≥ 90 en rendimiento y accesibilidad (CI: Saywa 93/96, demo 100/93).
- **Parte 1 (hecha, adelantada a pedido)**: plantilla nueva en `components/site/*` (hero editorial con barra de
  datos, intro + amenities, galería bento con visor `<dialog>`, espacios en tarjetas, tarifas + CTA de
  disponibilidad, ubicación, FAQ `<details>`, contacto, footer y barra CTA fija en móvil). Migración
  `properties.theme`/`properties.content` (jsonb, sin grant de escritura todavía). Lógica en
  `lib/domain/site-theme.ts` (5 presets, contraste WCAG, `themeToCssVars`) y `lib/domain/site-content.ts`.
  `dictionaries/` quedó solo con etiquetas genéricas. Fotos locales con `npm run db:seed-storage`.
  Cubre los criterios 1 y 3 y la parte de "CTA legible" del 2 (`foregroundFor`). El aviso de contraste en el
  editor, las reseñas y Lighthouse quedan para SD-210.
- **Parte 2 (fusionada con SD-209)**: `deriveTints`/`mixHex` en `lib/domain/site-theme.ts`
  calculan `--site-muted/surface/line` en el servidor (antes `color-mix` en CSS, sin validar): el texto atenuado
  cae a `fg` completo si no llega a AA sobre fondo y superficie, y la superficie cae al fondo si aun así no
  alcanza (caso real hallado por test en grises medios). Enlace «saltar al contenido» (`skipToContent`,
  es/en) y `<main id="main">`. Tests Vitest: hex personalizado (válidos/inválidos), lista cerrada de
  variables CSS ante intentos de inyección (incl. `__proto__`), contraste AA de botones, texto y tintes sobre
  una malla de fondos, y marcas distintas `andino` (Saywa) / `costa` (demo) solo por tema. Smoke HTTP por
  tenant `scripts/test-site-theme-http.mjs` (variables del tema, `theme-color`, skip link, barra CTA móvil,
  sin colores del otro tenant), añadido al job `db` de CI.
  - **Reseñas: no implementadas.** No existe tabla ni fuente de datos de reseñas verificables; no se inventan
    testimonios. Requiere un ticket propio (modelo de datos + moderación).
  - **Editor/aviso de contraste**: sigue siendo SD-210 (no duplicado).
  - **Lighthouse móvil ≥ 90: cumplido en CI** (`scripts/lighthouse-mobile.mjs`): Saywa 93/96, demo 100/93.
  - **Verificado**: `npm run lint`, `typecheck`, `test` (48 archivos, 743 tests) y `build` en verde. El smoke
    HTTP solo pasó `node --check`; su ejecución real queda a cargo de CI.

### [~] SD-210 · feat(dashboard): site appearance editor
`M` · Depende: SD-106, SD-201, SD-209 (parte 1) · Review: `R+S`
- **Alcance**: "Sitio → Apariencia" en el dashboard: elegir preset, colores, par tipográfico y radio, con vista
  previa en vivo y aviso de contraste (`contrastWarnings`); editar `properties.content` (textos y FAQ por idioma).
  Server action + zod con los mismos schemas de `lib/domain`; ampliar el grant de `update` de `authenticated`
  a `theme`/`content`. Sección de reseñas cuando haya fuente de datos.
- **Criterios**
  - [x] Un color con contraste insuficiente muestra advertencia antes de guardar (`contrastWarnings` en vivo
    en el editor; no bloquea el guardado). Verificado por tipos/build y tests de dominio; **no probado aún en
    navegador** (ver nota).
  - [x] Un miembro de otra org no puede editar el tema (`0021_site_appearance_isolation`; job `db` verde en PR #41).
  - [ ] Lighthouse móvil ≥ 90 en rendimiento y accesibilidad (medido en un deploy de preview). **Sin medir**:
    se sigue verificando con `scripts/lighthouse-mobile.mjs` en CI; este ticket no declara puntajes.
- **Hecho**: editor `/app/site/appearance`, validación compartida de tema/contenido es/en y vista previa sin CSS libre (PR #41).
  La org sale de `requireActiveOrg`; DAL y RLS acotan la escritura. El tema guarda solo diferencias respecto del preset.
  Migración aditiva `20261030211752_site_appearance_write_grant.sql`; tests de dominio y pgTAP en CI verde.
  Reseñas siguen sin fuente de datos: no se inventan testimonios.
- **Pendiente**: comprobar la advertencia en navegador y medir Lighthouse móvil ≥ 90 en rendimiento y accesibilidad en preview.
  Los resultados de CI sobre tenants sembrados no sustituyen esa medición. Despliegue de BD por el workflow con aprobación.

### [x] SD-211 · feat(site): units showcase on the public site
`L` · Depende: SD-204, SD-209 · Review: `R+S`
- **Problema**: las unidades creadas en el panel no aparecen en la web; los espacios y fotos son de toda la propiedad.
- **Alcance**:
  - Unidad: tipo visible (casa, departamento, villa completa, habitación), descripción es/en, dormitorios, camas,
    baños, foto de portada y orden.
  - Cada espacio/foto pertenece a una unidad o queda como **área común** (sin unidad); un área común se muestra una
    sola vez y se enlaza desde todas las unidades.
  - Web: sección «Casas disponibles» / «Departamentos disponibles» (título según el tipo) con una tarjeta por unidad
    (foto, huéspedes, dormitorios, camas, baños, precio «desde») y página por unidad con galería, espacios, precio,
    calendario propio y botón de cotizar con la unidad ya elegida. Con una sola unidad la web queda como hoy.
  - SEO: URL, metadatos y datos estructurados por unidad.
- **Criterios**
  - [x] Crear, desactivar o reordenar una unidad en el panel cambia la web sin tocar código.
  - [x] Una unidad inactiva o de una propiedad no publicada no es legible por `anon` (pgTAP).
  - [x] El precio «desde» lo calcula el servidor con `lib/domain/pricing.ts`.

### [x] SD-212 · feat(db): combined units (whole villa = house A + house B)
`M` · Depende: SD-211, SD-301 · Review: `R+S`
- **Problema**: hoy cada unidad tiene su calendario. Con «Casa 1», «Casa 2» y «Villa completa» como tres unidades,
  reservar la villa no bloquea las casas: es una doble reserva que el constraint actual no ve.
- **Alcance**: una unidad puede componerse de otras; un bloqueo en la unidad compuesta crea bloqueos en sus
  componentes y un bloqueo en un componente bloquea la compuesta, en la misma transacción y bajo el constraint de
  `calendar_blocks` (ADR 0003). Aplica a reservas, bloqueos manuales e iCal. ADR nuevo.
- **Criterios**
  - [x] Reservar la villa impide reservar cualquiera de sus casas esas fechas, y al revés, también en concurrencia (pgTAP).
  - [x] Cancelar libera exactamente los bloqueos que creó.

### [x] SD-213 · feat(site): special dates (New Year, Easter, holidays)
`M` · Depende: SD-211, SD-421 (precio por rango) · Review: `R+S`
- **Alcance**: una temporada puede marcarse como **fecha especial** con nombre público es/en, noches mínimas y,
  opcionalmente, precio de paquete por la estancia completa. La web muestra «Fechas especiales» con cada fecha, la
  disponibilidad por unidad, el precio y un botón que abre el cotizador con las fechas puestas. El calendario
  público resalta esos días.
- **Criterios**
  - [x] El precio mostrado es el mismo que cobra el cotizador (un solo cálculo, en el servidor).
  - [x] Una fecha especial pasada deja de mostrarse sola.

### [ ] SD-214 · feat: several locations per installation
`L` · Depende: SD-211 · Review: `R+S` · **Más adelante**
- **Alcance**: administradores con departamentos en distintas direcciones: ubicación por unidad, filtro por zona y
  mapa en la web. Se define cuando haya un cliente que lo pida.

---

## Fase 3 — Calendario e iCal (M3)

### [x] SD-301 · feat(db): calendar blocks with overlap exclusion
`M` · Depende: SD-204 · Review: `R+S`
- **Alcance**: `btree_gist`; `calendar_blocks (unit_id, period daterange, source booking|ical|manual, booking_id,
  feed_id, external_uid, expires_at)` con `EXCLUDE USING gist (unit_id WITH =, period WITH &&)`; RPCs para bloqueos
  manuales. ADR 0003.
- **Criterios**
  - [x] pgTAP: dos bloques solapados en la misma unidad fallan; check-out = check-in de otro no es solape.
  - [x] pgTAP: dos transacciones concurrentes por las mismas fechas → solo una gana.
- **Avance**: migración `20261028132649_calendar_blocks.sql`.
  - Tabla con `org_id`, `property_id` y `unit_id` coherentes por FK compuestas a `units` (`(unit_id, org_id)` y
    `(unit_id, property_id)`); `period` solo `[)` acotado y no vacío; `check` de coherencia por origen (`booking` exige
    `booking_id`; `ical` exige `feed_id` + `external_uid`; `manual` ninguno; solo `booking` puede tener `expires_at`);
    `note` ≤ 500 (nota de los bloqueos manuales, que pide SD-303). Índice único parcial `(feed_id, external_uid)` para el
    upsert de SD-305. `booking_id` y `feed_id` son `uuid` sin FK: `bookings` (SD-401) e `ical_feeds` (SD-304) no existen
    aún; esos tickets añaden la FK.
  - Acceso: los miembros solo **leen** (RLS `is_member`); `anon` no accede (la disponibilidad pública la resolverá otro
    ticket sin exponer notas). No hay grants de escritura: los bloqueos manuales se crean y borran con
    `create_manual_calendar_block` / `delete_manual_calendar_block` (rechazan fechas infinitas, también el `check` de la tabla; el tope de noches queda a decidir en SD-303; `security definer`, `search_path = ''`, exigen
    membresía y que la unidad/bloque pertenezca a la org indicada; `anon` sin `execute`). El borrado solo alcanza bloques
    `manual`. Los solapes **no** se pre-validan: el constraint lanza `23P01` y la capa que llame lo traduce (SD-303). Los
    demás errores: `42501` (sin permiso / no existe en esa org), `22023` (fechas o nota inválidas).
  - Sin seed: no hay dato local que lo justifique y los tests crean los suyos. Un hold vencido sigue ocupando fechas
    hasta que lo libere el cron / `create_booking_from_quote` (SD-401), como dice el ADR 0003.
  - Tests: `0013_calendar_blocks.test.sql` (80 aserciones) y
    `supabase/tests-concurrency/0014_calendar_blocks_concurrency.test.sql` (21 aserciones).
    El segundo se ejecuta con `python3 scripts/test-calendar-concurrency.py`, paso obligatorio añadido al job `db`
    después de `supabase test db`. El controlador usa `supabase_admin` por socket Unix dentro del contenedor local;
    los dos workers cambian a `authenticated` y usan el JWT del fixture para llamar a los RPCs.
    No requiere contraseñas, TCP, grants adicionales ni dependencias Python externas.
  - Concurrencia: A retiene fechas sin commit; B intenta solaparlas y `pg_blocking_pids` confirma que espera
    **específicamente a A**. Commit de A → B falla con `23P01`; rollback de A → B gana; adyacencia → ambos ganan.
    También cubre una carrera sin ganador prefijado y un cambio privilegiado concurrente de `manual` a `booking`:
    el borrado bloquea la fila con `FOR UPDATE` antes de validar su origen y rechaza borrar la reserva.
    Hay timeouts de consulta, transacción inactiva y proceso; el runner valida el plan TAP completo y limpia
    fixtures/extensiones incluso ante errores SQL. Solo termina sesiones etiquetadas con el ID de su ejecución.
    Ejecutar secuencialmente sobre la BD local; no ejercita el pooler. Un corte forzoso del runner/servidor puede
    requerir `supabase db reset`; nunca ejecutar estas pruebas contra una BD remota.
  - Evidencia independiente (2026-10-28): `db reset` OK; `test db` **13 archivos / 424 aserciones**;
    concurrencia **5 ejecuciones consecutivas × 21 aserciones**, todas OK. Mutaciones locales: retirar `FOR UPDATE`
    hace fallar 3 aserciones; retirar la exclusión hace fallar 7; ambas protecciones restauradas.
    Error SQL inyectado después de commits: limpieza deja cero fixtures, extensiones de prueba y sesiones propias.
    Tipos regenerados y equivalencia comprobada con TypeScript. `npm ci`, `lint`, `typecheck`,
    `test -- --coverage` (**411 tests**) y `build` OK con **Node 24.22.1** en copia sin `.env*` y placeholders de CI.
  - **Cierre técnico y revisión R+S completados**: Codex realizó la revisión independiente de la implementación
    de Claude Code, documentada en [docs/reviews/SD-301.md](reviews/SD-301.md), sin hallazgos críticos o importantes
    abiertos. El usuario confirmó que esta revisión cubre R+S y no requiere subagentes anidados; el fallo al
    iniciarlos no bloquea el ticket. Listo para commit y PR con las verificaciones locales registradas.
    No se ejecutó GitHub Actions ni se hizo commit/push/PR/merge. El CI remoto verde se exige para el último
    commit del PR antes del merge; no es requisito previo para abrirlo.
  - Antes de habilitar booking/iCal: SD-304/401 deben añadir FKs **compuestas** que aten feed/booking a su unidad
    y org (una FK por ID solamente no basta); SD-401 debe restringir el borrado de unidades, que hoy cascadea a sus
    bloques. SD-305 debe repetir `where feed_id is not null` en `ON CONFLICT` (índice parcial).


### [x] SD-302 · feat(domain): availability helpers
`S` · Depende: — · Review: `R`
- **Alcance**: `lib/domain/availability.ts` y `dates.ts`: noches entre fechas, rangos `[)`, días bloqueados de un mes,
  "hoy" en `America/Lima`.
- **Criterios**
  - [x] Tests con cambio de mes/año y reloj fijado.
  - [x] Fechas estrictas: `2027-02-29`, `2027-13-01`, `2027-1-1`, `0000-01-01` y timestamps (`…T00:00:00Z`) se
    rechazan con error tipado; nada se normaliza ni se trunca.
  - [x] Rango `[start, end)`: cero noches (`EMPTY_RANGE`) e invertido (`INVERTED_RANGE`) son inválidos, igual que
    el `check` de `calendar_blocks`; check-out = check-in de otro no es solape (sí adyacencia).
  - [x] `blockedDatesInMonth`: recorta al mes, ordena y deduplica rangos solapados/duplicados/adyacentes; el día de
    check-out no cuenta como ocupado; un rango inválido lanza en vez de omitirse.
  - [x] "Hoy" en Lima independiente de la TZ del equipo (tests con `TZ` = UTC, Lima, Auckland, Tokio, Nueva York,
    Kiritimati) y del reloj real (`vi.setSystemTime` alrededor de medianoche UTC/Lima).
- **Avance**
  - `dates.ts`: aritmética sobre conteo de días del calendario gregoriano proléptico (sin `Date`, sin offset del
    host; evita el remapeo de años 0–99 de `Date.UTC`). Errores con `DateError.code`
    (`INVALID_FORMAT | INVALID_DATE | INVALID_MONTH | INVALID_INTEGER | OUT_OF_RANGE | INVALID_CLOCK`). Variante sin
    excepción para input no confiable: `parseIsoDate`. Rango soportado 0001-01-01..9999-12-31.
    `todayInLima(now = new Date())` usa `Intl.DateTimeFormat` con `timeZone: "America/Lima"`, calendario y números
    fijos y era explícita; el instante se puede inyectar y, si se omite, lee el reloj una vez.
    `monthBounds("9999-12")` devuelve `endExclusive: null` porque el siguiente día está fuera del dominio;
    clipping y días bloqueados funcionan también en ese mes. Los extremos de los rangos siguen siendo fechas
    válidas: no se representa una noche ocupada el 9999-12-31 con un checkout en el año 10000.
  - `availability.ts`: `dateRange`/`parseDateRange`, `nightsBetween`, `rangeContains`, `rangesOverlap`,
    `rangesAdjacent`, `clipRangeToMonth`, `blockedDatesInMonth` (devuelve fechas ISO). No reimplementa la doble
    reserva: eso sigue siendo del exclusion constraint.
  - Fuera de alcance, sin tocar: pricing, finanzas, reportes/exportación y sus validadores conservan sus helpers
    propios (`parseDate`, `nightsBetween`, `addDays`, meses y `todayInLima` con offset fijo -5). Propuesta de ticket: migrarlos a `dates.ts`
    y eliminar la duplicación. Sin UI, DAL ni SD-303; sin dependencias nuevas (no se usó `date-fns`).
  - Revisión independiente de Codex (2026-10-28), correcciones y evidencia: [SD-302](reviews/SD-302.md).
    `lint`, `typecheck`, `build` con placeholders y suite completa OK: **28 archivos / 518 tests** en cada una
    de seis TZ. `test:pricing`: **7 archivos / 299 tests**, umbrales originales ≥90 % por archivo intactos.
    `dates.ts`: 100 % en las cuatro métricas; `availability.ts`: 97.61 % sentencias, 95.83 % ramas,
    100 % funciones, 97.14 % líneas (queda el relanzamiento defensivo de errores ajenos al dominio).
    Referencia UTC independiente: **3.652.059 fechas** verificadas en todo 0001–9999.
  - Listo para continuar el flujo del ticket; sin commit, push, PR ni merge por instrucción del dueño.


### [x] SD-303 · feat(dashboard): unit calendar
`L` · Depende: SD-301, SD-302 · Review: `R`
- **Alcance**: vista mensual por unidad (y vista compacta de todas), color por origen (directa, Airbnb, Booking,
  manual); crear/eliminar bloqueos manuales con nota.
- **Criterios**
  - [x] Intentar bloquear fechas ocupadas muestra un error claro (del constraint, no de validación previa).
  - [x] Usable en móvil.
- **Evidencia local (2026-10-29, sin commit/PR/deploy)**:
  - Calendario autenticado en `/app/calendar`: navegación mensual, selector de unidad, grilla mensual lunes–domingo,
    resumen compacto de todas las unidades (incluidas inactivas), lista de bloques y estados vacíos/error.
    DAL con `requireActiveOrg`, cliente de sesión y filtros `org_id`/`property_id`; rangos intersectados por mes,
    paginación explícita de 1000 filas y DTO sin identificadores de reservas/feeds ni notas de fuentes no manuales.
  - Actions con zod y RPCs de SD-301. Rangos `[inicio, salida)`, nota opcional ≤500 caracteres y hasta 366 noches
    por bloqueo; confirmación al crear y eliminar. Sin consultar solapes antes de escribir: sólo `23P01` se
    traduce a «Estas fechas ya están ocupadas. Elige otro rango.»; otros errores se registran en servidor y
    reciben respuesta segura. No se agregaron dependencias ni migraciones.
  - Colores + letras + nombres accesibles para las fuentes. SD-301 sólo guarda `booking|ical|manual` y no hay
    metadatos de canal: `booking` se presenta como Directa y `ical` como «canal sin identificar»; Airbnb/Booking
    tienen leyenda diferenciada, sin deducir canales de notas/UUIDs ni crear reservas/feeds ficticios.
  - `npm ci`, lint, typecheck, 550 tests Vitest (32 nuevos de dominio/DAL/actions), build; Supabase local:
    `db reset` y `test db` verdes (13 archivos, 424 aserciones, incluidas las 80 de SD-301).
  - `node scripts/test-calendar-http.mjs`: nueve grupos de comprobaciones HTTP contra build local y sesión
    del seed; creación/borrado persistidos, constraint de solape, adyacencia aceptada, notas escapadas,
    unidad ajena y acceso anónimo rechazados, validación y borrado repetido seguros. Limpia sus propios fixtures.
  - Chrome local: vista compacta y mensual en emulación iPhone SE (375 px), etiquetas accesibles por fecha;
    creación con nota/confirmación, mensaje de solape y eliminación confirmada comprobados desde UI.
    Se corrigió selector obsoleto al navegar a una unidad (formulario con key por mes/unidad).
  - Revisiones independientes de corrección y seguridad sin hallazgos pendientes: [SD-303](reviews/SD-303.md).
    No se accedió a producción/remoto ni `.env.local`; fuera de alcance SD-304/305/401.

### [x] SD-304 · feat(ical): per-channel calendar export
`M` · Depende: SD-301 · Review: `R+S`
- **Alcance**: `ical_feeds` (unit, channel, `import_url`, `export_token`); route `/api/ical/[token]` que genera `.ics`
  con todos los bloques excepto los importados del mismo canal; tokens aleatorios, regenerables.
- **Criterios**
  - [~] El `.ics` cumple RFC 5545 (CRLF, plegado a 75 octetos, UID/DTSTAMP/DTSTART/DTEND por fecha, tests); falta importarlo en Google Calendar a mano.
  - [x] Token inválido → 404; el `.ics` no contiene datos personales del huésped.
- **Avance**: migración `ical_feeds` (una fila por casa y canal; `export_token` de 244 bits aleatorios, único; `import_url` solo https, que usará SD-305) con
  RLS **solo del dueño** (el token es un secreto), grants por columna (el token solo cambia con `regenerate_ical_token`), y la FK compuesta
  `calendar_blocks (feed_id, unit_id) → ical_feeds (id, unit_id)` que SD-301 dejó pendiente (un bloque nunca apunta a un feed de otra casa u org) (borrar un feed borra lo que importó; `0013_calendar_blocks.test.sql` ahora crea feeds reales).
  `get_ical_export(token)` (SECURITY DEFINER, `search_path` vacío, ejecutable por `anon`) devuelve `null` para un token desconocido o mal formado y, si no, solo
  id y fechas de los bloques de la casa (que terminan hace menos de 30 días) **menos los importados del mismo canal** (incluye reservas directas, holds sin liberar, bloqueos manuales y otros canales).
  Ruta `GET /api/ical/[token]` (`text/calendar`, `no-store`, 404 vacío igual para token inválido o regenerado, eventos "Reservado" sin datos personales)
  y pantalla del dueño `/app/calendar/feeds` (crear enlace por casa y canal, copiar, regenerar, eliminar). Generador puro `lib/ical/export.ts` (cobertura ≥ 90 % exigida).
  Sin límite de peticiones todavía: lo cubre SD-409. La URL se muestra con el host del panel (un host de plataforma, donde `/api/*` se sirve tal cual).

### [x] SD-305 · feat(ical): feed import and sync engine
`L` · Depende: SD-304 · Review: `R+S`
- **Alcance**: `lib/ical/import.ts`: HTTPS con allowlist exacta Airbnb/Booking/Vrbo, DNS/IP pública
  fijada a la conexión TLS, redirecciones revalidadas (máximo tres), deadline total de 10 s y cuerpo de 1 MiB;
  parseo con `node-ical`; sincronización transaccional por `(feed_id, external_uid)`, eliminación de eventos
  desaparecidos y `sync_conflicts`; gestión de URL, último sync/error y «Sincronizar ahora» solo del dueño.
- **Criterios**
  - [x] Fixtures de exportaciones reales públicas de Airbnb y Booking, anonimizadas; procedencia en
    `lib/ical/fixtures/README.md`. Sin cuentas OTA ni llamadas a calendarios privados.
  - [x] URL privada/localhost/host fuera de allowlist, DNS privado/mixto y redirección insegura rechazados.
  - [x] Conflicto con reserva directa registrado y visible en dashboard (pgTAP y smoke HTTP con sesión local real).
- **Implementación y evidencia local (2026-10-29)**:
  - Migración `20261029120000_ical_sync.sql`: conflictos con FK compuesta feed/org y RLS del dueño,
    RPCs de sesión sin service-role en acciones, permisos por columna y lease de 2 minutos con bloqueo
    de fila. Un segundo sync espera al primero y no obtiene lease mientras está activo; cambiar URL
    invalida completaciones anteriores. Fallar descarga/parseo conserva bloques y conflictos previos.
  - Snapshots completos de hasta 2000 eventos; fechas estrictas `[)` y UID SHA-256 (sin nombres, teléfonos,
    descripciones ni URL del huésped en BD/logs). Recurrencias, timestamps, UID duplicados y calendarios
    truncados se rechazan completos. Calendario válido vacío elimina solo eventos de ese feed.
    Se retiran rangos obsoletos antes de aplicar cambios para permitir movimientos/intercambios de fechas;
    el exclusion constraint sigue siendo la autoridad ante reservas, manuales y otros feeds.
  - Dependencia de producción `node-ical@0.27.3` fijada (Node >=22, compatible con el proyecto >=24),
    necesaria para interpretar ICS de los canales; no se usa su fetch. Tipos regenerados con CLI local,
    conservando el formato previo fuera de las adiciones.
  - pgTAP: 16 archivos / 539 aserciones (51 nuevas); pruebas de sesión/RLS, idempotencia, desapariciones,
    conflictos directos/manuales/otro feed, reintentos, intercambio de rangos, lease, URL cambiada y errores.
    Concurrencia real: `python3 scripts/test-calendar-concurrency.py` (21 aserciones) y
    `python3 scripts/test-ical-concurrency.py` (10): el sync espera a una reserva directa sin commit y,
    tras su commit, conserva únicamente la reserva y registra el conflicto. Ejecutar secuencialmente
    sobre Supabase local; ambos runners limpian sus fixtures incluso ante errores.
    Una ejecución de la carrera sin ganador prefijado de SD-301 produjo el abort seguro `40P01`
    de PostgreSQL: se corrigió ese test para admitirlo junto a `23P01`, conservando las aserciones
    de un solo ganador y una sola fila. Las carreras con ganador prefijado siguen exigiendo `23P01`.
  - Suite completa: 40 archivos / 665 tests; parser repetido con TZ UTC, Lima, Auckland y Apia. Se corrigió
    el desfase de VALUE=DATE en zonas positivas: se conservan las fechas civiles originales
    validadas, incluso en fechas que una TZ del host omite. Importador: cobertura 94.65 % sentencias /
    91.42 % ramas / 100 % funciones / 97.67 % líneas. `test:pricing`:
    321 tests y cobertura 99.74 % sentencias / 98.12 % ramas / 100 % funciones / 99.84 % líneas;
    umbrales originales intactos. `npm ci`, lint, typecheck, build y `supabase db reset` locales OK.
  - Cierre HTTP: `node scripts/test-ical-http.mjs` OK con build y sesiones Supabase locales reales de dueño,
    staff y dueño de otra org. Comprueba dashboard, configuración, sync repetido con IDs estables, conflicto
    directo visible, desaparición de eventos/conflictos, eliminación del feed por acción HTTP, preservación
    de otro feed/reserva directa, errores seguros e aislamiento RLS/acciones entre orgs y frente a anónimo.
    HTTPS OTA se sustituye por fixtures solo en el proceso de prueba; no prueba conectividad con cuentas OTA
    ni interacción visual en navegador. El 404 era `ROOT_DOMAIN=saywa.test` con requests a `localhost:3000`:
    se corrigió el host del runner, sin cambiar proxy/auth. El runner usa `ROOT_DOMAIN`, la variable que
    valida `lib/env.ts`; `PLATFORM_HOSTS` no existe. El smoke exige redirect de anónimo en el host de
    plataforma y 404 en host de tenant mediante HTTP crudo (Node fetch puede sustituir el header Host).
    También se corrigió el fixture de 302 para asignar status/Location antes del callback.
    El cambio de CI es mínimo: añade solo `python3 scripts/test-ical-concurrency.py` al job de BD,
    reutilizando el Supabase local ya iniciado, sin dependencias ni credenciales nuevas.
  - Gates reejecutados en esta continuación: `npm run lint`, `npm run typecheck`,
    `npm run test -- --coverage` OK (40 archivos / 665 tests;
    cobertura del scope configurado 99.74 % sentencias / 98.12 % ramas / 100 % funciones / 99.84 % líneas).
    `npm run build` con variables Supabase locales y `ROOT_DOMAIN=localhost:3000`,
    `npx supabase db reset --local`, `npx supabase test db` (16 archivos / 539 aserciones), ambos runners
    de concurrencia (21 + 10 aserciones) y `node scripts/test-ical-http.mjs`: todos OK.
    Tipos regenerados con `npx supabase gen types typescript --local` y comparados mediante
    asignabilidad TypeScript bidireccional: coinciden, conservando el formato del archivo existente.
    Revisión focalizada del diff completo
    por agente principal, reviewer y security-reviewer: sin hallazgos importantes pendientes en SSRF/DNS,
    redirecciones, RLS/multi-tenant, concurrencia e idempotencia.
    `git diff --check` y `git diff --cached --check` OK; `.gitattributes` conserva CRLF de los fixtures
    RFC 5545 y reconoce CR como final de línea solo en esos archivos.
    Sin producción, Supabase remoto, `.env.local`, push ni PR.
  - Producción: aplicar la migración antes de desplegar este código (tarea del dueño). Sin cron ni alertas:
    corresponden a SD-307. La allowlist es explícita; hosts regionales no enumerados se rechazan.

### [ ] SD-306 · chore(email): transactional email infrastructure
`S` · Depende: SD-103 · Review: `R+S`
- **Alcance**: Resend (dominio verificado), `lib/email/` con plantillas React Email es/en, envío desde servidor,
  sin PII en logs.
- **Criterios**
  - [ ] Email de prueba enviado en entorno de preview. **PENDIENTE (bloqueado por el dueño)**: requiere dominio
        verificado en Resend y una API key, que el agente no tiene ni debe usar. Sin evidencia de envío real todavía.
- **Estado (implementado en rama `feat/SD-306-email-infrastructure`, sin push ni PR)**:
  - `lib/email/`: `config.ts` (config perezosa y fail-closed; no está en `lib/env.ts` para no romper build/previews sin key),
    `content.ts` (plantillas = función pura `(lang, props) → contenido`, props validadas con zod, texto saneado),
    `messages.ts` (copy es/en), `layout.tsx` (HTML con tablas e estilos inline; React escapa todo), `render.tsx`
    (HTML + texto plano), `send.ts` (`sendEmail`, nunca lanza; devuelve `{ok,id,simulated}` o `{ok:false,reason}`).
  - **Sin dependencias nuevas**: Resend se llama por `fetch` a su API REST (con `Idempotency-Key`), y las plantillas son
    componentes React renderizados con `react-dom/server.edge` (ya incluido con React; `react-dom/server` lo bloquea Next
    en el grafo del servidor). **Desviación del alcance**: no se usa `@react-email/components` (1.0.12 en npm,
    peer `react ^18 || ^19`, compatible). Se reintentó `npm install @react-email/components@^1.0.12` el 2026-10-30 y el
    permiso de Bash para instalar no fue concedido en la sesión, por lo que no se modificó `package.json`/lockfile.
    Migrar es instalarlo y cambiar `layout.tsx` por sus componentes (`Html`, `Body`, `Container`, `Button`…) sin tocar
    `content.ts`/`send.ts`; `render.test.ts` cubre escape, `lang` y subject.
  - Seguridad: sin key fuera de producción → **simulación** (renderiza y registra, no entrega); en producción sin key, con
    `EMAIL_MODE=simulate` o remitente inválido → `not_configured`. Fuera de producción solo se entrega a
    `EMAIL_ALLOWED_RECIPIENTS` (lista vacía = nadie). Remitente validado (sin CR/LF). Logs con campos cerrados: nunca
    destinatario, asunto, cuerpo, props, key ni texto de error del proveedor.
  - Reintentos: 3 intentos con backoff 300/600 ms ante red, timeout (10 s), 429, 5xx y 409 `concurrent_idempotent_requests`;
    misma `Idempotency-Key` en todos los intentos; un 2xx nunca se reintenta; 4xx → `rejected`.
  - `POST /api/email/test` (humo para el dueño): 404 salvo fuera de producción y con `EMAIL_TEST_SECRET` (≥ 16 car.);
    Bearer comparado en tiempo constante; destinatario sujeto a la allow-list.
  - Tests (Vitest, deterministas, sin red): config, idiomas es/en, escapado, control chars, PII en logs, reintentos,
    idempotencia, ruta de prueba.
  - **Pasos del dueño para cerrar el criterio** (el agente no los hace):
    1. En Resend: verificar un dominio/subdominio (SPF + DKIM en el DNS) y crear una API key de envío.
    2. En Vercel → entorno **Preview** (no Production): `RESEND_API_KEY`, `EMAIL_FROM` (en el dominio verificado),
       `EMAIL_ALLOWED_RECIPIENTS` (tu correo), `EMAIL_TEST_SECRET` (aleatorio, ≥ 16 car.). `ROOT_DOMAIN` del preview debe
       coincidir con el host usado, porque `proxy.ts` solo sirve `/api/*` en hosts de plataforma.
    3. Tras el deploy del preview: `curl -X POST https://<host-preview>/api/email/test -H "Authorization: Bearer $EMAIL_TEST_SECRET" -H "Content-Type: application/json" -d '{"to":"<tu correo>","lang":"es"}'`
       → `{"ok":true,"simulated":false,"id":"..."}` y llega el correo (revisar también `lang:"en"`).
    4. Registrar aquí la evidencia (id del mensaje, fecha) y marcar el criterio. Antes de producción: configurar las mismas
       variables en Production **sin** `EMAIL_ALLOWED_RECIPIENTS`/`EMAIL_TEST_SECRET`.
  - Fuera de alcance / propuesta: límite de peticiones a la ruta de prueba (SD-409); plantillas de reservas (SD-407).

### [ ] SD-307 · feat(ical): scheduled sync and conflict alerts
`M` · Depende: SD-305, SD-306 · Review: `R+S`
- **Alcance**: endpoint `/api/cron/ical-sync` protegido con `CRON_SECRET`; cada 15 min (Vercel Cron Pro o `pg_cron`);
  procesa feeds en lotes; email al owner ante conflicto nuevo o feed caído > 24 h.
- **Criterios**
  - [ ] Sin el secreto → 401.
  - [ ] Un feed que falla no detiene los demás.
- **Estado (implementado en rama `feat/SD-307-scheduled-ical-sync`, apilada sobre SD-306; sin push ni PR)**: ruta
  `app/api/cron/ical-sync` (CRON_SECRET → 401 sin secreto), lote de 25 feeds / 5 en paralelo / presupuesto de 45 s, aislamiento
  por feed, mismo importador con protección SSRF y misma semántica transaccional que SD-305 vía núcleos privados y RPC `cron_*`
  solo `service_role` (migración `20261030120000_ical_cron_sync.sql`); alertas por correo al owner (conflicto nuevo / feed
  caído > 24 h) con ledger persistente `ical_alerts`, sin PII, compatibles con el modo simulación de SD-306. Detalle y pasos
  del dueño en `docs/cron.md`. Tests Vitest (ruta, orquestación, DAL, plantillas) y pgTAP `0021` escritos; **pgTAP no se
  pudo ejecutar localmente (sin Docker): queda para el CI del PR**.
  - **Pendiente del dueño** (criterios no cumplidos hasta entonces): programar la llamada cada 15 min (no hay Vercel Cron Pro ni
    scheduler configurado), aplicar la migración en remoto antes de desplegar, y dominio/clave de Resend para correos reales
    (sin evidencia de envío real).

### [x] SD-308 · feat(site): public availability calendar
`M` · Depende: SD-303 · Review: `R`
- **Alcance**: reemplazar el iframe de Airbnb por calendario propio de disponibilidad (solo ocupado/libre).
- **Criterios**
  - [x] No expone origen ni datos de las reservas.
- **Avance** (implementado y verificado localmente; sin review independiente, sin push ni PR)
  - La página pública no tenía iframe de Airbnb: no se inventó ni se quitó nada. Se añadió la sección
    `components/site/availability.tsx` (id `#availability-calendar`, enlace en la navegación) entre Tarifas y Ubicación;
    el CTA `#availability` de Tarifas queda intacto.
  - BD: `20261029140000_public_availability.sql` crea `get_public_unit_availability(property, unit, from, to)`
    (`stable`, `security definer`, `search_path = ''`, `execute` solo para anon/authenticated/service_role). Devuelve
    únicamente `start_date`/`end_date` `[)` de una unidad activa de una propiedad publicada que pertenezca a esa
    propiedad; ventana ≤ 62 días (`22023`); recorta a `[hoy Lima, hoy+731)`; unidad/propiedad desconocida, inactiva,
    no publicada o cruzada entre tenants → `42501` genérico (nunca "todo libre"). `calendar_blocks` sigue sin SELECT para anon.
    Un hold vencido sigue ocupando hasta que se libere (ADR 0003). Reversible con `drop function`.
  - Dominio `lib/domain/public-availability.ts` (mes navegable: mes actual en Lima hasta +22 meses, cuadrícula lunes-primero,
    estados free/occupied/past); DAL `lib/dal/public/availability.ts` (server-only, zod, errores genéricos).
    La página lee `?unit=` y `?month=` como no confiables: la unidad debe ser una activa de la propiedad del host y el mes se acota.
    Navegación con enlaces (funciona sin JS); tabla semántica con `th scope`, texto para lectores de pantalla por celda,
    ocupado distinguido por trazo/rayado y no solo por color; es/en vía `dictionaries/`.
  - Evidencia local (2026-10-29, solo Supabase local): `lint`, `typecheck` OK; `npm run test` **42 archivos / 687 tests**;
    `test:pricing` **10 archivos / 337 tests**, `public-availability.ts` ≥ 90 % (umbral por archivo); el test de dominio
    pasa también con `TZ` = UTC, Auckland y Lima; `npm run build` OK; `supabase db reset` + `supabase test db`
    **17 archivos / 573 tests** (nuevo `0018_public_availability.test.sql`, 34 aserciones: privacidad, recorte, adyacencia,
    ventana, multi-tenant, no publicada/inactiva, grants); concurrencia de calendario (21) e iCal (10) OK.
  - HTTP real: `node scripts/test-public-availability-http.mjs` (tras `npm run build` con env local; puerto 3308, limpia lo que crea):
    10 comprobaciones OK — noches `[)` con adyacencia manual+ical+hold y check-out libre, es/en, aislamiento
    `saywa-lodges.localhost` vs `demo.localhost`, `?unit=` ajeno ignorado, host desconocido 404, HTML/RSC sin nota/uid/feed/booking/source,
    límites de mes, marcado móvil/a11y, PostgREST anon (tabla denegada, RPC solo fechas, par cruzado `42501`),
    propiedad no publicada 404 y sin unidades activas sin calendario.
  - **No verificado**: render visual en móvil (el screenshot headless no llegó a la sección; solo se comprobó el marcado).
    Sin lector de pantalla real. El script HTTP aún no está en el CI.
  - **Gate manual para el dueño**: aplicar `20261029140000_public_availability.sql` en la BD remota antes del deploy
    (sin ella el calendario muestra el mensaje "no disponible" en producción, el resto del sitio no se afecta).

---

## Fase 4 — Cotizador, reservas y pago manual (M4 🎯)

### [x] SD-401 · feat(db): guests, quotes, bookings and payments
`L` · Depende: SD-205, SD-301 · Review: `R+S`
- **Alcance**: tablas `guests`, `quotes`, `bookings`, `payments`; RPC `create_booking_from_quote` (transacción:
  valida quote vigente, libera holds vencidos, upsert guest, crea booking `pending_payment` + bloque con
  `expires_at`); RPCs `confirm_payment`, `reject_payment`, `cancel_booking`, `expire_holds`; datos de pago por
  propiedad (Yape/Plin, cuentas bancarias).
- **Criterios**
  - [x] pgTAP: reservar fechas ocupadas falla; quote vencida falla; hold vencido libera fechas.
  - [x] Transiciones de estado inválidas rechazadas (p. ej. confirmar una cancelada).
- **Hecho**: esquema y RPCs transaccionales, importes de la quote, estados/idempotencia, holds y aislamiento org; pgTAP `0019_booking_schema.test.sql` y PR #35 mergeado.
- **Decisiones**: quote única por reserva; términos inmutables; voucher en revisión protege el hold; importes nunca vienen del cliente.
  Mutaciones por RPC, `anon` sin lecturas de tablas; pagos aprobados no se reembolsan automáticamente al cancelar.
  Quote bloqueada antes de reservar; reserva bloqueada antes del pago; una quote/reserva y un pago en revisión/reserva.
  FKs de moneda/org y `NO ACTION` evitan borrar unidades/huéspedes/quotes con reservas. Quotes/vouchers: SD-402/405; cuentas solo owner: SD-411.
- **Seguimiento**: FK de `calendar_blocks.booking_id` en SD-414; concurrencia del RPC en CI en SD-415.
  Reembolsos y pagos parciales inferiores al adelanto siguen fuera del alcance de este ticket.

### [x] SD-402 · feat(dashboard): quote builder with WhatsApp share
`M` · Depende: SD-401 · Review: `R+S`
- **Alcance**: cotizar (unidad, fechas, huéspedes) → `quoteStay` en servidor → guardar quote con token y vencimiento;
  botón "Copiar para WhatsApp" con mensaje es/en y link; lista de cotizaciones abiertas.
- **Criterios**
  - [x] El total guardado lo calcula el servidor aunque el cliente envíe otro. El formulario solo envía unidad, fechas,
        huéspedes e idioma (zod descarta el resto; test de la acción). La DAL recalcula con `quoteStay` y manda a la RPC
        `create_quote` importes del servidor sin parámetro de moneda (test de la DAL). La base comprueba coherencia con el
        desglose y con `properties.deposit_percent` (pgTAP `0022_create_quote.test.sql`).
  - [x] Cotizar fechas no disponibles muestra aviso antes de generar el link; si siguen ocupadas al generar, no se guarda nada.
- **Notas / decisiones** ([ADR 0009](adr/0009-quote-persistence-session-rpc.md))
  - Escritura por **RPC de sesión** `create_quote` (no service-role). Límite de confianza documentado: la base no puede
    recalcular el precio, solo validar su coherencia; la frontera es la pertenencia a la organización.
  - Nueva política `properties.deposit_percent` (por defecto 50 %, decisión del dueño, 2026-11-01). Solo un `owner` puede
    cambiarla (trigger). Aún sin pantalla de edición (igual que `booking_hold_minutes`).
  - Revisión: `reviewer` y `security-reviewer` sin críticos. Aplicado: topes por organización y desglose acotado, bloqueo
    contra carreras, comprobación de dirección pública antes de guardar, rechazo de fechas pasadas con mensaje claro.
    Descartado: `console.error` de `lib/dal/calendar.ts` (código anterior, fuera del alcance).
  - Enlace compartido: `/{lang}/reservar/{token}`. La página que lo atiende es SD-403: **no compartir enlaces reales hasta que SD-403 esté desplegado**.
  - Sustituye a la rama `feat/SD-402-quote-builder`, que solo traía una vista previa (sin persistir) y una copia obsoleta de SD-401.
  - **Pendiente de verificar**: `supabase db reset` + pgTAP solo corrieron en el CI (Docker no disponible en local);
    `lib/database.types.ts` se editó a mano; prueba manual en el navegador contra Supabase local sin hacer.
  - **Despliegue**: la migración `20261101151809_create_quote.sql` debe aplicarse antes de usar `/app/quotes`: sin ella la
    página de cotizaciones falla (el resto del panel no depende de ella).

### [x] SD-403 · feat(site): booking link checkout
`L` · Depende: SD-402 · Review: `R+S`
- **Alcance**: `/[lang]/reservar/[token]`: resumen de importes, políticas, formulario del huésped (zod), aceptación de
  términos → RPC → redirección a `/[lang]/reserva/[public_token]`.
- **Criterios**
  - [x] Token inválido o vencido → página clara con botón de WhatsApp.
  - [x] Doble envío del formulario no crea dos reservas.

Implementado, revisado (R+S) y desplegado (PR #49). Prueba y despliegue: `docs/booking-checkout.md`.

### [x] SD-404 · feat(site): self-service quote
`M` · Depende: SD-403 · Review: `R+S`
- **Alcance**: en el sitio, selector de fechas y huéspedes → quote pública → mismo checkout.
- **Criterios**
  - [x] Respeta mínimo de noches y capacidad: la base lo devuelve como dato (`MIN_NIGHTS` con las noches requeridas, `CAPACITY_EXCEEDED` con el máximo; pgTAP `0028`).
  - [x] Pantalla del sitio con mensajes claros en es/en (parte 2): `/[lang]/cotizar`, formulario accesible, capacidad por unidad y acceso desde disponibilidad; continúa al checkout existente.
- **Hecho**: cotización pública calculada en BD y UI es/en hacia checkout (PRs #62/#63); paridad Vitest/pgTAP `0028` según [ADR 0012](adr/0012-public-quote-priced-in-database.md).
- **Decisiones / seguridad**: sin importes de entrada; unidad activa y propiedad publicada; máximo 30 noches, horizonte ~2 años y vigencia 24 h.
  Cupos públicos de 100/día, 150 abiertas y 3 reservas pendientes por unidad; cada llamada crea una quote y el panel del dueño las excluye.
  Precio duplicado en SQL/TypeScript exige mantener ambos motores; el constraint sigue siendo la autoridad sobre solapes.
- **Seguimiento**: límite por origen, captcha y decisión de caducidad de revisión pública siguen en SD-409 / ADR 0012.

### [x] SD-405 · feat(payments): manual payment with voucher upload
`M` · Depende: SD-403 · Review: `R+S`
- **Alcance**: página de reserva muestra instrucciones (Yape/Plin/transferencia) y monto del adelanto; subida de
  voucher con signed upload URL a bucket privado (jpeg/png/webp/pdf ≤ 5 MB); payment `pending_review`.
- **Criterios**
  - [x] Voucher accesible solo para miembros de la org (URL firmada de 60 s): bucket privado, `select` solo para miembros, sin política de update/delete
        (pgTAP `0026`, `lib/dal/payment-vouchers.test.ts`; comprobado con un dueño, el dueño de otra org y el anónimo).
  - [x] Subir voucher a una reserva ajena o expirada falla (pgTAP `0026`: carpeta de otra org, token desconocido, hold vencido, 6.º archivo, método `cash`).
  - [x] **Hallazgo H2 de la revisión de seguridad de SD-403:** el `public_token` de la reserva lo recibe cualquiera que
        tenga el enlace de la cotización (`get_quote_checkout` y el replay de `create_booking_from_quote` lo devuelven sin
        comprobar identidad, incluso con la cotización vencida). Subir vouchers o mostrar cuentas de pago **no puede
        depender solo de `public_token`**: acotarlo (p. ej. solo mientras la reserva esté en `pending_payment` y no haya
        vencido) o exigir una prueba adicional, y cubrirlo con pgTAP. Resuelto: `get_booking_payment_info` devuelve `NULL` (y la subida se rechaza)
        salvo que la reserva esté en `pending_payment`, con el hold vigente y sin voucher en revisión.
- **Hecho**: subida directa a bucket privado, registro de pago con importes del servidor y URL firmada de 60 s; Vitest/pgTAP `0026`, flujo HTTP local y PR #58 mergeado.
- **Seguridad**: máximo 5 archivos por reserva; ruta org/token/UUID, MIME y tamaño validados; PDF siempre como descarga.
  No hay cuentas ni subida fuera de `pending_payment`, con hold vencido o con voucher en revisión (H2 de SD-403).
  El cliente de sesión y la membresía verificada acotan la lectura; sin service-role en acciones de usuario.
- **Seguimiento**: ver/aprobar/rechazar llegó en SD-406; configurar cuentas llegó en SD-411. Aviso de revisión demorada en SD-418.

### [~] SD-406 · feat(dashboard): bookings management
`L` · Depende: SD-405 · Review: `R+S`
- **Alcance**: lista con filtros (estado, fechas, origen) y detalle; ver voucher; aprobar/rechazar pago; cancelar;
  reserva manual, saldo y snapshot se separaron en SD-413 (PR #60).
- **Criterios**
  - [x] Aprobar el pago confirma la reserva y fija el bloque (sin `expires_at`): comprobado con la sesión del dueño contra Supabase local (reserva `confirmed`,
        un solo ingreso en finanzas, el reintento no lo duplica; sin tipo de cambio en una reserva en dólares se pide con un aviso claro).
- **Hecho**: lista filtrada/paginada, detalle, voucher firmado, aprobación/rechazo y cancelación; DAL de sesión, tests/flujo HTTP local y PR #60 mergeado.
- **Decisiones / seguridad**: PDF como descarga; sesión y org verificadas en DAL/RPC, sin service-role; aprobación idempotente con ingreso financiero.
  Los RPC aún permiten aprobar/cancelar a cualquier miembro: restringir a owner y ocultar botones al staff es SD-413.
  H4 de SD-403: snapshot del checkout y evitar alterar la ficha de un huésped recurrente también es SD-413.
  Hasta resolver permisos, no asignar staff de confianza limitada en instalaciones con reservas reales.
- **Pendiente**: filtro por origen de la lista (el dominio y la DAL actuales solo filtran estado y fechas).

### [~] SD-413 · feat(bookings): manual booking, balance payment and guest snapshot
`L` · Depende: SD-406 · Review: `R+S`
- **Alcance**: (a) registrar una reserva manual (cerrada por WhatsApp o efectivo) que respete la disponibilidad (el *exclusion constraint* de `calendar_blocks` manda); (b) registrar el
  pago de saldo; (c) **permisos**: confirmar/cancelar solo para `owner` en los RPC (migración + pgTAP) y botones ocultos al staff (ver SD-406); (d) **H4 de SD-403**: guardar en la reserva el nombre y teléfono enviados en el checkout (*snapshot*), mostrarlos en el detalle y avisar si no coinciden con la ficha del
  huésped, y valorar que `create_booking_from_quote` deje de rellenar teléfonos de huéspedes existentes. Requiere migración (tocar el RPC central) y pgTAP.
- **Criterios**
- **Hecho (parte 1)**: aprobar/rechazar un pago y cancelar una reserva son solo del dueño en la base (migración `20261105160000`, pgTAP 0019/0021) y en la app (botones ocultos y acción que falla rápido).
- **Hecho (parte 2, base de datos)**: migración `20261105170000` y pgTAP `0034`: *snapshot* (`bookings.guest_name/guest_phone`; el checkout ya no rellena el teléfono de un huésped existente), `create_manual_booking` (solo dueño, precio calculado en la base, disponibilidad por el constraint) y `record_manual_payment` (solo dueño; depósito o saldo; ingreso en finanzas; nunca por encima del total).
- **Hecho (parte 3, servidor)**: `lib/domain/manual-booking.ts`, DAL (`createManualBooking`, `recordManualPayment`, `listBookableUnits`, `guestSnapshot` en el detalle) y acciones `createManualBookingAction` / `recordManualPaymentAction` (solo dueño, monto en céntimos, id de idempotencia por formulario).
- **Hecho (parte 3, pantallas)**: reserva manual solo para el dueño, registro de pagos con identificador estable por formulario, saldo pendiente según pagos aprobados y *snapshot* con aviso si no coincide con la ficha. UI en español, errores accesibles y tests Vitest del saldo; sin cambios en la capa de servidor ni en la base de datos.
  - [x] Reserva manual sobre fechas ocupadas falla; sobre fechas libres crea reserva y bloque (comprobado con Chromium y Supabase local).
  - [x] El detalle muestra el nombre y teléfono del snapshot, separados de la ficha; avisa si difieren (comprobado con Chromium y Supabase local).

### [x] SD-407 · feat(email): booking lifecycle emails
`M` · Depende: SD-306, SD-406 · Review: `R`
- **Alcance**: al huésped: reserva recibida, confirmada, pago rechazado, instrucciones de llegada (X días antes);
  al owner: nueva reserva, voucher recibido.
- **Criterios**
  - [x] Idioma según la reserva; sin enviar dos veces el mismo email (idempotencia por evento).
- **Hecho**: seis emails es/en con marca por instalación, por reserva/evento/pago, cola RLS y deduplicación persistente, cron y llegada 0–30 días Lima; Vitest/pgTAP y PR #74 mergeado.
- **Operación**: aprobación de Deploy database, instrucciones es/en y scheduler por instalación (`docs/cron.md`); revisar fallos definitivos/agotados.
  Reintentos transitorios y claims abandonados limitados a tres con claves estables; hasta tres avisos por destinatario en 24 h.

### [x] SD-408 · feat: hold expiration job and booking status page
`S` · Depende: SD-401 · Review: `R+S`
- **Alcance**: cron que ejecuta `expire_holds`; página `/[lang]/reserva/[public_token]` con estado y siguiente paso.
- **Criterios**
  - [x] Hold vencido pasa la reserva a `expired` y libera fechas.

### [~] SD-409 · security: abuse protection on public actions
`S` · Depende: SD-403 · Review: `R+S`
- **Alcance**: rate limiting / BotID en crear reserva, cotizar y subir voucher; límites de holds activos por IP/teléfono.
- **Criterios**
  - [x] Ráfaga de 20 reservas desde el mismo origen es bloqueada (límite 10/hora por IP y 5/hora por email, en la base).
- **Hecho**: `public_rate_limits` + `check_public_rate_limit` (migración `20261105150000`, pgTAP `0033`), `lib/dal/public/rate-limit.ts` en cotizar, reservar y comprobante; claves HMAC, sin IPs en la base. Detalle en `docs/cron.md`.
- **Pendiente**: BotID/captcha (dependencia nueva, solo si se observa abuso real).

### [x] SD-411 · feat(dashboard): payment accounts settings
`S` · Depende: SD-401 · Review: `R+S`
- **Alcance**: en Ajustes, CRUD de `property_payment_accounts` (Yape, Plin, cuenta bancaria con CCI de 20 dígitos, moneda, instrucciones, activo, orden) para
  que el dueño publique dónde cobrar. Sin cuentas activas en la moneda de la reserva, la página de pago de SD-405 dice al huésped que coordine por WhatsApp.
- **Criterios**
  - [x] Solo el dueño gestiona las cuentas de su org (app y RLS); validación zod (teléfono, CCI, longitudes).
  - [x] Una cuenta desactivada deja de mostrarse al huésped de inmediato.
- **Hecho**: CRUD de cuentas en Ajustes con CCI normalizado, validación zod y pruebas de aislamiento/desactivación; Vitest, pgTAP `0027` y PR #59 mergeado.
- **Seguridad**: solo owner escribe en página, DAL, acciones y RLS (`20261103210000_payment_accounts_owner_only.sql`);
  miembros conservan lectura en BD. Impide al staff desviar pagos cambiando el destino de cobro.
- **Seguimiento (SD-605)**: auditoría de cambios de cuentas y de la cuenta mostrada al huésped; disparador y aviso al dueño.

### [~] SD-412 · chore(privacy): voucher retention and purge
`S` · Depende: SD-405, SD-406 · Review: `R+S`
- **Alcance**: cron con service-role (como `docs/cron.md`) que borra de `payment-vouchers`: archivos sin pago asociado con más de 24 h, comprobantes de pagos rechazados o de reservas
  expiradas/canceladas pasado un plazo, y objetos de organizaciones borradas; define el plazo de conservación de los aprobados (Ley 29733) y lo documenta.
  Opcional: límite de revisión (p. ej. 48 h) tras el cual un pago `pending_review` deja de retener las fechas o se marca urgente.
- **Criterios**
  - [x] Un archivo huérfano de más de 24 h desaparece; uno asociado a un pago aprobado no.
  - [x] El job es idempotente y no registra rutas ni datos personales.

- **Hecho**: cron autenticado y borrado por Storage API, lotes de 100 y revalidación atómica; dominio/orquestación/auth/pgTAP y PR #75 mergeado.
  Huérfanos/orgs borradas >24 h; rechazados o reservas cerradas >30 días. Aprobados y `pending_review` protegidos.
  Marcas privadas evitan asociación concurrente al borrar; sin DELETE SQL de objetos ni PII en logs.
- **Pendiente**: definir/documentar el plazo de conservación de aprobados (propuesta no aprobada: 5 años; Ley 29733 art. 8 no lo fija).
  Aprobar Deploy database y programar ejecución diaria (`docs/cron.md`). El borrado de aprobados, si se decide, es SD-417.
- **Seguimiento**: mensaje de comprobante eliminado tras purga en SD-416.

### [x] SD-410 · test(e2e): booking flow
`M` · Depende: SD-406 · Review: `R`
- **Alcance**: Playwright en CI contra Supabase local: el huésped cotiza en /cotizar → reserva → sube voucher → owner aprueba
  → reserva confirmada y fechas bloqueadas.
- **Criterios**
  - [x] Corre en CI en < 5 min y es estable: tres pasadas sin retries en PR #76; job de 3 min 1 s.
- **Hecho**: Playwright/Chromium con Supabase local recorre cotización, reserva, PNG, aprobación, confirmación y bloqueo; tres pasadas en CI verde y PR #76 mergeado ([diagnóstico](booking-e2e.md)).

### [ ] SD-414 · fix(db): booking calendar referential integrity
`S` · Depende: SD-401 · Review: `R+S`
- **Alcance**: añadir la FK compuesta pendiente entre `calendar_blocks` y reservas, ligada a unidad/org; adaptar fixtures con UUID ficticios.
- **Criterios**
  - [ ] Un bloque no puede referenciar una reserva inexistente ni de otra unidad/org (pgTAP); fixtures usan reservas reales.

### [ ] SD-415 · test(db): booking RPC concurrency in CI
`S` · Depende: SD-401 · Review: `R`
- **Alcance**: automatizar la prueba manual de concurrencia de `create_booking_from_quote` en el runner local de CI.
- **Criterios**
  - [ ] Quotes distintas con fechas solapadas producen una sola reserva; llamadas simultáneas de la misma quote son idempotentes.

### [ ] SD-416 · fix(dashboard): purged voucher feedback
`S` · Depende: SD-412 · Review: `R+S`
- **Alcance**: resolver el botón de comprobante rechazado cuyo archivo ya se purgó; tratar la ausencia en `getVoucherSignedUrl`.
- **Criterios**
  - [ ] Tras purgar un rechazado, el panel informa «comprobante eliminado» y conserva la comprobación de sesión/org.

### [ ] SD-417 · feat(privacy): approved voucher purge after retention
`S` · Depende: SD-412 · Review: `R+S`
- **Alcance**: habilitar el borrado de comprobantes aprobados solo después de que el dueño decida el plazo en SD-412.
- **Criterios**
  - [ ] El job conserva los aprobados dentro del plazo acordado y purga los vencidos; tests de ambos límites.

### [ ] SD-418 · feat(dashboard): delayed voucher review warning
`S` · Depende: SD-406 · Review: `R`
- **Alcance**: destacar comprobantes con muchas horas en `pending_review`, seguimiento de SD-405; conservan las fechas hasta la decisión del dueño.
- **Criterios**
  - [ ] El panel diferencia una revisión demorada de una reciente sin liberar el hold ni aprobar/rechazar automáticamente.

---

### [x] SD-419 · feat(finance): importar historial de Airbnb
`M` · Review: `R+S`
- **Alcance**: importar el CSV de ganancias de Airbnb desde Finanzas, solo para el dueño, con vista previa,
  emparejamiento de espacios con casas y tipo de cambio para USD. Las transferencias al banco no son ingresos.
- **Hecho: partes 1–3 (#88)**: parser y tests, RPC idempotente con permisos de dueño, DAL y server action
  de vista previa/importación. Omite duplicados, reservas ya registradas y estadías que aún no terminan.
- **Parte 4 en [PR #90](https://github.com/vadickpb/saywalodges/pull/90)** (`feat/SD-419-import-screen`): pantalla `/app/finance/importar`, enlace solo para el dueño,
  resumen por moneda, filas omitidas (máximo 200), emparejamiento, tipo de cambio y resultado; guía del dueño.
- **Pendiente**: revisar y mergear el PR de la parte 4; comprobar el flujo con un CSV real antes del merge.

## Fase 5 — Mercado Pago (M5)
- Decisión D6: el historial se registra **neto** (#91): ingreso = bruto − comisión, desglose en la nota; la comisión no es egreso y las filas ya importadas se convierten en la migración `20261106120000`.
- Calendario Airbnb (#92): el importador acepta los dominios regionales de Airbnb (p. ej. `airbnb.com.pe`) y envía `User-Agent`.

### [ ] SD-501 · refactor(payments): payment provider abstraction
`S` · Depende: SD-405 · Review: `R`
- **Alcance**: `lib/payments/provider.ts` (`createCheckout`, `handleWebhook`); adaptar pago manual. ADR 0004.

### [ ] SD-502 · feat(settings): per-installation Mercado Pago credentials
`M` · Depende: SD-501 · Review: `R+S`
- **Alcance**: credenciales de Mercado Pago **por instalación** (ADR 0010: una organización por instalación), cifradas
  (Supabase Vault) o como variables de entorno del proyecto, nunca devueltas al cliente; prueba de conexión.
- **Criterios**
  - [ ] Las credenciales no aparecen en respuestas, logs ni en el bundle del cliente.

### [ ] SD-503 · feat(payments): Mercado Pago Checkout Pro
`M` · Depende: SD-502 · Review: `R+S`
- **Alcance**: preferencia con `external_reference = booking_id`, monto del servidor, URLs de retorno; hold de 30 min.

### [ ] SD-504 · feat(payments): Mercado Pago webhook
`M` · Depende: SD-503 · Review: `R+S`
- **Alcance**: `/api/webhooks/mercadopago`: verificar `x-signature`, `webhook_events` (idempotencia), reconsultar pago a
  la API con las credenciales del tenant, confirmar vía RPC; pago aprobado sobre reserva expirada → alerta al owner.
- **Criterios**
  - [ ] Firma inválida → 401; evento duplicado → sin efectos (tests).

### [ ] SD-505 · test(e2e): Mercado Pago sandbox
`S` · Depende: SD-504 · Review: `R`

---

## Fase 6 — CRM, check-in y plataforma (M6)

### [ ] SD-601 · feat(crm): guests
`M` · Depende: SD-406 · Review: `R+S`
- **Alcance**: lista, búsqueda, ficha con historial de estancias y gasto, notas, export CSV (solo owner).
- **Seguridad del export** (hallazgo H3 de SD-403): los nombres los escribe un huésped anónimo; neutralizar los prefijos de
  fórmula (`=`, `+`, `-`, `@`) en el CSV y en el Excel del contador, y no confiar en que la entrada ya esté limpia.

### [ ] SD-602 · feat(crm): digital check-in
`M` · Depende: SD-601 · Review: `R+S`
- **Alcance**: formulario por reserva (incluye reservas de Airbnb/manuales): datos, documento, hora de llegada,
  consentimiento de marketing separado y registrado (Ley 29733).
- **Criterios**
  - [ ] Sin consentimiento, el huésped no aparece en exportaciones de marketing.

### [-] SD-603 · feat(platform): tenant provisioning (superadmin)
`M` · Depende: SD-105 · Review: `R+S`
- **Descartado (ADR 0010)**: con una instalación por cliente no hay plataforma compartida que administrar; el alta de
  organización, propiedad y owner la hace el script de SD-1002.
- ~~**Alcance**: rol superadmin (tabla aparte, no en `memberships`); crear org, propiedad, subdominio e invitar owner por email.~~

### [-] SD-604 · feat(platform): custom domains
`L` · Depende: SD-603 · Review: `R+S`
- **Descartado (ADR 0010)**: el dominio de cada cliente se configura una vez en su proyecto Vercel (runbook de SD-1002) y
  el enrutado lo resuelve el modo instalación (SD-1001). Su criterio («`saywalodges.com` servido en producción») pasa a SD-1001.
- ~~**Alcance**: alta de dominio vía Vercel Domains API, estado de verificación DNS e instrucciones en el dashboard,
  redirección www ↔ apex.~~

### [ ] SD-605 · feat: audit log
`S` · Depende: SD-406 · Review: `R+S`
- **Alcance**: registrar acciones sensibles (aprobar/rechazar pago, cancelar, cambiar tarifas, credenciales).

### [ ] SD-606 · chore(obs): error monitoring and structured logs
`S` · Depende: — · Review: `R`
- **Alcance**: monitoreo de errores y logs estructurados sin PII; alertas de fallo de cron/webhook.
- **Estado**: logs estructurados + `onRequestError` + cron/iCal hechos (`docs/observability.md`). Falta la alerta remota:
  requiere elegir y configurar un servicio externo (decisión del dueño); el ticket sigue abierto.
- **Cambia (ADR 0010)**: la alerta remota se resuelve como salud central de todas las instalaciones en SD-1004.

---

## Fase 7 — Hardening y portafolio

### [ ] SD-701 · security: CSP and headers
- **Guía de validación pendiente**: [produccion.md](produccion.md#2-validación-csp-en-preview-sd-701).
`M` · Depende: SD-105 · Review: `R+S`
- **Alcance**: CSP con nonce (ver `node_modules/next/dist/docs/01-app/02-guides/content-security-policy.md`),
  compatible con Mercado Pago.
- **Estado (provisional)**: implementado en ADR 0011 (`lib/security/csp.ts`, `proxy.ts`). Verificado: unit/proxy
  tests, build, smoke HTTP de plataforma y Chrome headless sin violaciones. El job `db` de CI añade smoke con
  Supabase local y Lighthouse móvil ≥ 90 que falla ante cualquier violación CSP en la carga inicial de
  `saywa-lodges` y `demo` (ADR 0011). **Pendiente**: revisión en preview con `CSP_REPORT_ONLY=1` de interacciones,
  dashboard y login; por eso sigue sin marcar.

### [ ] SD-702 · chore: production readiness
- **Checklist y runbook por instalación**: [produccion.md](produccion.md); ejecución y evidencias del dueño pendientes.
`S` · Depende: M4 · Review: `R`
- **Alcance**: Supabase Pro (sin pausa, backups), migraciones aplicadas por CI, runbook (restaurar backup,
  rotar secretos, incidente de doble reserva).
- **Cambia (ADR 0010)**: todo se aplica **por instalación**; las migraciones llegan a cada proyecto con SD-1003.

### [ ] SD-703 · docs: portfolio polish
`S` · Depende: M6 · Review: `R`
- **Alcance**: diagrama de arquitectura, capturas, tenant demo público, sección "decisiones técnicas" en el README
  enlazando ADRs.
- **Cambia (ADR 0010)**: el "tenant demo público" es la instalación demo de SD-1007.

### [-] SD-704 · feat(marketing): Saywa Direct landing
`M` · Depende: SD-105, SD-107 · Review: `R`
- **Reemplazado por SD-1006 (ADR 0010)**: la landing comercial no va dentro del producto (en una instalación el dominio
  raíz es del cliente). Su trabajo (PR #45) se reutiliza en la web del vendedor, con la oferta de instalación + garantía +
  mantenimiento. El PR #45 no se mergea en este repositorio. El texto de abajo queda como referencia histórica.
- **Objetivo**: atraer dueños de alojamientos (clientes del SaaS) y convertir visitas en conversaciones de venta.
- **Alcance**: landing comercial en el dominio raíz: hero con la propuesta de valor ("Convierte tus chats de
  WhatsApp en reservas pagadas"), problema y solución, cómo funciona en 3 pasos, funcionalidades (link de reserva,
  calendario sincronizado con Airbnb/Booking, pagos con Yape/transferencia/Mercado Pago, web con dominio propio),
  caso Saywa Lodges con números reales, planes y precios, FAQ, CTA a WhatsApp o agendar demo, enlace al sitio demo.
  Usa los mismos tokens de SD-107: cambiar la paleta en un solo lugar recolorea landing y dashboard. SEO
  (metadata, Open Graph, sitemap) y registro de clics en el CTA.
- **Criterios**
  - [ ] Cambiar la paleta en los tokens recolorea la landing sin tocar componentes.
  - [ ] Lighthouse móvil ≥ 90 en rendimiento, accesibilidad y SEO.
  - [ ] El CTA abre WhatsApp con mensaje prellenado y el clic queda registrado.

### [x] SD-705 · chore(deps): security update of dependencies
`S` · Depende: — · Review: `R+S` · **Prioridad: antes de la Fase 8**
- **Alcance**: `npm audit` (SD-206, 2026-10-23) reportó 9 paquetes con avisos, incluido Next.js 16.2.6 con
  severidad crítica. Evaluar exposición real, actualizar a versiones corregidas (leer las notas de migración en
  `node_modules/next/dist/docs/`), sin `npm audit fix --force` a ciegas.
- **Criterios**
  - [x] `npm audit` sin avisos altos/críticos o cada aviso restante justificado en el PR.
  - [x] Enrutamiento por host/idioma, login y dashboard verificados contra el servidor local tras actualizar.
- **Nota de cierre**:
  - Next y `eslint-config-next` 16.2.6 → 16.4.3, versiones exactas alineadas; lockfile con Sharp 0.35.5
    y libvips 1.3.4. Sin `audit fix --force`, nuevas dependencias directas ni cambios de esquema.
  - Auditoría del 2026-10-27: cero vulnerabilidades en todas las severidades. Se revisaron advisories
    oficiales: el DoS de Server Actions afecta la superficie anterior; se corrige al actualizar. Los
    parches de optimización de imágenes y Cache Components también quedan incluidos; no se afirma que
    se hayan reproducido exploits ni comprobado todas las precondiciones del sistema de producción.
  - Leídas las guías de la versión instalada. Se conserva proxy por host/idioma sin autorización,
    sesión/membresía en DAL y la restricción de imágenes al host de Storage. Se incluye el bloque
    de documentación de AGENTS regenerado automáticamente por Next 16.4.3.
  - Verificación con Node 24.22.1: lint, typecheck, 237 tests, cobertura del dominio de precios al 100 %
    y build correctos. `reviewer` y `security-reviewer` aprobados.
  - HTTP local en puerto 3001: login por server action con cookie y redirect, seis pantallas de dashboard,
    rechazo sin sesión, Saywa y demo en es/en, redirección por idioma, imagen optimizada y aislamiento de
    rutas de plataforma/internas. `/admin` y APIs legacy siguen devolviendo 404.
  - La carpeta original presentó lecturas `ECANCELED`/timeout y referencias remotas duplicadas inválidas;
    se verificó en una copia limpia fuera de Documents con el mismo código y lockfile, conservando el
    trabajo original. Tres referencias inválidas se apartaron con copia recuperable en `/tmp`.
    Sin cambios de BD remota, `.env.local` original ni paneles de Vercel/Supabase.

## Fase 8 — Finanzas (M8)

Libro de ingresos y egresos por propiedad y casa (unidad), reportes de rendimiento estilo Airbnb y Excel para
el contador. Empieza con registro manual; la carga automática desde reservas y calendario llega en SD-807.
Decisiones (moneda, dos bases de cálculo, permisos, comprobantes privados): ADR 0007.
**Orden acordado (2026-10-25)**: SD-705 → SD-801…806 antes de retomar las Fases 3–4; SD-807 espera a SD-305 y SD-401.

### [x] SD-801 · feat(db): finance ledger
`M` · Depende: SD-204, SD-705 · Review: `R+S`
- **Alcance**:
  - `finance_categories` por organización (`kind` `income|expense`, nombre, orden, archivada) con categorías
    por defecto sembradas en orgs existentes y nuevas. Ingresos: Alquiler, Servicios extra, Otros. Egresos:
    Limpieza, Mantenimiento, Agua, Luz, Internet, Gas, Insumos, Lavandería, Comisiones de plataforma,
    Impuestos y arbitrios, Personal, Otros.
  - `finance_entries`: `occurred_on` (fecha de cobro/pago), `amount_cents` > 0, `currency`, `fx_rate_pen`
    obligatorio si la moneda no es PEN, `amount_pen_cents` generado, `unit_id` nullable (null = gasto general),
    categoría con FK compuesta que fija `kind`, `payment_method`, contraparte, nota. Para alquileres:
    `stay_start`/`stay_end` (`[)`), `channel` (`direct|airbnb|booking|other`), huéspedes.
    `related_entry_id` para ligar limpieza/mantenimiento/comisión a su alquiler. `receipt_path`,
    `created_by`, `source` (`manual|booking|ical`) y `external_ref` único por org para cargas idempotentes.
  - `finance_unit_settings.cleaning_cost_cents` opcional (costo de limpieza sugerido por casa): tabla aparte, no una
    columna de `units`, porque `units` es legible por `anon` en el sitio público.
  - RLS: owner lee y edita todo; staff inserta y solo lee/edita lo que creó (`created_by = auth.uid()`).
    Helper `private.is_owner(org_id)`.
  - Bucket **privado** `finance-receipts` (`{org_id}/...`, JPEG/PNG/WebP/PDF, 5 MB): insertar miembros de la
    org; leer el owner o quien lo subió; sin lectura pública.
- **Criterios**
  - [x] pgTAP `0010_finance_ledger.test.sql` (81 asserts): staff no ve entradas ni comprobantes de otros; otra org y `anon`
        no ven nada; USD sin tipo de cambio falla; categoría de otra org o de `kind` distinto falla; `external_ref` duplicado falla.
  - [x] ADR 0007 aceptado.
- **Nota de cierre**:
  - Migración `20261027184334_finance_ledger.sql`: `finance_categories` (15 por defecto con `system_key` estable, sembradas
    para orgs existentes y por trigger para las nuevas), `finance_entries` con conversión a PEN generada por la BD
    (`round` mitad hacia arriba), `private.is_owner`, `finance_unit_settings` (costo de limpieza por unidad; lectura de miembros, escritura del dueño) y bucket privado `finance-receipts`.
  - Decisiones de integridad: la categoría fija org y `kind` por FK compuesta; una unidad con historial no se puede borrar
    (`on delete restrict`, se desactiva); borrar un alquiler deja sus costos como egresos sueltos (`set null`).
    `created_by`, `source` y `external_ref` no son escribibles por usuarios (solo cargas de confianza, SD-807).
  - Hallazgos de review aplicados: el costo de limpieza se movió fuera de `units` (lo leía cualquier visitante con la clave
    pública); las categorías de sistema no se pueden borrar (solo renombrar/archivar); una categoría del usuario con el nombre
    de una de sistema se adopta al re-sembrar; el enlace `related_entry_id` se valida en un trigger que solo actúa cuando el
    vínculo cambia, para que el staff pueda seguir editando una entrada que el dueño enlazó a algo que no ve.
  - Hallazgo propio corregido durante las pruebas: dentro de la política de `INSERT`/`UPDATE`, `related_entry_id` sin calificar
    se resolvía contra la tabla interna de la subconsulta y bloqueaba todo enlace (fallaba cerrado); ahora se califica la
    columna de la fila externa y hay pruebas positiva y negativa.
  - Seed local: usuario `staff@saywalodges.test` (rol `staff` en Saywa) para ejercitar permisos. Sin datos financieros en producción.
  - Despliegue: aplicar la migración con el procedimiento del proyecto antes de usar SD-803; no rompe el código actual.

### [x] SD-802 · feat(domain): finance calculations
`S` · Depende: SD-801 · Review: `R`
- **Alcance**: `lib/domain/finance.ts` puro: conversión a PEN con redondeo exacto (BigInt, como `pricing.ts`),
  totales por mes/categoría/casa, utilidad por alquiler (ingreso − comisión − costos ligados). Reutiliza el
  convertidor decimal→céntimos de SD-207.
- **Criterios**
  - [x] Cobertura ≥ 90 % en las cuatro métricas: `finance.ts` al 100 % (sentencias, ramas, funciones y líneas); CI lo exige por archivo.
- **Nota de cierre**:
  - `lib/domain/finance.ts` puro, sin I/O: `toPenCents` replica la columna generada de la BD (BigInt, mitad hacia arriba,
    tipo de cambio `0 < tc < 100`, PEN sin tipo de cambio) para que el formulario muestre el mismo valor que se guardará;
    `positiveMoneySchema` reutiliza `moneySchema` de SD-207 (decimal a céntimos exacto, mayor que cero).
  - `summarizeEntries` suma el `amount_pen_cents` guardado (una sola fuente de verdad con la BD) por mes, categoría y casa
    (el gasto general va al final), con rango de fechas inclusivo y margen en puntos básicos redondeado lejos de cero.
    `rentalProfits` calcula bruto, comisión de plataforma, otros costos ligados y neto por alquiler.
  - Errores tipados (`INVALID_AMOUNT`, `AMOUNT_OVERFLOW`, etc.) en vez de redondear pasado `MAX_SAFE_INTEGER`.
  - `finance.ts` se agregó a la cobertura exigida (`vitest.config.mts`) y a `npm run test:pricing`.
  - Base de cálculo: este módulo es **por cobro** (caja). El prorrateo por noche para ocupación/ADR/RevPAR es SD-804.

### [x] SD-803 · feat(dashboard): income and expense register
`L` · Depende: SD-801, SD-802 · Review: `R+S`
- **Alcance**: `/app/finance` (nav "Finanzas"). Botones "+ Ingreso" / "+ Egreso"; formulario corto con fecha de
  hoy, categoría en chips, casa o "General", foto con la cámara (`capture`). Alquiler: casa, fechas, canal,
  huésped, **monto bruto y comisión de plataforma** (crea el egreso de comisión ligado) y casilla "Agregar
  limpieza" con el costo de la casa. Tipo de cambio prellenado con el último usado. Lista con filtros
  (mes, tipo, categoría, casa) y tarjetas en móvil; cada alquiler muestra sus costos y utilidad. KPIs del mes.
  Staff ve solo "Registrar" y sus propios movimientos. Comprobantes por enlace firmado de corta duración.
- **Reglas de seguridad para la implementación** (revisión de SD-801):
  - Comprobantes: subir, firmar (`createSignedUrl`) y borrar **siempre con el cliente de sesión**, nunca con service-role; así
    aplican las políticas de `finance-receipts` y un staff no puede firmar/borrar el comprobante de otro aunque apunte su
    `receipt_path` a él. Nombres de objeto = uuid aleatorio bajo `{org_id}/receipts/`; la ruta la construye el servidor.
  - Tipo de archivo por contenido (magic bytes JPEG/PNG/WebP/PDF) y 5 MB validados en la server action; el `Content-Type`
    del cliente no es de fiar.
  - El staff no ve `finance_unit_settings` editable ni totales; el DAL no ofrece edición del costo de limpieza al staff.
- **Criterios**
  - [x] Staff no ve totales ni movimientos ajenos (verificado con sesión real contra Supabase local, no solo política).
  - [x] Registrar un alquiler con limpieza y comisión crea tres movimientos ligados en una sola operación (`create_rental_entries`, pgTAP `0011`).
  - [x] Comprobante no aceptado por contenido (p. ej. SVG/HTML con extensión de imagen) se rechaza (`app/app/finance/actions.test.ts`).
- **Nota de cierre**:
  - Pantallas: `/app/finance` (mes anterior/siguiente, filtros por tipo/categoría/casa, tarjetas de ingresos, egresos, utilidad y margen
    solo para el dueño, lista con la utilidad de cada alquiler), `/app/finance/new?type=rental|income|expense` y `/app/finance/[id]`
    (editar/borrar con confirmación). Entrada "Finanzas" en el menú. El staff ve solo "Registrar" y sus propios movimientos.
  - `public.create_rental_entries` (migración `20261027195656`): `SECURITY INVOKER`, así que RLS, permisos por columna y el trigger de
    enlace se aplican a cada insert; la org sale de la unidad, nunca de un parámetro; los tres movimientos se escriben o ninguno. Los
    parámetros opcionales tienen `default null` y se llama con argumentos con nombre (si no, los tipos generados los exigen no nulos).
    Comisión y limpieza usan la moneda y el tipo de cambio del alquiler (un registro, un tipo de cambio).
  - Comprobantes: subida con el cliente de sesión a `finance-receipts`, tipo real por magic bytes (JPEG/PNG/WebP/PDF) y 4 MB, ruta
    `{org}/receipts/{uuid}.ext` generada por el servidor; si falla el guardado se borra el objeto; reemplazar borra el anterior
    solo después de guardar; la ruta `/app/finance/receipt/[id]` autoriza al hacer clic con la sesión del usuario y firma 60 s.
    Verificado: un staff no firma el comprobante de otro ni falsificando `receipt_path`.
  - Hallazgos de review aplicados: el comprobante debe existir y ser visible para quien lo asigna, con formato exacto y un solo uso
    (disparador + restricciones + índice único, migración `20261027204814`); `create_rental_entries` recibe la organización de la
    sesión y exige que coincida con la de la unidad; borrar un alquiler borra también su comisión y limpieza y devuelve los
    comprobantes por limpiar (`delete_finance_entry`, atómica); los totales son siempre del mes completo, sin importar los filtros;
    `capture` para la cámara; errores asociados a sus campos; un alquiler editado conserva moneda y categoría; consultas por lotes.
  - Costo de limpieza sugerido: se precarga solo si la moneda del alquiler es la de la propiedad.
  - Fuera de alcance: administrar categorías (renombrar/archivar/crear) y el costo de limpieza por unidad desde la UI; los datos existen y
    se leen, pero hoy se cargan por la BD. Nota para SD-804/805: reportes por estadía y Excel. La barra inferior móvil ahora tiene 8 ítems.
  - Pruebas: pgTAP 338 en 12 archivos (nuevos `0011` y `0012`), Vitest con DAL, acciones, formularios y vista; verificación con
    sesiones reales de dueño, staff y otra organización; páginas renderizadas con datos reales.
  - Despliegue: aplicar `20261027195656_finance_rental_rpc.sql` y `20261027204814_finance_receipt_guard.sql` en producción (junto con
    `20261027184334_finance_ledger.sql` si aún no se aplicó) antes de usar la pantalla; después `get_advisors`. No hay datos financieros en producción.

### [x] SD-804 · feat(finance): performance reports
`L` · Depende: SD-802, SD-803 · Review: `R`
- **Alcance**: `lib/domain/finance-reports.ts` puro + `/app/finance/reports` (solo owner). Selector de base
  **por estadía** (prorrateo por noche, para rendimiento) o **por cobro** (caja, para el contador).
  - Mensual: bruto, comisiones y neto por canal; egresos por categoría (top 5); utilidad y margen; por casa:
    noches reservadas/disponibles, ocupación %, ADR, RevPAR, estadía promedio, nº de alquileres; comparación
    con el mes anterior y el mismo mes del año pasado; utilidad por alquiler.
  - Anual: 12 meses (ingresos, egresos, utilidad, ocupación, ADR, noches), acumulado del año, año contra año,
    mejor/peor mes y estacionalidad. Gráficos en SVG propio (sin dependencia).
  - Global: ranking de casas, mezcla de canales y ahorro en comisiones de las reservas directas, costo promedio
    de limpieza/mantenimiento por alquiler.
  - Estado de resultados mensual/anual imprimible (CSS de impresión → PDF del navegador) con logo y período.
  - Noches disponibles = días con la casa activa; SD-807 descuenta los bloqueos manuales del dueño.
- **Criterios**
  - [x] Un alquiler que cruza meses reparte noches e ingreso por noche en "por estadía" y cae entero en la fecha
        de cobro en "por cobro" (tests de `finance-reports.test.ts`).
  - [x] Cobertura ≥ 90 % de `finance-reports.ts`; cifras del panel iguales a las del motor para el mismo período
        (las vistas solo formatean lo que devuelve el motor; `prepareReport` se calcula una vez por solicitud).
- **Avance — parte 1, motor de cálculo (hecha)**: `lib/domain/finance-reports.ts`, puro y sin I/O.
  - Todo sale de una sola lista de "tajadas" (monto + fecha): `prepareReport` la construye una vez y `periodReport`,
    `monthReport`, `yearReport` y `globalReport` solo la agrupan, así que el panel, el estado imprimible y el Excel (SD-805)
    no pueden discrepar. Base **por cobro**: cada movimiento cuenta entero en su fecha. Base **por estadía**: el ingreso del
    alquiler y los costos ligados (comisión, limpieza, otros) se reparten por noche, con el residuo de céntimos en la última
    noche; los gastos generales y los ingresos sin estadía se quedan en su fecha.
  - Noches, ocupación, tarifa promedio por noche (ADR) e ingreso por noche disponible (RevPAR) son siempre por estadía,
    cualquiera sea la base del dinero. Noches disponibles = días del período desde que la casa existe, si está activa; no se
    descuentan bloqueos del dueño hasta SD-807 (la UI debe decirlo).
  - Mensual con comparación contra el mes anterior y el mismo mes del año pasado (diferencia y porcentaje en puntos básicos,
    `null` cuando la base es 0); anual con 12 meses, total, año anterior, mejor y peor mes (solo meses con actividad;
    empate al más temprano); global con ranking por **utilidad**, mezcla de canales, ahorro estimado por reservas directas
    (tasa de comisión de Airbnb y Booking aplicada al bruto directo) y costo promedio de limpieza y mantenimiento por alquiler.
  - `prepareReport` valida una sola vez que los montos suman un entero seguro, así que ningún total posterior puede desbordar.
  - Cobertura de `finance-reports.ts`: 100 % de sentencias, funciones y líneas y 99,3 % de ramas (exigido por archivo en CI).
  - Revisión aplicada: la ventana de disponibilidad de una casa abre en su creación **o en su primera noche reservada** si se cargó
    historia anterior (antes daba ocupación > 100 %); una casa desactivada **conserva su historia** (opera hasta su fecha de baja,
    `availableUntil`, o hasta su última noche reservada) en vez de pasar a 0 noches disponibles; una estadía de 0 noches o con fechas
    mal formadas devuelve `INVALID_STAY` en vez de lanzar; el tope de suma de montos pasó a `MAX_SAFE_INTEGER / 10000` para que
    ninguna razón en puntos básicos pierda precisión; el ahorro estimado se redondea una sola vez desde la razón exacta.
  - Parte 2 (hecha): `/app/finance/reports` (mensual, anual, global; solo dueño, staff recibe 404), estado de resultados imprimible en
    `/app/finance/reports/statement` (siempre en paleta clara al imprimir), DAL `lib/dal/finance-reports.ts` y `listAllEntries` (tope de
    20.000 filas con aviso de cifras parciales), gráficos SVG con tabla de datos accesible. Cumple las reglas de abajo. Ya no pendiente: DAL de lectura de unidades/entradas para reportes, `/app/finance/reports` (solo dueño, selector de base),
    gráficos SVG, estado de resultados imprimible y la nota de bloqueos del dueño; criterio de "cifras del panel iguales a las del motor".
    Reglas que la UI y el DAL de la parte 2 deben respetar (de la revisión):
    - Pasar **todas** las casas, archivadas incluidas (si falta una, su dinero cuenta en los totales pero no en la tabla por casa), y
      `availableUntil` de las inactivas (p. ej. `updated_at` de la desactivación).
    - Rotular el ahorro por reservas directas como **estimación referencial** y mostrar la tasa usada: mezcla Airbnb y Booking en una
      tasa ponderada, supone que se registró cada comisión y que la demanda sería la misma por la plataforma.
    - Rotular los promedios de limpieza y mantenimiento como "ligados a alquileres" (el mantenimiento casi nunca se liga a uno).
    - Los porcentajes de la mezcla de canales se redondean uno a uno y pueden no sumar exactamente 100 %; mostrar "≈".
    - Aclarar el conteo de alquileres por base: en "por cobro" cuentan los cobrados en el período; en "por estadía" los que tienen noches
      en él (una estadía que cruza meses cuenta en cada mes). Un costo ligado conserva su propia casa si la tiene.
    - Calcular `prepareReport` una vez por solicitud (con miles de noches reparte una tajada por noche) y no por período.

### [x] SD-805 · feat(finance): accountant Excel export
`M` · Depende: SD-803, SD-804 · Review: `R+S`
- **Alcance**: route handler solo owner que genera `.xlsx` en el servidor con `exceljs` (dependencia nueva:
  fechas y números reales, sin binarios nativos). Rango: mes, año o personalizado. Hojas: Resumen (mes ×
  ingresos/egresos/neto en PEN, por categoría y casa), Ingresos, Egresos (moneda, monto, TC, PEN, medio,
  alquiler relacionado, comprobante sí/no), Rendimiento (mes × casa) y Por alquiler. Encabezado congelado,
  autofiltro, `#,##0.00`, fila de totales con `SUM`.
- **Criterios**
  - [x] Test que relee el archivo generado: tipos de celda (fecha/número), totales y hojas esperadas.
  - [x] Staff y otra org reciben 404/redirect, no un archivo.
- **Avance**: `lib/domain/finance-export.ts` (modelo puro del libro: período desde la URL `?month=`, `?year=` o `?from=&to=`, tope 5 años,
  cobertura ≥ 90 % exigida), `lib/finance-xlsx.ts` (escritor con `exceljs`) y `GET /app/finance/export` (solo dueño; personal y sin org
  reciben 404 vacío, anónimo va al login; se lee siempre la org de la sesión; se niega a exportar un libro incompleto, 422).
  Resumen, Ingresos, Egresos y Por alquiler son **por cobro**; Rendimiento es **por estadía** y lo dice en el nombre de la hoja.
  Los textos del usuario se escriben como cadenas, nunca como fórmulas. Botones de descarga (mes, año y rango) en `/app/finance/reports`.
  - Dependencia nueva: `exceljs@4.4.0` (+98 paquetes en el lock; solo en servidor, sin binarios nativos). Alternativas descartadas: `xlsx`
    (SheetJS) no se publica en npm y tiene su propio historial de avisos; escribir el XML a mano es más frágil que una librería probada.
    Riesgos aceptados: el paquete no tiene releases desde dic. 2024, y `npm audit` marca `uuid<11.1.1` (moderado, GHSA-w5hq-g745-h8pq: falta
    de comprobación de límites en v3/v5/v6 con `buf`). No es alcanzable: `exceljs` fija `uuid@^8` y solo llama a `uuid.v4()` sin buffer
    (`cf-rule-ext-xform.js`), y `uuid` no recibe entrada de usuario. El arreglo que ofrece `npm audit` es bajar a `exceljs@3.4.0` (peor). No se
    probó forzar `uuid@11` con `overrides`.
  - Un export rechazado (rango inválido, libro incompleto, datos inválidos) redirige a `/app/finance/reports?exportError=<código>` y la
    página muestra el motivo con `role="alert"`; nunca se refleja texto de la petición.

### [x] SD-806 · feat(finance): recurring expenses
`S` · Depende: SD-803 · Review: `R`
- **Alcance**: plantillas mensuales (agua, luz, internet…) con día y monto estimado; cada mes aparecen como
  "pendientes" y se confirman con el monto real en un clic. Sin cron.
- **Criterios**
  - [x] Confirmar dos veces el mismo pendiente no duplica el egreso.
- **Avance**: migración `finance_recurring` (plantillas) + `finance_recurring_runs` (una fila por plantilla y mes) + RPC
  `confirm_recurring_expense` (SECURITY INVOKER; bloquea la plantilla `FOR UPDATE`, así que dos confirmaciones simultáneas del mismo mes
  se encolan y la segunda devuelve el egreso de la primera con `created = false`). Todo **solo del dueño** (RLS; el personal no ve ni
  confirma). Dominio puro `lib/domain/finance-recurring.ts` (pendientes por mes, meses atrasados, esquemas; cobertura ≥ 90 % exigida),
  DAL `lib/dal/finance-recurring.ts`, acciones (re-chequean el rol y rechazan meses futuros) y pantallas `/app/finance/recurring`
  (lista, nuevo, editar, pausar, eliminar) más la tarjeta "Gastos recurrentes pendientes de {mes}" en `/app/finance` con aviso de meses anteriores sin confirmar.
  Si se borra el egreso confirmado, ese mes vuelve a quedar pendiente. Eliminar una plantilla conserva los egresos ya confirmados.
  Fecha del egreso: el día de la plantilla (editable dentro del mes); moneda y tipo de cambio se fijan al confirmar.
  - La RPC también rechaza plantillas pausadas, meses que no han empezado (hora de Lima) y una moneda distinta a la de la plantilla.
  - Deuda menor anotada: no hay acción "omitir este mes" (un mes sin factura, o meses de una plantilla pausada y reanudada, siguen
    apareciendo como atrasados hasta 12 meses); propuesta de ticket aparte.


### [x] SD-807 · feat(finance): automatic income from bookings and calendar
`M` · Depende: SD-305, SD-401, SD-803 · Review: `R+S`
- **Alcance**: reservas directas: al confirmar el pago se crea el ingreso (`source = booking`, `external_ref`
  = pago, idempotente). Airbnb/Booking: iCal solo trae fechas, así que cada estadía importada sin ingreso
  aparece en "Alquileres por completar" con limpieza sugerida. Ocupación de SD-804 descuenta bloqueos del dueño.
- **Criterios**
  - [ ] Reprocesar el mismo pago o el mismo evento iCal no duplica movimientos. Implementado y probado con Vitest;
        pgTAP `0021_finance_booking_income.test.sql` (89 asserts) verde en CI; migración y DAL en `main`.
- **Nota (SD-807, en revisión)**:
  - `confirm_payment(org, pago, fx?)` aprueba el pago y escribe el ingreso (`source = booking`, `external_ref` = id del pago,
    `created_by` nulo) en la misma transacción; el índice único `(org_id, source, external_ref)` impide un segundo ingreso.
    Monto = lo realmente pagado (no el total), fecha de cobro = día en Lima del registro del pago. Moneda extranjera: usa el
    tipo de cambio recibido o, si no, el último del libro de la organización; sin ninguno responde `22023` antes de cambiar
    nada y el dueño debe indicarlo. Cancelar una reserva confirmada conserva el ingreso (no hay reembolsos aún).
  - iCal: nada se escribe solo ni se infiere el importe. `list_ical_rentals_to_complete` (solo dueño) lista estadías Airbnb/Booking
    ya iniciadas sin ingreso; `complete_ical_rental` registra lo que el dueño escribe (+ limpieza sugerida opcional). Clave
    idempotente `ical:<sha256>` derivada en la BD; ni el UID ni su hash llegan al cliente. Una estadía cargada a mano con las mismas
    fechas también cuenta como completada. Sección «Alquileres por completar» en `/app/finance` (solo dueño).
  - Ocupación (SD-804): las noches con bloqueo manual salen de las disponibles; bloqueos de reserva/iCal no (son noches vendidas).
  - Fuera de alcance / propuestas: descartar bloqueos de canal que no son reservas (Airbnb «Not available»), saldo restante
    de una reserva más allá del pago aprobado, reembolsos.
  - Despliegue: aplicar la migración antes del deploy (reemplaza la firma de `confirm_payment`; ningún código desplegado la llama aún).
    `lib/database.types.ts` se editó a mano (sin Docker): regenerar con `npx supabase gen types` y verificar que no haya diff.


### [~] SD-900 · chore(workflow): single dev workflow, DB deploy with approval and recruiter-ready README
`M` · Depende: — · Review: `R+S`
- **Objetivo**: que el dueño intervenga solo cuando es imprescindible, que las migraciones lleguen a
  producción sin comandos manuales y que el repositorio público se lea como un proyecto profesional.
- **Alcance**: `docs/workflow.md` como proceso único para Claude Code y Codex (referenciado desde `AGENTS.md`
  y `CLAUDE.md`); regla de una migración por ticket y cambios aditivos; workflow `deploy-db.yml` con aprobación
  del dueño; protocolo de cierre «Te toca a ti»; `npm run where`; `docs/architecture.md`; README en inglés
  (el español pasa a `README.es.md`).
- **Criterios**
  - [x] `npm run where` indica rama, worktree, PR, CI, migraciones nuevas y siguiente paso.
  - [x] Las reglas de migración y el cierre «Te toca a ti» están en `AGENTS.md`, `supabase/CLAUDE.md` y la skill `ticket`.
  - [ ] Environment `supabase-production` con *Required reviewers*, secretos y variable configurados (pasos del dueño en
        `docs/workflow.md`).
  - [ ] Una ejecución manual de *Deploy database* queda en «Waiting» y el *Dry run* confirma que la base remota está al día.
- **Hecho**: proceso único, README/arquitectura, `npm run where` y despliegue con aprobación en PRs #44/#48.
- **Pendiente**: registrar configuración de `supabase-production` y ejecución manual en espera con dry run al día; sin evidencia en el repo para cerrar ambos criterios.

### [~] SD-901 · chore(workflow): automated pipeline with risk-based review
`M` · Depende: SD-900 · Review: `R+S`
- **Alcance**: cola de trabajo por lotes (`docs/cola.md`), decisiones del dueño (`docs/decisiones-pendientes.md`), guía del dueño
  (`docs/guia-dueno.md`), manual del coordinador (`docs/coordinador.md`), etiqueta de riesgo por PR y auto-merge de riesgo bajo
  (`.github/workflows/pr-risk.yml`, `scripts/lib/pr-risk.mjs`), Dependabot semanal.
- **Hecho**: cola, clasificación con tests, auto-merge condicionado y Dependabot en PR #64; excepción `risk:low` aprobada en AGENTS.md (PR #73).
- **Pendiente**: verificar protección de `main`, auto-merge y `AUTO_MERGE=true`, y registrar un PR de UI mergeado automáticamente (guía, «Configuración única»).
- **Siguiente**: SD-903 (versiones con `release-please`; `main` → demo, versión → clientes).
- **Criterios**
  - [x] Un PR que toca `supabase/`, `lib/dal/`, `actions.ts`, `package.json` o `.github/` queda `risk:high` (tests de `pr-risk`).
  - [ ] Un PR solo de UI con CI verde se mergea sin intervención (tras la configuración única).

## Fase 10 — Instalación por cliente (ADR 0010)

Orden: SD-1005 y SD-1006 son independientes. El resto sigue la cadena SD-1001 → SD-1002 → SD-1003 / SD-1007 → SD-1004.
SD-1008 y SD-1009 van después del flujo de reservas (Fase 4).

### [x] SD-1000 · docs: installation-per-client model
`S` · Depende: — · Review: `R`
- **Alcance**: [ADR 0010](adr/0010-installation-per-client.md); roadmap y README actualizados (SD-603, SD-604 y SD-704
  descartados o reemplazados; SD-502, SD-606, SD-702 y SD-703 ajustados; esta fase añadida). Id `00` a propósito: es el
  ticket documental que abre la fase y se cierra en el mismo PR.
- **Pendiente del dueño**: `CLAUDE.md` todavía describe el proyecto como «SaaS multi-tenant»; actualizarlo es decisión del
  dueño (es la configuración que leen los agentes).

### [~] SD-1001 · feat(routing): installation mode
`M` · Depende: — · Review: `R+S`
- **Alcance**: `DEPLOYMENT_MODE=installation` cambia qué sirve cada host:
  - el dominio raíz del cliente sirve **solo** su sitio público (`/sites/[host]/[lang]`);
  - `app.<dominio>` sirve el panel, `/login`, `/auth`, recuperación de contraseña **y todas las rutas `/api/*`**
    (cron de `docs/cron.md`, `/api/ical/[token]` y las futuras `/api/health` y `/api/whatsapp/webhook`);
  - cualquier otro host da 404, sin buscarlo en la base (hoy un host desconocido se trata como dominio propio).
  Archivos: `proxy.ts` (`resolveHost`, `isPlatformHost`, rutas sin reescritura), `lib/dal/public/site.ts`,
  `app/(platform)/page.tsx`, `app/sitemap.ts`, `app/robots.ts`, el enlace «Ver mi sitio» de `app/app/layout.tsx`,
  `siteOrigin` del cotizador (`lib/domain/quote-builder.ts`, llega con SD-402 / PR #46) y el cron de iCal.
  `NEXT_PUBLIC_SITE_URL` (`config/site.ts`, hoy con valor por defecto `https://saywalodges.com`) pasa a ser obligatoria en
  producción **en modo instalación** y debe ser el panel, `https://app.<dominio>` (`metadataBase` y redirect del reset de
  contraseña); en modo plataforma no se exige. `properties.custom_domain` se conserva
  solo como dato de la instalación. Sin `DEPLOYMENT_MODE` todo se comporta como hoy.
- **Criterios**
  - [x] Tests de `resolveHost` en ambos modos: raíz, `app.`, `www`, host desconocido (404) y rutas `/api/*`
        (`lib/domain/host-routing.test.ts` y `proxy.test.ts`).
  - [x] `/sites/*` sigue sin ser accesible como ruta literal, y `/login` y `/auth` no se sirven en el dominio del cliente
        (las cookies de sesión quedan en `app.`).
  - [x] Arrancar en producción, en modo instalación, sin `NEXT_PUBLIC_SITE_URL` (o con otro host que `app.<dominio>`)
        produce un error claro (`lib/env.test.ts`).
  - [ ] `saywalodges.com` servido como instalación nº 1 en producción (criterio heredado de SD-604). **Diferido**: exige que el
        dueño cambie la configuración y el dominio del proyecto actual.
  - [ ] `siteOrigin` del cotizador usa `siteHostFor`: sigue sin integrar en `lib/domain/quote-builder.ts`; PR #46 ya está en `main`.
- **Hecho**: enrutado puro con tests de ambos modos (`host-routing`, `proxy`), validación de URL de panel y «Ver mi sitio» en PR #50.
  Sin modo explícito se mantiene plataforma; 404 no refresca sesión. La instalación busca `custom_domain = ROOT_DOMAIN`.
  Sitemap/robots leen el host; API y cron se sirven en `app.`. SD-1002 configura dominio y callback Auth, con `www` redirigido a raíz.
- **Pendiente**: integrar `siteHostFor` en `siteOrigin` (dependencia SD-402 ya mergeada) y verificar Saywa como instalación nº 1 en producción.

### [~] SD-1002 · chore(ops): client install script and runbook
`M` · Depende: SD-1001 · Review: `R+S`
- **Alcance**: `scripts/install-client.mjs` + `docs/runbook-instalacion.md`: proyecto Supabase y migraciones,
  organización, propiedad y owner (Auth + `memberships role='owner'`, invitación), proyecto Vercel con variables y
  dominios, cron (`expire-holds`, `ical-sync`, con GitHub Actions como en `docs/cron.md`), pasos de Resend y variables de
  marca de los correos (`EMAIL_BRAND_NAME`, `EMAIL_FROM`; SD-1005). La service-role
  solo la usa este script, que ejecuta el dueño en su máquina; nunca la app (excepción registrada en ADR 0010 sobre ADR 0002).
- **Criterios**
  - [x] Núcleo puro con tests (validación de configuración, variables de Vercel, filas semilla): `scripts/lib/install-core.test.mjs`.
  - [x] `--dry-run` por defecto; `--apply` explícito; reintentable (estado en `.install/`, ignorado por git).
  - [ ] Una instalación de prueba se levanta desde cero solo con el script y el runbook; el owner entra al panel.
        **Pendiente del dueño**: exige cuentas reales (proyecto Supabase, Vercel Pro, dominio); no se pudo ejecutar contra
        servicios reales desde el entorno de desarrollo. Los endpoints de las APIs de Supabase/Vercel están sin verificar
        en vivo: al primer uso real, corregir lo que falle y marcar este criterio.
- **Hecho**: script/runbook y núcleo puro probado en PR #53; dry run por defecto, apply explícito y estado reintentable en `.install/`.
  Supabase se crea a mano: el script nunca crea recursos de pago. Owner confirmado sin contraseña, fijada por recuperación PKCE.
  Secretos solo en producción, sin previews de clientes; cron configurado manualmente. Excepción service-role: ADR 0010 sobre ADR 0002.
- **Pendiente**: instalación real desde cero y acceso del owner siguiendo el runbook; verificar endpoints Supabase/Vercel al primer uso real.

### [~] SD-1003 · ci: installation registry and multi-project DB deploy
`S` · Depende: SD-1002 · Review: `R+S`
- **Alcance**: `deploy/installations.json` (ids opacos y Environment; sin datos de clientes ni secretos);
  `deploy-db.yml` como *matrix* con un Environment por instalación y aprobación del dueño.
- **Criterios**
  - [x] El registro se valida y la matriz tiene un job por instalación; un id desconocido falla en vez de no desplegar nada
        (`scripts/lib/installations.test.mjs`, incluye el registro real).
  - [ ] Una ejecución contra dos instalaciones pide una aprobación por cada una (el job aplica migraciones de verdad; el «Dry run» es un paso previo). **Pendiente del dueño**: exige crear
        el segundo Environment con credenciales reales (runbook, paso 10); se comprueba la primera vez que haya un cliente.
- **Hecho**: registro validado y matriz con plan sin secretos y migrate secuencial, fallos independientes y selección por instalación (PR #54).
  Decisión: nombre/ref/dominio excluidos del registro público; `SUPABASE_PROJECT_ID` vive en cada Environment.
- **Pendiente**: ejecutar contra dos instalaciones reales y comprobar una aprobación por Environment (runbook, paso 10).

### [~] SD-1004 · feat(ops): central installation health
`M` · Depende: SD-1003 · Review: `R+S`
- **Alcance**: `/api/health` en `app.` (SD-1001), protegida con un secreto propio (`HEALTH_SECRET`, cabecera
  `Authorization: Bearer`, comparación en tiempo constante como `lib/cron-auth.ts`); devuelve versión, última migración y
  estado de los cron. Sin el secreto responde `401` vacío y no revela nada. Una tarea programada del vendedor consulta
  cada instalación del registro (SD-1003) y avisa por email si algo falla. Reemplaza la alerta pendiente de SD-606.
- **Criterios**
  - [x] Sin secreto o con secreto incorrecto → `401` sin cuerpo (tests: `app/api/health/route.test.ts`); `CRON_SECRET` no sirve.
  - [x] `health_snapshot()` solo para service_role, solo conteos (pgTAP `0024_health_snapshot.test.sql`).
  - [ ] Detener el cron de una instalación de prueba genera un aviso. **Pendiente del dueño**: exige crear el Environment
        `health-<id>` con `HEALTH_URL`/`HEALTH_SECRET` (secretos) e `INSTALLATION_ID` y probar la alerta (docs/health.md → «Probar que la alerta funciona»).
- **Hecho**: endpoint/RPC de lectura y monitor horario por instalación, tests Vitest/pgTAP `0024` y runbook `docs/health.md` (PR #55).
  `HEALTH_SECRET` distinto de `CRON_SECRET`; solo conteos y 401 vacío. Environment `health-<id>` sin reviewers para no bloquear el horario.
  Se mide efecto de cron: holds vencidos/calendarios sin intento reciente; sin calendarios no hay señal de iCal. Alerta por correo de GitHub al fallar el job.
- **Pendiente**: configurar Environment de salud y detener un cron de prueba hasta recibir el aviso (`docs/health.md`).

### [x] SD-1005 · feat(email): per-installation branding
`S` · Depende: SD-306 · Review: `R+S` (variables de entorno nuevas)
- **Alcance**: los correos hablan en nombre del alojamiento: `EMAIL_BRAND_NAME` (por defecto «Saywa Direct», así que nada
  cambia hasta configurarla) sustituye a la marca fija en asuntos, cabecera y pie (`{brand}` en `lib/email/messages.ts`);
  `EMAIL_POWERED_BY=true` añade «Con tecnología de Saywa Direct» al pie, solo si la marca es otra. La marca es **por
  despliegue**, no por propiedad: en una instalación hay una sola, el cron de iCal corre con service-role y no debe
  consultar la base solo para rotular un correo, y el script de alta (SD-1002) la fija junto con `EMAIL_FROM`.
  Límite conocido: una instalación con varias propiedades de nombres distintos obligaría a revisar esta decisión; las dos
  variables (`EMAIL_BRAND_NAME` y el nombre dentro de `EMAIL_FROM`) las mantiene alineadas el operador.
- **Criterios**
  - [x] El remitente visible lo fija `EMAIL_FROM` y la cabecera, el asunto y el pie muestran la marca configurada; sin
        «Powered by» salvo que se active (`lib/email/render.test.ts`, `send.test.ts`).
  - [x] Sin configuración, la salida es idéntica a la de antes (tests existentes sin cambios).
  - [x] La marca se limpia de caracteres de control (inyección de cabeceras) y se escapa en HTML.

### [ ] SD-1006 · feat(marketing): vendor sales site
`M` · Depende: — · Review: `R`
- **Alcance**: sitio comercial aparte (repo o proyecto Vercel propio) que reutiliza el trabajo del PR #45; oferta de
  instalación + 3 meses de garantía + mantenimiento mensual; enlace a la demo (SD-1007) y CTA a WhatsApp.
- **Criterios**
  - [ ] Ningún precio, cifra ni testimonio publicado sin aprobación del dueño; Lighthouse móvil ≥ 90 (el PR #45 ya logra 100).

### [~] SD-1007 · feat(demo): shared demo installation with nightly reset
`M` · Depende: SD-1002, SD-1003 · Review: `R+S`
- **Alcance**: instalación demo (una entrada más del registro de SD-1003) con datos ficticios (sin datos reales de Saywa),
  usuario de prueba con rol `staff`, banner «Demo: se reinicia cada noche», seed de demo propio y reseteo nocturno
  programado con GitHub Actions (como `docs/cron.md`).
- **Criterios**
  - [x] Cambios hechos en la demo desaparecen tras el reseteo: probado de punta a punta contra una base local (huésped y
        nombre alterados vuelven al estado inicial; el staff entra con la contraseña pública).
  - [x] El reseteo se niega a ejecutarse si el proyecto tiene otra organización además de la demo (probado: aborta con
        código 1 y no borra nada); datos y reglas con test (`scripts/lib/demo-data.test.mjs`).
  - [ ] La demo funciona en Vercel/Supabase reales y se resetea de noche. **Pendiente del dueño**: crear el proyecto Supabase,
        el de Vercel y el Environment `demo-reset` (docs/demo.md).
- **Hecho**: seed ficticio, staff, banner y reset nocturno 03:30 Lima con tests y prueba local de restauración/guardas (PR #56; `docs/demo.md`).
  Sin migración: borra org por cascada vía API service-role; proyecto separado de clientes, contraseña pública reimpuesta cada noche.
  Configuración demo carga `DEMO_MODE` y nunca `RESEND_API_KEY`; sin reservas de ejemplo. Usar CLI `supabase@2.122.0` como CI.
- **Pendiente**: crear Supabase/Vercel y Environment `demo-reset`, registrar demo y verificar funcionamiento/reset nocturno reales.

### [~] SD-1008 · feat(whatsapp): Cloud API client and webhook
`M` · Depende: SD-1001 · Review: `R+S`
- **Alcance**: `lib/whatsapp/` con el patrón de `lib/email/` (config, envío, modo simulación); credenciales por
  instalación en variables de entorno (token, phone number id, app secret); webhook `/api/whatsapp/webhook` en `app.`
  (SD-1001) con verificación de `X-Hub-Signature-256` y del token de suscripción; registro de estados de entrega; logs
  sin datos personales (`lib/log.ts`).
- **Criterios**
  - [x] Webhook con firma inválida → `401`; evento duplicado o tardío → sin efectos (`route.test.ts`, `webhook.test.ts`, pgTAP `0025`;
        probado además de punta a punta contra el servidor de desarrollo y la base local).
  - [x] En modo simulación nada sale a Meta y el envío queda registrado (`send.test.ts`).
  - [ ] Un envío real con el número de prueba de Meta y el registro del webhook en su panel. **Pendiente del dueño** (trámite por cliente: `docs/whatsapp.md`).
- **Hecho**: cliente, simulación y webhook firmado con estados monotónicos; Vitest/pgTAP `0025` y flujo local en PR #57 (`docs/whatsapp.md`).
  Tabla sin acceso anon/authenticated y RPC solo service-role. Solo plantillas, sin teléfonos guardados ni mensajes entrantes, sin reintentos por falta de idempotencia.
  `WHATSAPP_API_VERSION` obligatoria para enviar; `optIn: true` exigido por tipo, evidencia/comprobación real del consentimiento en SD-1009.
- **Pendiente**: registrar webhook en Meta y probar un envío real con su número de prueba por instalación.

### [~] SD-1009 · feat(whatsapp): booking templates and guest opt-in
`M` · Depende: SD-1008, SD-403, SD-405, SD-406 · Review: `R+S`
- **Alcance**: plantillas aprobadas por Meta (confirmación de reserva, recordatorio del adelanto antes de que venza el hold
  de SD-408, recordatorio de llegada, post-estadía); consentimiento (opt-in) del huésped para mensajes de WhatsApp,
  registrado al reservar en el checkout (SD-403) y separado del consentimiento de marketing de SD-602; recordatorios
  programados con GitHub Actions como `docs/cron.md`. Trámite de Meta por cliente (verificación del negocio, número,
  aprobación de plantillas): paso del dueño.
- **Criterios**
  - [x] Sin opt-in no se envía ningún mensaje (tests: pgTAP `0045`, `whatsapp-dispatch.test.ts`).
  - [ ] `orgId` y `bookingId` salen siempre del servidor (de la reserva cargada), nunca de un formulario, y el envío no vive en una server action de usuario
        (service-role solo en cron/webhook/RPC). Plazo de retención o purga de `whatsapp_messages` (`wamid` + reserva es dato personal indirecto, Ley 29733),
        mención en el aviso de privacidad de la transferencia a Meta y registro del opt-in con evidencia (fecha, texto mostrado).
  - [ ] Cada plantilla se prueba con el número de prueba de Meta. **Pendiente del dueño** (`docs/whatsapp.md`: plantillas a crear y activación).
- **Hecho**: opt-in con evidencia (texto canónico copiado por la BD), outbox idempotente y at-most-once, cron `whatsapp-dispatch`/`whatsapp-purge`,
  retención 365 d (D13), borrador de privacidad (D12). Simulación en no-producción; producción sin credenciales no envía.

### [x] SD-1010 · feat(whatsapp): automation rules and send queue
`M` · Depende: SD-1009 · Review: `R+S`
- **Alcance**: reglas configurables por el dueño («al confirmar la reserva», «N días antes de la llegada», «al salir»)
  que eligen una plantilla aprobada; cola de envíos idempotente (una fila por reserva y regla), horario permitido en
  `America/Lima` y ejecución programada como `docs/cron.md`.
- **Criterios**
  - [x] Ejecutar el programador dos veces no envía dos veces (pgTAP `0046` + Vitest `whatsapp-dispatch.test.ts`).
  - [x] Sin opt-in o con la regla apagada no sale ningún mensaje (pgTAP `0045`/`0046`).
- **Hecho**: `whatsapp_rules` + `set_whatsapp_rule` (solo dueño), ventana horaria en Lima y claim que respeta reglas; pantalla `/app/settings/whatsapp`. Migración aditiva.

### [x] SD-1011 · feat(whatsapp): owner alerts
`S` · Depende: SD-1009 · Review: `R+S`
- **Alcance**: avisos al número del dueño (reserva nueva, comprobante subido, conflicto de calendario), con el correo
  como respaldo si el envío falla.
- **Hecho**: `WHATSAPP_OWNER_PHONE` + plantillas `owner_*` (es); WhatsApp **además** del correo (nunca en su lugar: Meta aceptar no es entregar) para reserva nueva, comprobante y conflicto iCal (sin migración).
  **Pendiente del dueño**: crear las 3 plantillas en Meta y la variable (`docs/whatsapp.md`).

### [x] SD-1012 · feat(whatsapp): inbound inbox and auto-reply
`M` · Depende: SD-1010 · Review: `R+S`
- **Alcance**: guardar mensajes entrantes del webhook (retención definida, Ley 29733), bandeja simple en el panel y
  respuesta automática dentro de la ventana de 24 h con el enlace del cotizador. Sin IA en esta entrega.
- **Criterios**
  - [x] Un mensaje entrante nunca dispara más de una respuesta automática por ventana (pgTAP `0047`, `whatsapp-inbox.test.ts`).
- **Hecho**: `whatsapp_inbox`, `record_inbound_whatsapp` (atómico, una respuesta por remitente/24 h), STOP/BAJA retira el opt-in, bandeja `/app/whatsapp`, retención. Sin IA.

## Fase 11 — Comercialización

Plan completo: [`plan-comercial.md`](plan-comercial.md). SD-1006 (web de ventas) se reparte en SD-1110 a SD-1112.

### [x] SD-1101 · docs(adr): product core and customization levels
`S` · Depende: — · Review: `R`
- **Alcance**: ADR con los tres niveles (configuración, módulos, a medida detrás de interruptor) y la regla de no crear
  ramas ni copias por cliente; actualizar `CLAUDE.md` (aún dice «SaaS multi-tenant») con aprobación del dueño.

### [x] SD-1102 · refactor: white-label audit
`M` · Depende: SD-1101 · Review: `R+S`
- **Alcance**: quitar valores fijos de Saywa Lodges (`config/site.ts`, `lib/env.ts`, `lib/domain/site-theme.ts`,
  textos y metadatos); todo sale de la configuración de la instalación o de la base.
- **Criterios**
  - [x] Un test falla si «saywalodges» o «Saywa Lodges» aparece fuera de seeds, demo, tests y docs.
  - [x] Una instalación local con otro nombre y dominio no muestra la marca Saywa en sitio, panel ni correos.

### [x] SD-1103 · feat(settings): per-installation modules
`M` · Depende: SD-1101 · Review: `R+S`
- **Alcance**: interruptores por instalación (finanzas, guía privada, WhatsApp, pago en línea, CRM) leídos solo en
  servidor; un módulo apagado no aparece en la navegación y sus rutas y acciones responden 404.
- **Criterios**
  - [x] Con un módulo apagado, sus server actions y rutas no ejecutan nada (tests: `lib/modules-off.test.ts`).
- **Nota**: variable `MODULES_DISABLED` (lista separada por comas: `finance, guide, whatsapp, online_payments, crm`; vacío = todo
  encendido, así las instalaciones actuales no cambian). Un nombre desconocido falla al arrancar. Finanzas: `getFinanceContext` devuelve
  `null`; guía: acciones y rutas; WhatsApp: webhook 404; CRM: página de huéspedes. `online_payments` queda reservado hasta el lote 4.

### [x] SD-1104 · feat(demo): rich demo data and guided tour
`M` · Depende: SD-1007 · Review: `R`
- **Alcance**: seed ficticio con casas, 12 meses de reservas y finanzas, bloqueos de canales y guía; botón «Entrar a la
  demo» sin escribir contraseña; recorrido guiado de 5 pasos.
- **Hecho**: datos deterministas y validados, reset en orden de FK, acceso demo protegido por `DEMO_MODE` y recorrido
  bilingüe accesible con progreso local (este PR).

### [ ] SD-1105 · feat(site): legal pages and complaints book
`M` · Depende: — · Review: `R+S`
- **Alcance**: páginas editables de privacidad y términos, y Libro de Reclamaciones virtual (formulario público con
  límite por origen, constancia por correo y bandeja en el panel). El texto legal lo aporta cada cliente.

### [~] SD-1106 · docs: client manual, in-panel help and support intake
`S` · Depende: — · Review: `R`
- **Alcance**: manual del cliente (PDF y web), ayuda contextual en el panel, plantillas de incidencia y canal de soporte.
- **Criterios**
  - [x] Manual escrito en [`ayuda/`](ayuda/README.md): 26 capítulos cortos contrastados con rutas, formularios, diccionarios y navegación actuales; incluye roles, módulos opcionales, errores y marcadores de captura.
  - [x] Plantilla de incidencia y tiempos de soporte en [`entrega/`](entrega/README.md).
  - [ ] PDF y ayuda dentro del panel pendientes para SD-1421; las capturas aún son marcadores.

### [x] SD-1107 · chore(legal): license and contract templates
`S` · Depende: D9 · Review: `R`
- **Alcance**: `LICENSE` según D9, plantilla de contrato de licencia y mantenimiento (borrador para revisión legal) y
  nota en el README sobre el uso permitido del código.

### [ ] SD-1108 · feat(ops): full data export
`M` · Depende: — · Review: `R+S`
- **Alcance**: exportación completa de la instalación (solo dueño) en un archivo con CSV por tabla y fotos; prefijos de
  fórmula neutralizados como en SD-601.

### [x] SD-1110 · feat(marketing): vendor site base
`M` · Depende: D7, D8 · Review: `R+S` (toca `proxy.ts`)
- **Alcance**: modo `DEPLOYMENT_MODE=vendor` con rutas propias (404 en instalaciones), landing reutilizando el PR #45,
  botón «Probar demo» y CTA a WhatsApp. Lighthouse móvil ≥ 90.

### [x] SD-1111 · feat(marketing): packages, case study and lead form
`M` · Depende: SD-1110, D4, D10 · Review: `R+S`
- **Alcance**: paquetes y precios, caso Saywa Lodges, preguntas frecuentes y formulario de contacto con protección
  anti-abuso. Ningún precio, cifra ni testimonio sin aprobación del dueño.
- **Hecho**: paquetes Base/Pro sin precios, FAQ ampliada y formulario (zod, honeypot, tiempo mínimo, tope por IP, correo
  vía Resend al dueño). Caso Saywa Lodges **pendiente**: requiere datos y autorización del dueño.

### [x] SD-1114 · feat(marketing): demo by request and sample-website button
`S` · Depende: SD-1110, SD-1111 · Review: `R`
- **Alcance**: la web de ventas muestra el botón «Ver sitio de ejemplo» (enlace público a `VENDOR_DEMO_URL`, sin
  contraseña) y «Solicitar demo del panel» (WhatsApp o correo con mensaje prellenado). El panel demo tiene credenciales
  públicas, así que **no se enlaza**: el dueño comparte el acceso a quien lo pide.

### [ ] SD-1115 · feat(demo): showcase website that attracts direct bookings
`M` · Depende: SD-1007, SD-1104 · Review: `R`
- **Alcance**: que el sitio público de la demo («Casa Demo Valle») luzca como lo que HostStay entrega: fotos
  ilustrativas, textos de venta, espacios, servicios, distancias, tarifas y formulario de reserva, en es/en, sin datos
  de clientes reales. Es lo que se enseña a un comprador para que imagine su propio sitio.
- **Criterios**
  - [ ] Móvil Lighthouse ≥ 90; ningún dato real de Saywa Lodges ni de huéspedes; el reseteo nocturno lo restaura entero.

### [x] SD-1116 · fix(db): service_role usage on the private schema
`S` · Depende: — · Review: `R+S`
- **Alcance**: `grant usage on schema private to service_role` (migración aditiva). Los triggers con derechos del
  invocador (`finance_entries_related_guard`) fallaban con «permission denied for schema private» al escribir con la
  service-role en un proyecto Supabase nuevo; apareció al montar la demo de HostStay.

### [x] SD-1117 · fix(db): service_role can execute private.is_owner
`S` · Depende: SD-1116 · Review: `R+S`
- **Alcance**: `grant execute on function private.is_owner(uuid) to service_role`. Continuación de SD-1116: tras darle `usage`
  al esquema, el trigger de `finance_entries` seguía fallando con «permission denied for function is_owner» al escribir
  con la service-role (reseteo de la demo). Una sola función, sin abrir el resto de `private`.

### [x] SD-1125 · fix(seo): robots and sitemap on the client's own domain
`S` · Depende: — · Review: `R`
- **Alcance**: en modo platform, `robots.txt` y `sitemap.xml` respondían 404 en el dominio propio del cliente (`www.saywalodges.com`):
  `decideRoute` solo los dejaba pasar en los hosts de la plataforma. Ahora pasan en cualquier host (ya resuelven el host ellos mismos).
  Sitemap con `hreflang` es/en; descripción meta de cada villa recortada a ≤ 158 caracteres.
- **Hecho**: tests de enrutado, sitemap y robots. Guía del dueño para el alcance (Search Console, Business Profile, directorios):
  [`alcance-web.md`](alcance-web.md). Pendiente del dueño: enviar el sitemap en Search Console y la redirección 308 del apex.

### [x] SD-1127 · fix(vendor): the sales site needs no database credentials
`S` · Depende: — · Review: `R+S`
- **Alcance**: el preview de Vercel del proyecto `hoststay` fallaba en cada PR: todas sus variables eran solo de Production y el
  esquema de entorno exigía Supabase. En modo `vendor` las variables de Supabase ausentes toman valores inertes
  (`https://no-database.invalid`); el resto de modos las sigue exigiendo. Build y arranque verificados sin ninguna credencial.
- **Pendiente del dueño**: marcar Preview en 4 variables de configuración del proyecto `hoststay` y, opcional, borrar sus
  variables de Supabase (`docs/runbook-instalacion.md`).

### [x] SD-1129 · feat(stays): quick stay details (name first), also for Airbnb
`M` · Depende: — · Review: `R+S`
- **Alcance**: tabla `stay_details` (una fila por estadía: reserva web/manual o reserva iCal por `feed_id` + uid, que no cambia si
  se mueven las fechas) con nombre, WhatsApp, idioma, huéspedes, hora de llegada, pedidos especiales (chips cerrados), nota y
  fecha de recordatorio. El **nombre** es lo único que importa: los mensajes saludan con el primer nombre y sin él dicen «Hola».
  Escritura solo con `save_stay_details` (cualquier miembro; la base comprueba que la estadía es de su organización).
- **Airbnb**: el iCal trae el código de reserva (HM…) y los últimos 4 dígitos del teléfono; el importador los guarda sin pisar lo que
  el dueño escribió y la tarjeta ofrece «Abrir en Airbnb». Una reserva que sale del feed (cancelada) se lleva sus datos.
- **UI**: tarjeta con autoguardado (sin botón Guardar) en el detalle del calendario y en la ficha de la reserva; los datos de una
  reserva web/manual ya vienen rellenados; franja «Recordatorios · hoy y mañana» en el calendario.
- **Privacidad**: los datos no sobreviven a la estadía: se borran al salir la reserva de un feed no vacío, al desconectar el feed y
  por la purga diaria (`STAY_RETENTION_DAYS`, 180 días tras la salida; reservas canceladas a los 30). Un calendario vacío puntual
  de Airbnb no borra nada. El último guardado gana (sin control de versiones entre dos pestañas).
- **Compatibilidad**: si el código se despliega antes de aprobar la migración, el sync de iCal reintenta sin los dos datos extra
  (`finishWithFallback`) y no se detiene.
- **Hecho**: pgTAP `0048`, Vitest (dominio, DAL, acción, parser iCal, fallback).
- **Siguientes**: SD-1130 biblioteca de mensajes con variables; SD-1131 línea de tiempo de mensajes de la estadía (WhatsApp,
  copiar, correo, registro de envíos); SD-1132 «Hoy» (llegadas, salidas, pendientes); SD-1133 completar nombres desde el CSV de
  reservas de Airbnb por código HM; sugerencia de huésped que repite (con SD-601).

### [x] SD-1130 · feat(messages): message library with variables, ready to send per stay
`M` · Depende: SD-1129 · Review: `R+S`
- **Alcance**: biblioteca de mensajes del dueño (`message_templates`: 7 momentos de la estadía con texto de fábrica en es/en y hasta 6
  propios; solo se guarda lo que el dueño personaliza) y «datos de la casa» (`message_house_info`: horas, WiFi, código, ubicación,
  contacto, reglas). Variables `{saludo} {nombre} {villa} {llegada} {salida} {noches} {huespedes} {hora_checkin} {hora_checkout}
  {wifi_nombre} {wifi_clave} {codigo_puerta} {ubicacion} {contacto} {reglas} {pedidos}`; una variable desconocida no se guarda.
  Solo el dueño escribe (RPC `owner`); los miembros leen. Ajustes → Mensajes con chips de variables y vista previa.
- **Por estadía**: bajo los datos de la estadía (calendario y ficha de la reserva) cada mensaje sale completado con ese huésped:
  «Enviar por WhatsApp» (abre `wa.me` con el texto) o «Copiar» (Airbnb), con la etiqueta «Toca hoy». La línea cuyo dato falta se
  omite; la clave del WiFi y el código de la puerta solo desde 2 días antes de la llegada.
- **Calendario**: el primer nombre del huésped se ve en cada noche ocupada y en la lista de bloques.
- **Hecho**: pgTAP `0049`, Vitest (render, validación, DAL, acciones); probado en navegador. Guía: [`mensajes.md`](mensajes.md).
- **Siguientes**: SD-1131 (marcar enviados y línea de tiempo), SD-1132 («Hoy»), SD-1133 (CSV de Airbnb por código HM).

### [x] SD-1134 · feat(site): redesigned home (header, hero, availability bar, villas, amenities)
`M` · Depende: SD-1129 · Review: `R`
- **Alcance**: portada con el diseño cálido de referencia: cabecera sólida con marca en mayúsculas, 5 secciones principales (Inicio, Villas,
  Experiencias, Galería, Ubicación), icono de WhatsApp y «Reservar ahora»; héroe con titular serif, divisor de montañas, lema en cursiva, un solo
  botón («Explorar villas») y una foto enmarcada con leyenda (el primer destacado que escribió el dueño); **barra de disponibilidad** (llegada,
  salida, huéspedes) que lleva a la cotización con las fechas ya puestas (`/cotizar` ahora también acepta `guests`); sección «Elige tu manera de
  hospedarte» con tarjetas de foto por villa y una tarjeta aparte para el complejo completo (unidad compuesta); franja de 5 servicios con icono.
- **Estilo**: preset nuevo **«Valle Sagrado»** (verde `#1F4031`, terracota `#A5522D`, crema `#F7F2E8`) y par de fuentes **«Refinada»** (Playfair +
  Lora). Todo sale de datos del dueño (titular, lema, destacados, servicios, unidades): no se inventa ningún dato.
- **Pendiente del dueño**: elegir el preset en Sitio → Apariencia (no se toca la base de producción desde aquí).

### [x] SD-1135 · feat(calendar): pick stays across months, two months at a time
`S` · Depende: SD-421 · Review: `R`
- **Problema**: en el calendario del dueño no se podía elegir 31 dic → 2 ene: al cambiar de mes se borraba la llegada.
- **Alcance**: la selección se mantiene al navegar; con una unidad elegida se ven dos meses (lado a lado en escritorio, uno debajo del
  otro en móvil) y se leen sus bloques y precios; meses con nombre («diciembre 2026»), botón «Hoy» y el día de hoy marcado; barra fija
  con el resumen («31 dic → 2 ene · 2 noches · total según tarifas») y las acciones (bloquear, cambiar precio, cancelar). Cerrar el panel
  conserva las fechas. Sin cambios de BD: el exclusion constraint sigue siendo la única autoridad de disponibilidad.
- **Hecho**: Vitest (meses visibles, etiquetas, total, DAL de dos meses) y Playwright `e2e/calendar.spec.ts` (31 dic → 2 ene cambiando de mes).

### [x] SD-1136 · feat(calendar): Airbnb-style calendar and stay panel
`M` · Depende: SD-1135 · Review: `R`
- **Alcance**: cada estadía como barra continua con el nombre del huésped y el color del canal; rango elegido como banda continua; fines de
  semana diferenciados; precio por noche más legible; leyenda compacta.
- **Hecho**: cada semana es una fila y cada estadía una sola barra (de la mitad del día de llegada a la mitad del de salida) con el nombre del huésped y el
  color del canal; el día de hoy en círculo, días pasados atenuados, rango elegido sombreado y precio compacto (`$220`). Al tocar una estadía, ficha con
  estado, fechas, huéspedes, contacto (WhatsApp, llamar, correo, Airbnb), total, pagado y saldo, tarifa del sistema frente a la acordada y enlace a la
  reserva. Al elegir fechas, un solo panel con pestañas **Reserva | Bloquear | Precio**. Sin cambios de BD. Vitest (semanas, barras, precio compacto,
  enlace de WhatsApp) y Playwright (`e2e/calendar.spec.ts`: barra con nombre y ficha con saldo).

### [x] SD-1137 · feat(calendar): register a booking from the calendar
`M` · Depende: SD-1135 · Review: `R` + seguridad (BD, dinero)
- **Alcance**: tercera acción «Registrar reserva» en la barra de selección. Todo opcional salvo las fechas: nombre, personas, teléfono, correo,
  canal, notas, «recordarme el día…» y **cuánto pagó** (efectivo, Yape, Plin, transferencia → pago en Finanzas).
- **Precio**: el servidor calcula y muestra el precio según las tarifas; el dueño puede cambiarlo por un precio acordado (decisión del dueño,
  2026-12-11). Excepción a «nunca aceptar montos del cliente» solo para el dueño autenticado: ADR nuevo, RPC transaccional `owner` que guarda
  el precio calculado y el acordado. El correo deja de ser obligatorio en la reserva manual.
- **Hecho**: RPC `create_calendar_booking` (solo dueño; ADR [0020](adr/0020-owner-agreed-price.md)): la reserva nace `confirmed` y sin caducidad, con
  `quoted_total_cents` (calculado) y `total_cents` (acordado); sin correo no hay fila de huésped (`bookings.guest_id` admite nulo, el nombre queda en
  `guest_name`) y no se encola ningún correo al huésped; el pago inicial pasa por `record_manual_payment` (ingreso en Finanzas) y nombre, personas,
  teléfono, nota y recordatorio por `save_stay_details`. pgTAP `0051`, Vitest (esquema, DAL) y Playwright (`e2e/calendar.spec.ts`).
- **Fuera de alcance**: el canal de la reserva (añadido en SD-1139); el correo del formulario manual se resuelve en SD-1145.

### [x] SD-1138 · feat(email): daily owner digest
`S` · Depende: SD-1137 · Review: `R`
- **Alcance**: correo diario a las 7:00 (Lima) al dueño: llegadas y salidas de hoy y mañana, recordatorios del día y saldos por cobrar.
  Reutiliza el cron autenticado y `lib/email`. El correo de llegada al huésped (`EMAIL_ARRIVAL_DAYS`) ya existe.
- **Hecho**: ruta `POST /api/cron/owner-digest` (cada 15 min con las demás; un correo por organización y día desde las 7:00 Lima) con la tabla
  interna `owner_digest_runs` y las RPC `cron_claim_owner_digest` / `cron_settle_owner_digest` (solo `service_role`). Contenido: llegadas y salidas de
  hoy y mañana (todos los canales; sin reservas pendientes de pago), recordatorios de hoy y saldos por cobrar de reservas directas confirmadas
  (hasta 25 por sección); sin nada que contar no se envía. Plantilla `ownerDigest` es/en, reintentos (3) y clave de idempotencia por organización,
  día y destinatario. pgTAP `0052`, Vitest (DAL, ruta, plantilla). Detalle operativo en `docs/cron.md`.
- **Fuera de alcance**: elegir la hora o desactivar el resumen desde el panel; el resumen siempre sale en español.

### [x] SD-1139 · feat(calendar): booking channel and reservation code
`M` · Depende: SD-1137 · Review: `R+S`
- **Alcance**: canal Directo (predeterminado), Airbnb, Booking u Otro y código de reserva opcional al registrar desde el calendario.
- **Hecho**: columnas `channel` y `channel_ref` inmutables, código normalizado y validado; pagos manuales con el canal de la reserva
  en Finanzas. Calendario con color del canal, panel y detalle con canal/código y enlace Airbnb; borradores de Luma con los mismos
  campos. RPC compatible para reservas directas antes de aprobar la migración y error amable para canales aún no disponibles.
  Vitest, pgTAP `0054` (más regresión `0051`) y Playwright `e2e/calendar.spec.ts`.
- **Fuera de alcance**: el resumen diario del dueño aún etiqueta las reservas registradas como directas; editar el canal después
  de guardar; comisiones. `confirm_payment` conserva su canal directo para reservas web.

### [x] SD-1142 · feat(assistant): owner chat assistant "Killa"
`M` · Depende: SD-1137, SD-1138 · Review: `R+S`
- **Alcance**: asistente flotante del dueño con consultas gratuitas predefinidas e IA configurable, cuota mensual por organización y borradores de reserva confirmados por el dueño.
- **Hecho**: módulo `assistant`, configuración de nombre/modelo/límite, SDK oficial Anthropic con herramientas validadas, lectura con sesión/RLS y ledger por RPC; tarjetas de estadías, saldos y borradores que reutilizan `createCalendarBookingAction`. Conversación solo en memoria del cliente. ADR 0021 y guía `docs/assistant.md`; Vitest y pgTAP `0053`.
- **Fuera de alcance**: canal WhatsApp, notas de voz, bloquear fechas/pagos vía chat, historial de conversación e interfaz en inglés.

Nota: SD-1143 cambia el nombre predeterminado a Luma y habilita texto gratuito; SD-1142 conserva su nombre histórico.

### [x] SD-1145 · feat(bookings): optional guest e-mail in the manual booking form

- **Hecho**: correo opcional también en `/app/bookings/nueva`, con nombre obligatorio, normalización a null,
  validación si se indica correo y aviso durante el despliegue si la RPC antigua aún lo exige.
- **Base de datos**: misma firma y permisos de `create_manual_booking`; sin correo no se crea una ficha de huésped,
  se conserva el nombre/teléfono y se omiten los avisos al huésped. Los avisos al dueño siguen encolándose.
  Se recrean `create_manual_booking` (correo opcional y rechazo de caracteres invisibles, bidi y de control),
  `confirm_payment` y `record_manual_payment` (`v_guest := coalesce(v_guest, b.guest_name)` para conservar el
  nombre en Finanzas), y `private.enqueue_booking_email` (omite `received`/`confirmed`/`rejected` si `guest_id` es null).
- **Verificación**: Vitest de validación, DAL y acción; pgTAP de RPC, permisos, notificaciones y pagos;
  Playwright del formulario manual sin correo y del calendario.
- **Fuera de alcance**: public checkout stays e-mail-required (el checkout público sigue exigiendo correo).

### [x] SD-1143 · feat(assistant): rename Luma, free typing and noise handling
`M` · Depende: SD-1142 · Review: `R+S`
- **Alcance**: nombre configurable Luma y texto siempre disponible, sin clave API para consultas rápidas.
- **Hecho**: router puro con normalización, consultas rápidas, saludos y detección conservadora de ruido; hasta cuatro
  sugerencias como botones accesibles. IA solo tras las rutas locales, límite de 500 caracteres y prompt para temas ajenos.
  Pruebas Vitest de rutas, orden, cuota y configuración; Playwright sin clave. Sin migración ni nuevas dependencias.
- **Fuera de alcance**: rate limit per minute, conversation memory, voice.

### [ ] SD-1112 · feat(marketing): SEO content
`S` · Depende: SD-1110 · Review: `R`
- **Alcance**: páginas por intención de búsqueda, metadatos, Open Graph, sitemap y datos estructurados.

### [x] SD-1113 · feat(marketing): HostStay brand identity and vendor site redesign
`M` · Depende: SD-1110, D4, D7, D8 · Review: `R`
- **Alcance**: identidad visual B2B propia para HostStay, landing móvil con propuesta, funciones, comparación,
  puesta en marcha, demo opcional, preguntas frecuentes y CTA por canales configurados; sin precios, cifras,
  testimonios ni material de clientes. SEO de marca con metadata, Open Graph, favicon y datos estructurados.
- **Verificación**: lint sin errores (3 avisos preexistentes), `typecheck`, 136 archivos / 1746 pruebas Vitest
  (incluido `lib/white-label.test.ts`), build vendor y Lighthouse móvil 100/100/100 en rendimiento,
  accesibilidad y SEO. OG/icon responden 200 solo en el host vendor; otros hosts reciben 404.

### [ ] SD-904 · chore(workflow): GitHub issues and project board
`S` · Depende: — · Review: `R`
- **Alcance**: un issue por ticket abierto del roadmap con hito y etiquetas, tablero público, plantillas de issue y
  regla «el PR cierra su issue».

### [ ] SD-1201 · feat(marketing): tracked links and booking attribution
`M` · Depende: — · Review: `R+S`
- **Alcance**: enlaces con parámetros `utm_*` y código de campaña que el panel genera por publicación; el sitio público
  guarda el origen (red, campaña, publicación) en la cotización y la reserva, sin cookies de seguimiento de terceros.
  Reporte en finanzas/reportes: visitas, cotizaciones, reservas e ingresos por red y por publicación.
- **Criterios**
  - [ ] Una reserva creada desde un enlace con `utm_source` queda atribuida a ese origen (el servidor la lee; nunca se acepta del cliente como monto).
  - [ ] Sin parámetros, la reserva queda como «directo» y nada falla.

### [ ] SD-1202 · feat(site): link-in-bio page
`S` · Depende: SD-1201 · Review: `R`
- **Alcance**: página pública liviana (`/enlaces`) para Instagram y TikTok con casas, fechas especiales, WhatsApp y
  cotizador, con enlaces ya etiquetados. Módulo apagable desde `MODULES_DISABLED`.

### [ ] SD-1203 · feat(marketing): AI content studio (calendar of posts)
`L` · Depende: SD-1201 · Review: `R+S` · Quién: Claude (prompts, límites) + Codex (pantalla)
- **Alcance**: el panel arma el calendario mensual de contenido con datos reales (fotos, casas, fechas libres, fechas
  especiales, reseñas): texto es/en, hashtags, guion de Reel de 15–30 s y fotos sugeridas. El dueño aprueba y exporta
  (CSV compatible con Metricool/Buffer y texto copiable). **No publica** en redes: la publicación la hace una
  herramienta externa. Tope de generaciones por organización y sin enviar datos personales de huéspedes al modelo.
- **Criterios**
  - [ ] Ningún huésped, email ni teléfono entra al prompt (test).
  - [ ] Una generación fallida muestra error genérico y no consume cuota.

### [ ] SD-1204 · feat(marketing): reviews and returning-guest campaigns
`M` · Depende: SD-601, SD-1201 · Review: `R+S`
- **Alcance**: solicitud de reseña en Google tras el check-out, cupones por campaña o referido (medibles en finanzas) y
  campañas a huéspedes anteriores solo con consentimiento registrado.
- **Criterios**
  - [ ] Sin consentimiento, el huésped no recibe ninguna campaña (test).
  - [ ] Un cupón no se canjea dos veces ni fuera de su vigencia (pgTAP).

### [ ] SD-1205 · feat(finance): «Airbnb vs. directo» dashboard
`M` · Depende: SD-1201, SD-419 · Review: `R`
- **Alcance**: tablero con ingresos, comisión pagada a plataformas y ahorro por reserva directa, por mes y por casa.

### [ ] SD-1206 · feat(pricing): price suggestions
`M` · Depende: SD-421 · Review: `R+S`
- **Alcance**: avisos de fechas con baja ocupación o alta demanda y una propuesta de ajuste que el dueño aprueba;
  nunca cambia precios solo.

## Fase 12 — Inventario de la casa (pedido del dueño, 2026-11-23)

Objetivo: que cada villa y cada espacio (habitación, cocina, piscina, patio, jardín, zona de parrilla) tenga su
inventario: hoja impresa para pegar en la pared, vista en línea para el huésped dentro de la guía privada y
control al check-out de lo que falta o se rompió. Reutiliza unidades y espacios (SD-211), áreas comunes y la guía
privada con token y contraseña (PP-08, PP-10); no crea otra forma de acceso del huésped.

Decisiones de diseño:
- **Sin logo de Airbnb** en la hoja impresa ni en la web: es marca registrada de un tercero y su uso sugeriría una
  afiliación que no existe. La hoja lleva el logo y los colores del alojamiento (tema del sitio) y un QR a la guía.
- El inventario **no es público**: solo lo ven el equipo y el huésped con acceso a la guía privada. Publicar en la
  web abierta qué objetos de valor hay en la casa facilita robos.
- El costo de reposición es dato privado del dueño: nunca sale en la hoja ni en la guía del huésped.
- **Sirve para cualquier tipo de alojamiento**, no solo villas: el inventario cuelga de la *unidad reservable*
  (villa, casa, departamento, habitación, cabaña) y de sus espacios. «Villa» en este documento es solo el ejemplo
  de Saywa Lodges; la UI usa el nombre de cada unidad y nunca escribe «villa» fijo.
  - Departamentos: suelen no tener áreas comunes propias. Si el edificio tiene piscina o gimnasio compartidos con
    otros vecinos, no se inventarían (no son del anfitrión); como mucho, una nota en la guía.
  - Varios departamentos con la misma distribución: «copiar inventario» entre unidades (SD-1302) evita cargarlo N
    veces. Plantillas por tipo de espacio (cocina, baño, dormitorio) como mejora posterior.
  - Departamentos en direcciones distintas: cada uno es su propia unidad; agruparlos por edificio o zona depende
    de SD-214 (varias ubicaciones por instalación) y no bloquea este lote.

### [x] SD-1301 · feat(db): inventory items per unit and space
`M` · Depende: SD-211 · Review: `R+S` · Quién: Claude
- **Alcance**: tabla `inventory_items` (`org_id`, unidad, espacio opcional o área común, nombre es/en, cantidad,
  categoría, consumible sí/no, visible para el huésped sí/no, orden, nota, costo de reposición en céntimos +
  `currency` solo para el dueño). RLS: el equipo lee; el dueño y el staff con permiso editan; lectura del huésped
  solo mediante la sesión de la guía privada (RPC), sin columnas de costo. Los espacios que hoy no existan como
  área común (piscina, patio, jardín, parrilla) se modelan sin duplicar los existentes.
- **Criterios**
  - [x] Otra organización no lee ni escribe inventario ajeno; el huésped sin sesión de guía no lee nada (pgTAP 0050).
  - [x] El costo de reposición vive en `inventory_item_costs` (solo el dueño) y no sale por ninguna ruta pública ni de la guía (pgTAP 0050).
- **Hecho**: migración `20261123120000_inventory_items.sql`, RPC `read_house_inventory`. El ancla es la unidad **o** el espacio
  (nunca ambos); los enlaces de la guía son por organización, así que el huésped ve el inventario de toda la propiedad hasta que
  SD-1304 los asocie a una unidad. Tipos (`lib/database.types.ts`) los regenera SD-1302.

### [x] SD-1302 · feat(dashboard): inventory editor per villa and space
`M` · Depende: SD-1301 · Review: `R` · Quién: Codex
- **Alcance**: en el panel, por unidad (villa, departamento, habitación) y por espacio: agregar, editar, ordenar y ocultar objetos; carga rápida
  (una línea por objeto, «12 platos») y copiar el inventario de un espacio a otro parecido (Villa I → Villa II).
  Importación CSV opcional siguiendo el asistente de SD-420. Textos es/en en `dictionaries/`.

### [x] SD-1303 · feat(dashboard): printable inventory sheet
`S` · Depende: SD-1302 · Review: `R` · Quién: Codex
- **Alcance**: hoja A4 por espacio o por unidad, lista para imprimir y pegar en la pared: logo y colores del
  alojamiento, nombre del espacio, objetos y cantidades, idioma es/en o ambos, y QR a la guía privada. Impresión
  con CSS del navegador, sin dependencias ni generación en servidor (mismo enfoque que PP-10).
- **Criterios**
  - [x] Ni el costo de reposición ni las notas internas aparecen en la hoja (mapeo puro con allowlist y tests; se excluyen también objetos ocultos al huésped).
  - [x] Hoja A4 por espacio o unidad desde el editor, es/en/ambos, logo y colores del alojamiento; cada espacio empieza en página nueva sin salto final.
  - [x] Misma sesión owner/staff y alcance org/propiedad que el editor; unidades ajenas devuelven no encontrado.
  - [x] Sin dependencias ni migraciones. No se imprime enlace/QR: los enlaces actuales son por organización, sin unidad, y solo conservan el hash del token; no hay URL recuperable ni helper QR.

### [ ] SD-1304 · feat(guide): inventory inside the private guest guide
`S` · Depende: SD-1301 · Review: `R+S` · Quién: Codex (+ revisión de Claude)
- **Alcance**: sección «¿Qué hay en la casa?» en la guía privada, agrupada por unidad y espacio, solo con objetos
  marcados como visibles y solo de la unidad reservada (más áreas comunes). Mismas reglas de sesión, revocación,
  noindex y sin caché compartida que PP-08.
- **Criterio obligatorio**: un huésped con enlace de la villa A no ve el inventario de la villa B. Hoy los enlaces son por organización
  (SD-1301), así que este ticket asocia el enlace a una unidad antes de mostrar nada. Al borrar una unidad, los objetos de sus espacios
  quedan como área común: SD-1302 avisa y deja revisarlos.

### [ ] SD-1305 · feat(ops): check-out inventory check
`M` · Depende: SD-1302 · Review: `R+S` · Quién: Claude (BD) + Codex (pantalla)
- **Alcance**: al terminar una estancia, el staff abre la lista de su unidad desde el celular, marca lo que falta
  o está roto con foto y nota, y queda guardado en la estancia (evidencia para reclamar a Airbnb o al huésped).
  Lista de reposición de consumibles. Opcional: registrar el costo como gasto en finanzas.
- **Criterios**
  - [ ] Las fotos usan Storage privado con las mismas reglas que comprobantes; sin URL pública.

## Fase 14 — Negocio, errores y venta (plan 2026-11-24)

Origen: [`plan-negocio-hoststay.md`](plan-negocio-hoststay.md) (evidencia de cada error, precios, contrato, marketing y
tutoriales). Los marcados «dueño» no tienen código: el agente prepara el texto o la lista y el dueño ejecuta.

### [ ] SD-1401 · fix(ops): booking-emails cron answers 500 and the workflow is noisy
`S` · Depende: — · Review: `R+S` · Quién: Claude (+ dueño: variables de Vercel)
- **Evidencia**: 15 eventos `cron.booking_emails.not_configured` desde el 2026-11-20; *Scheduled crons* falló en 10 de las últimas 12 ejecuciones.
- **Alcance**: (dueño) cargar en `saywalodges` las variables de correo que exige la ruta y redeploy; (código) que `/api/health`
  informe «correo sin configurar» y que un fallo de una ruta no pinte rojas las otras tres del workflow.
- **Criterios**
  - [ ] Dos ejecuciones seguidas de *Scheduled crons* con las 4 rutas en verde.
  - [ ] Una instalación sin `RESEND_API_KEY` aparece como «degradada» en health con un código cerrado, sin revelar valores.

### [ ] SD-1402 · ci(vercel): the `hoststay` preview must not fail
`S` · Depende: — · Review: `R+S` (variables de entorno) · Quién: Claude
- **Evidencia**: build de `hoststay` en PRs: `Invalid environment configuration` (faltan variables de Supabase); producción sí despliega.
- **Alcance**: `DEPLOYMENT_MODE=vendor` también en *Preview* del proyecto (clic del dueño) o *Ignored Build Step* como `hoststay-demo`;
  test que impida construir el modo vendor exigiendo credenciales de BD (continuación de SD-1127).
- **Criterios**
  - [ ] El check «Vercel – hoststay» pasa en un PR de prueba y en el de release-please.

### [ ] SD-1403 · chore(deps): triage Dependabot (#149 and majors #70, #71, #72)
`S` · Depende: — · Review: `R` · Quién: Claude
- **Alcance**: mergear #149 con CI verde; probar cada mayor (`@types/node` 26, `eslint` 10, `typescript` 7; este último con CI en rojo)
  en su rama y mergear o cerrar con motivo; Dependabot agrupa mayores y los abre una vez por trimestre.
- **Criterios**
  - [ ] Ningún PR de Dependabot con más de 14 días sin decisión.

### [x] SD-1404 · chore(release): merge release 1.1.0 and fix the release PR checks
`S` · Depende: SD-1402 · Review: `R` · Quién: Claude
- **Alcance**: #127 con todos los checks (incluido `hoststay`) en verde y mergeado; documentar por qué el CI del PR de release quedó en `action_required`.
- **Criterios**
  - [x] Existe la etiqueta `v1.1.0` y el CHANGELOG la lista (2026-12-22, #127 reabierto para disparar CI, tres checks requeridos en verde; `Vercel – hoststay` sigue fallando, ver SD-1402).

### [ ] SD-1405 · chore(repo): duplicated « 2» files
`S` · Depende: — · Review: `R` · Quién: dueño (borrar) + Claude (`.gitignore`)
- **Evidencia**: 5 archivos sin seguir en la carpeta principal; `textarea 2.tsx`, `units 2.ts`, `rooms_to_spaces 2.sql` son idénticos al original;
  `seed-local-storage 2.mjs` y `property_theme_and_content 2.sql` difieren (revisar con `diff` antes de borrar).
- **Alcance**: borrar tras revisar; `.gitignore` y un test de CI que falle si hay un archivo `* 2.*` en `supabase/migrations/`.
- **Criterios**
  - [ ] `git status` limpio y `supabase db reset` local sin versiones duplicadas.

### [ ] SD-1406 · fix(ops): database before code, and reads that degrade
`M` · Depende: — · Review: `R+S` · Quién: Claude
- **Evidencia**: `PGRST205` (21-nov) y `42501` en `getShowcaseUnits` (19-nov, 53 peticiones) por código desplegado antes de su migración.
- **Alcance**: regla en `workflow.md` y plantilla de PR («migración aplicada antes de mergear»); lecturas que usan tablas nuevas devuelven vacío y registran un evento en vez de 500.
- **Criterios**
  - [ ] Test: con la tabla ausente la página responde 200 con estado vacío.

### [~] SD-1407 · fix(proxy): paths with `%5C` answer 404, not 500
`S` · Depende: — · Review: `R+S` (`proxy.ts`) · Quién: Codex
- **Evidencia**: `Cannot find module './.next/server/pages/login%5C.js'` en `saywalodges` y `hoststay`.
- **Criterios**
  - [ ] `GET /login%5C` responde 404 en el sitio, el panel y el modo vendor (test en `proxy.test.ts`). 2026-12-22: en producción ya no da 500 (`www.saywalodges.com/login%5C` → 307); falta el test.

### [ ] SD-1408 · docs(db): document the Supabase advisor warnings as intentional
`S` · Depende: — · Review: `R+S` · Quién: Claude
- **Alcance**: en `docs/` y con `COMMENT ON` en las tablas: por qué 10 tablas tienen RLS sin política (solo servicio), por qué las RPC `SECURITY DEFINER` son ejecutables y cómo cada una valida host, token o membresía; índices en las claves foráneas que se consultan.

### [ ] SD-1409 · chore(ops): Supabase Pro in a new HostStay organization (owner)
`S` · Depende: D21 · Quién: solo dueño
- **Alcance**: crear la organización, plan Pro, mover `saywa-lodges` y `hoststay-demo`, activar protección de contraseñas filtradas, comprobar el primer backup.
- **Criterios**
  - [ ] `Database → Backups` muestra un backup diario y no hay avisos de pausa.

### [ ] SD-1410 · docs(legal): contract v2 and HostStay legal texts
`M` · Depende: D14, D15, D16 · Review: `R` · Quién: Codex (borrador) + abogado
- **Alcance**: contrato con costos de terceros, ajuste anual, escalera de impago, SLA, salida y traspaso; términos y privacidad de la web de ventas.
- **Criterios**
  - [ ] Un abogado peruano lo revisó y su versión queda fechada en `docs/legal/`.

### [ ] SD-1411 · docs(sales): quote template and per-installation cost sheet
`S` · Depende: D15 · Review: `R` · Quién: Codex
- **Alcance**: plantilla de proforma (por plan, PEN, IGV, hitos de pago) y hoja de costos mensuales por instalación (fuera del repositorio público: sin datos de clientes).

### [ ] SD-1412 · docs(marketing): sales kit
`S` · Depende: — · Review: `R` · Quién: Codex
- **Alcance**: guion de demo, objeciones, calendario de 30 días de contenido (Reels, LinkedIn, grupos) y mensajes de seguimiento en `docs/marketing/`.

### [ ] SD-1413 · feat(marketing): sales-site measurement without third-party cookies
`S` · Depende: SD-1110 · Review: `R+S` · Quién: Codex
- **Alcance**: contar visitas, clics a WhatsApp y solicitudes de demo con analítica sin cookies; sin datos personales en eventos.
- **Criterios**
  - [ ] Ningún evento lleva nombre, correo ni teléfono (test).

### [ ] SD-1420 · docs(help): scripts and written guides for 26 chapters
`M` · Depende: — · Review: `R` · Quién: Codex
- **Alcance**: `docs/ayuda/NN-slug.md` por capítulo (guion, pasos, texto en pantalla, capturas de la demo y subtítulos), según la lista de la sección 5.4 del plan. Prioridad: capítulos 1–7 y 26.

### [ ] SD-1421 · feat(dashboard): Help page inside the panel
`M` · Depende: SD-1420, SD-1106 · Review: `R` · Quién: Codex
- **Alcance**: `/app/ayuda` con buscador, video no listado incrustado y guía escrita; enlace «¿Cómo se hace?» por pantalla; módulo apagable por instalación. Sin dependencias nuevas.
- **Criterios**
  - [ ] Las rutas de ayuda requieren sesión; los enlaces de video son configurables por instalación.

### [ ] SD-1422 · chore(content): record and publish the tutorial videos (owner)
`M` · Depende: SD-1420 · Quién: dueño
- **Alcance**: grabar con la demo, subtítulos, YouTube no listado y pegar los enlaces en la configuración. Orden en la sección 5.4.

### [ ] SD-1430 · docs(ops): billing and tax guide (owner + accountant)
`S` · Depende: D17 · Quién: dueño
- **Alcance**: RUC, régimen, emisión de facturas y control de IGV; resultado: una página de procedimiento sin datos sensibles.

### [x] SD-1431 · docs(ops): onboarding checklist and delivery record
`S` · Depende: — · Review: `R` · Quién: Codex
- **Alcance**: checklist de 9 pasos de la sección 7.5, plantilla de acta de entrega, correo de bienvenida y seguimiento a 7, 30 y 90 días; enlaza `runbook-instalacion.md`.
- **Criterios**
  - [x] [`Checklist`](entrega/checklist-incorporacion.md) con nueve pasos, responsables, evidencia y enlaces al runbook y manual.
  - [x] [`Acta`](entrega/acta-de-entrega.md) con marcadores, verificaciones, módulos y garantía; marcada como borrador para revisión de abogado.
  - [x] Bienvenida, seguimiento a 7/30/90 días, incidencia y guion de demo de 20 minutos sobre la instalación ficticia, reunidos en [`entrega/`](entrega/README.md).
  - [x] Sin precios publicados, datos reales de huéspedes ni cambios de código o base de datos.

### [ ] SD-1432 · chore(ops): external uptime check and cron failure alerts
`S` · Depende: SD-1401 · Review: `R+S` · Quién: Claude + dueño
- **Alcance**: monitor externo gratuito sobre `/es` y `/api/health`; alerta por correo o WhatsApp del dueño cuando un cron falle dos veces seguidas.

### [ ] SD-1440 · chore(ops): technical close-out of Saywa Lodges (owner + Claude)
`M` · Depende: SD-1401, SD-1409 · Quién: dueño + Claude
- **Alcance**: host `app.<dominio>`, variables, Resend, secretos de cron, *Installation health* «healthy», reserva de prueba y go-live según [`lanzamiento-saywa-lodges.md`](lanzamiento-saywa-lodges.md).
- **Criterios**
  - [ ] Una reserva real pagada por el sistema y una semana sin alertas.

### [ ] SD-1441 · chore(content): house data and photos (owner)
`M` · Depende: — · Quién: dueño
- **Alcance**: descripciones es/en, camas, tarifas, fechas especiales e inventario de Villa completa, Casa 1 y Casa 2; fotos por espacio.

### [ ] SD-1442 · chore(marketing): Saywa Lodges reviews and social profiles (owner)
`S` · Depende: SD-1440 · Quién: dueño
- **Alcance**: Google Business Profile, Instagram profesional, TikTok, Facebook; pedir reseña a cada huésped con el mensaje de post-estadía.
- **Criterios**
  - [ ] 3 reseñas en Google y 10 publicaciones antes de armar el caso de éxito.

## Propuesta de ticket fuera del alcance actual

- **Mantenimiento de dependencias y revisión de avisos de seguridad** (convertido en SD-705): `npm audit` durante SD-206
  reportó 9 paquetes con avisos (incluido Next.js 16.2.6 con severidad crítica). Las versiones afectadas
  coinciden con `main`; el complemento de cobertura no introduce esos avisos. Evaluar exposición real,
  actualizar dependencias y verificar rutas/host/auth en un ticket propio, antes de ampliar la publicación.
  Informe consultado el 2026-10-23; no se ejecutó `npm audit fix` ni actualizaciones generales en SD-206.

## Prioridad del dueño — Guía privada y video de portada (2026-11-04)

Entrega integrada PP-08/09; especificación en `docs/plan-personalizacion-premium.md` y ADR 0018.
No cambia los estados de los demás tickets ni su trabajo guardado.

### [x] PP-08 · feat: private house guide
- Editor owner en `/app/site/guide`: títulos, instrucciones, pasos, secciones ordenables/ocultables e imágenes privadas.
- Borrador/publicación con control de concurrencia. Enlaces aleatorios con contraseña, vencimiento y revocación.
- Huésped en `/{lang}/guia/{token}` sin cuenta; contenido e imágenes comprueban sesión/publicación/revocación.
- Límites persistentes de intentos y sesiones, noindex/no-referrer y sin caché compartida.
- Verificado con unitarios, pgTAP y flujo HTTP local. Despliegue pendiente de aprobar la migración por el workflow.

### [x] PP-09 · feat: hero video
- Owner sube y previsualiza video privado en `/app/site/appearance`; elige foto o video y publica explícitamente.
- MP4 H.264 sin audio hasta 30 MB / 60 s; validación de contenedor/duración/pista y registro exclusivo del servidor.
- Foto principal como poster/fallback; controles manuales, reproducción inline y soporte Range.
- Borradores privados; volver a foto retira el video de la ruta pública. Sin transcodificación ni videos con voz en esta entrega.
- Verificado con unitarios, pgTAP y upload/publicación/lectura HTTP local. Despliegue de BD pendiente del workflow.

### [x] PP-10 · feat: guest guide PDF and memorable passwords

Alcance:
- Impresión a PDF desde la guía desbloqueada, sin dependencias ni generación en servidor.
- Contraseñas de mínimo 6 caracteres en dominio, formularios y RPCs; generador memorable y mensaje para WhatsApp.

Criterios:
- [x] Botón «Descargar PDF» / «Download PDF» en dictionaries; `window.print()` solo con guía desbloqueada.
- [x] Impresión en una columna, negro sobre blanco, título y alojamiento arriba; sin controles, formulario, cabecera ni pie.
- [x] Imágenes completas con ancho máximo 100 %, pasos/secciones sin cortes evitables; título del documento «Guía – <alojamiento>».
- [x] Sesión privada y secciones ocultas conservadas; sin PDF en servidor ni acceso público a imágenes.
- [x] Schema y migración nueva reducen solo el mínimo a 6; bcrypt, 72 bytes, tokens, grants y límites 10/50 por 15 min intactos.
- [x] Generador puro con ≥200 palabras españolas de 4–6 letras sin tildes/ñ/duplicados + 3 dígitos, Web Crypto con rechazo.
- [x] Generar/copiar contraseña editable; aviso de guardarla ahora; enlace y contraseña juntos tras crear y mensaje es/en para huésped.
- [x] Vitest: formato, schema 6/5, vocabulario y Web Crypto mockeado; pgTAP: crear/desbloquear 6 y rechazar 5.
- [x] Lint, typecheck, test, build, reset y pgTAP locales; autorrevisión y revisiones independientes; PR sin merge.

Verificación PP-10: lint y typecheck; 116 archivos / 1604 tests Vitest; build; reset local y 35 archivos / 1323 tests pgTAP.
Chromium local (`app.localhost:3010` y `saywa-lodges.localhost:3010`): generar/editar/copiar, crear y desbloquear con 6,
mensaje es/en, imágenes privadas, sección oculta y estilos de impresión. Autorrevisión completa y revisores funcional/de seguridad aprobados.
Producción: aprobar *Deploy database* tras un futuro merge; hasta entonces la BD anterior rechaza contraseñas de 6–11 caracteres.
Este encargo termina con PR abierto, sin merge ni cambios de BD remota.


### [x] PP-11 · fix: PDF del dueño, impresión y texto para WhatsApp

Seguimiento de PP-10 (mergeado en #85). Implementado en `feat/PP-11-guide-pdf-fixes`, PR #86, para despliegue automático a producción tras el merge.

- [x] «Descargar PDF» en el editor abre `/app/site/guide/imprimir`, exclusiva del dueño, con la guía publicada y fotos autorizadas por organización.
- [x] Título «Guía – <alojamiento>»; impresión automática tras cargar fotos y fuentes, con botón para reintentar.
- [x] Impresión sin mínimos de altura ni envoltorios flex/grid; secciones largas divisibles para evitar la primera página vacía.
- [x] Fotos de hasta 45 % del ancho y 65 mm de alto, completas, agrupadas por fila y con nombre debajo.
- [x] Campo «Nombre / referencia de la imagen» guardado como caption; fallback a alt en huésped, vista previa y PDF. Caption sin alt deriva una descripción compatible con la BD existente.
- [x] «Nombre del huésped» sigue guardado como label; mensaje es/en con huésped, alojamiento, enlace y contraseña; botones de copia conservados.
- [x] «Copiar como texto (WhatsApp)»: guía publicada, secciones visibles, títulos con asteriscos, pasos y referencias de fotos es/en; partes de hasta 4096 caracteres y fallback de copia manual. Generador puro con Vitest, sin añadir enlaces ni contraseñas.
- [x] Sin migraciones ni dependencias nuevas.
- [x] Lint, typecheck, 118 archivos / 1615 tests Vitest y build locales. Revisiones funcional y de seguridad aprobadas.
- [x] Chromium local (`app.localhost:3011`, `saywa-lodges.localhost:3011`): PDF owner y huésped, fotos privadas y caption sin alt, secciones ocultas, título y primera página con contenido; guía larga con paginación.
- [x] Texto publicado independiente del borrador, partes de 4057/2420 caracteres, es/en y fallback manual; mensaje personalizado con saltos de línea reales y nombre conservado al editar el formulario.
- [x] Entrega mediante PR #86 con CI verde y despliegue automático. No requiere pasos manuales de producción ni cambios de BD.

### [ ] SD-420 · feat(onboarding): importar todo y editar rápido al instalar un cliente

Contexto: el negocio vende el sistema instalado por cliente (`business-model-installation`). Cada instalación debe
arrancar con los datos del cliente sin teclear nada a mano, y el dueño (o nosotros) debe poder corregir todo rápido.

Alcance:
- Asistente «Importar» único en el panel (solo dueño) con plantillas descargables CSV/Excel y vista previa antes de
  guardar, siempre idempotente y con límites de tamaño (patrón de SD-419):
  1. Historial de Airbnb (hecho, SD-419) y de otros canales (Booking, Vrbo) con el mismo lector extensible.
  2. Unidades/casas, tarifas y temporadas.
  3. Huéspedes y reservas históricas directas (CRM, SD-601).
  4. Gastos e ingresos manuales (libro de finanzas).
- Edición rápida: tablas editables en línea (tarifas, temporadas, gastos, huéspedes), deshacer del último cambio y
  textos/mensajes plantilla editables por el dueño (guía, WhatsApp, emails).
- Cada importación deja registro de auditoría (SD-605) y se puede reimportar sin duplicar.
- Orden sugerido: unidades y tarifas → huéspedes → reservas históricas → gastos. Quién: Claude (RPC y reglas),
  Codex (pantallas y plantillas).

### [ ] SD-421 · feat(calendar): calendario estilo Airbnb, adaptable a móvil

Alcance:
- Calendario del panel (`/app/calendar`) con vista mensual y por casa: reservas directas, bloqueos manuales y
  canales (Airbnb, Booking, Vrbo) con color por origen, precio por noche y mínimo de noches visibles en cada celda.
- Interacción tipo Airbnb: seleccionar rango de fechas arrastrando o tocando inicio/fin, panel inferior (*bottom
  sheet*) en móvil con acciones: bloquear, crear reserva manual, ver detalle y cambiar precio.
- Móvil primero: gestos de deslizar entre meses, celdas táctiles de 44 px mínimo, accesibilidad por teclado y
  lector de pantalla; el sitio público (`components/site/availability.tsx`) reutiliza el mismo componente.
- Sin dependencias nuevas salvo justificación; sin cambios de reglas de reserva (la doble reserva sigue
  impidiéndola el constraint de `calendar_blocks`).
- Dependencias: SD-307 (sincronización iCal automática) y SD-419 (datos históricos). Quién: Codex (UI) con revisión
  de Claude; Claude solo si hace falta un RPC para cambiar precios por rango.

### [x] SD-1141 · feat(calendar): touch drag selection and clearer iCal stay panel

- **Alcance:** seleccionar fechas libres con pulsación larga y arrastre táctil/lápiz; aclarar el panel de estadías importadas.
- **Hecho:** gesto de 300 ms con cancelación por movimiento previo o scroll, selección entre ambos meses, ayuda táctil, tap-tap y teclado conservados; título por canal o nombre propio, código y teléfono parcial cuando existen, nota honesta sobre iCal y enlace al flujo de Finanzas. Tests de dominio y calendario, eliminación de bloqueos manuales en escritorio y móvil y liberación de sombras en unidades combinadas. Sin migración ni dependencias nuevas.
- **Fuera de alcance:** el resumen del dueño aún lista bloqueos iCal «Not available» como estadías sin nombre (requiere una nueva migración); mover o redimensionar estadías existentes arrastrando; selección de varias unidades.

### [x] SD-1144 · feat(calendar): manage blocks and registered reservations from the panel

**Alcance:** editar notas y eliminar bloqueos manuales, convertir un bloqueo en reserva y cancelar reservas desde
el panel, también cuando se abre una fecha ocupada por una unidad combinada relacionada.

**Hecho:** RPC de notas para miembros, conversión transaccional solo del dueño con protección de tenant y reintentos;
formulario reutilizado, confirmaciones, motivo opcional y aviso de pagos que permanecen en Finanzas. Las sombras
resuelven su origen con RLS y ofrecen acciones sobre ese origen y enlace a su calendario. Compatibilidad de despliegue:
los parámetros nuevos se envían solo al convertir; si falta la migración se muestra un error en español.
Pruebas Vitest, pgTAP y Playwright de notas, conversión y cancelación, incluidas unidades combinadas.

**Fuera de alcance:** mover fechas, precio o canal de una reserva existente (términos inmutables, ADR 0020),
reembolsos y operaciones masivas. Para moverla, cancélala y regístrala de nuevo.

### [x] SD-1147 · feat(rates): property currency selector

- **Alcance**: selector de soles/dólares en Tarifas, Temporadas y Cargos, exclusivo del dueño; validación
  compartida entre dominio, acción y DAL. Aviso y confirmación cuando hay tarifas, cargos o precios por rango:
  cambia la unidad monetaria, sin convertir montos. Nuevas propiedades y valores de respaldo en PEN.
- **Persistencia**: usa el grant y RLS existentes, sin migración ni cambio automático de datos. Las reservas,
  cotizaciones y pagos existentes conservan su moneda. Las nuevas cotizaciones y la web usan la moneda actual;
  el checkout de una cotización con moneda anterior exige emitir otra (protección existente).
- **Pruebas**: Vitest para schema/acción/DAL; recorrido manual existente de Playwright ampliado con cambio,
  cancelación, persistencia entre secciones y conservación de moneda en la reserva anterior.
- **Fuera de alcance**: más monedas, conversión automática.

### [x] SD-1146 · fix(bookings): manual reservation with own price without rates

Calendario admite el precio acordado del dueño cuando solo faltan tarifas; conserva las validaciones y no inventa precio de lista.
Nueva reserva manual indica cómo configurar tarifas o registrar desde el calendario.

### [x] SD-1148 · fix(bookings): field-level errors when registering a reservation

Validadores compartidos con mensajes por campo para reservas del calendario y manuales; foco y errores accesibles, límites de fechas de Lima, textos y pagos, y fallback 22023 sin datos personales. Sin migraciones.

### [x] SD-1149 · fix(bookings): always visible booking errors

Ambos formularios muestran junto al botón un resumen accesible de todos los errores, con etiquetas y foco en los campos editables.
Se conservan los errores de raíz y campos ocultos con mensajes de recuperación; una respuesta inesperada nunca pide revisar campos sin explicar el fallo.
Regresiones de conversión: bloqueo normal, iniciado antes de ayer (solo se admiten llegadas desde ayer en adelante, igual que la RPC), origen de unidad combinada, nota larga y límites de 90 noches/731 días. Sin migraciones.
Al convertir un bloqueo iniciado se precarga ayer en Lima si queda al menos una noche dentro del bloqueo; los ya terminados conservan sus fechas y explican el rechazo.
El resumen permanece visible al enfocar un campo y recibe foco y scroll si el error solo afecta datos ocultos o al formulario; conserva además los mensajes específicos del servidor.

### [x] SD-1150 · fix(security): allow the dialog scroll-lock stylesheet

- Los controles Radix inicializan `get-nonce` desde el nonce del documento que Next expone en sus scripts.
- CSP sin cambios: sin nuevos hashes ni `unsafe-inline` en `style-src-elem`; CSS variable verificado desde node_modules.
- Tests del singleton real, política de producción/desarrollo y hashes reproducidos; decisión en ADR 0011.

### [x] SD-1151 · fix(bookings): absent optional form fields count as not provided

El formulario de reserva del calendario no dibuja el tipo de cambio cuando la propiedad está en soles; la validación de SD-1148 lo trataba como dato inválido y bloqueaba toda reserva en soles. `blankToNull` ahora trata un campo ausente como no indicado (test de regresión).

### [x] SD-1152 · fix(calendar): visible success feedback

Todas las operaciones del calendario anuncian su éxito con un toast accesible de cinco segundos y conservan el estado en línea.
Al cerrar tras guardar se limpia el detalle y la selección y se refresca la ruta actual. Las sombras de unidades combinadas
usan el color y el huésped de su origen: aunque se almacenan como `manual`, una reserva ya no se dibuja como «Bloqueado».
Regresión de una noche, noches liberadas al convertir parcialmente y e2e existente ampliado para el origen y la sombra.
Sin migración ni dependencia nueva.

### [x] SD-1153 · feat(calendar): unit and guest labels

Etiquetas compartidas con unidad y huésped o canal en barras, celdas accesibles, lista y tooltips; en una unidad la barra omite la unidad y conserva el nombre completo en la ayuda.
Las sombras explican la ocupación con la unidad y el huésped del origen. Airbnb sin nombre invita a añadirlo, abre el campo Nombre del huésped con foco y actualiza el calendario al guardar con toast y refresco.
Ayuda sobre los nombres de Airbnb; tests de etiquetas y texto con caracteres especiales. Sin BD ni dependencias nuevas.

### [x] SD-1140 · feat(calendar): importar detalles de reservas desde CSV de Airbnb

Importador exclusivo del dueño en Calendario → Calendarios para Airbnb y Booking: vista previa de ambos
formatos españoles de CSV, conteos por resultado y confirmación. Une solo reservas iCal existentes por
código, sin decidir unidad por anuncio, crear reservas ni importar dinero. Solo rellena nombre, teléfono y
adultos + niños vacíos; descarta canceladas, Payout y duplicados. Límite de 1 MB / 2000 filas, UTF-8 y
validación compartida de detalles por fila, con fixtures sintéticos y sin registros de datos personales.
Los campos inválidos se omiten con aviso de importación parcial; solo código/fechas inválidos o la ausencia
de datos aprovechables rechazan la fila. Cabecera limitada a 100 columnas y redirección de sesión conservada.
Una migración aditiva añade un wrapper owner-only de `save_stay_details` con bloqueo de fila: conserva
ediciones concurrentes y todos los demás detalles. Vitest de parser/acción/DAL y pgTAP de permisos,
aislamiento e idempotencia (ejecución de BD en CI; Docker local no disponible).

### [x] SD-1154 · fix(calendar): distinguish shadows from own stays

Las sombras conservan la familia del canal con rayado diagonal, fondo atenuado y borde punteado en barras, celdas, vista compacta y lista; las reservas propias siguen sólidas.
Las barras empiezan por ↳ y la unidad origen; las reservas propias de una noche usan el primer nombre, con unidad, ocupación y fechas completas en tooltips y etiquetas accesibles.
Encabezado de unidad destacado y leyenda de ocupación con nombre de origen configurado. Tests unitarios y e2e actualizados (Playwright pendiente de CI, sin Docker local). Sin BD ni dependencias.

### [x] SD-1155 · feat(calendar): emparejar CSV Airbnb por unidad y fechas

La vista previa permite asignar cada anuncio del CSV a una unidad de la organización, solo para esa petición.
Primero busca por código; si falta, exige un único bloque iCal Airbnb vivo, no derivado, de la unidad y período exactos.
Explica coincidencias por código o fechas, falta de bloque, ambigüedad y código incompatible. Nunca crea reservas ni bloques.
La confirmación relee el CSV y valida de nuevo el mapeo, conserva los detalles existentes y guarda el código faltante.
Una RPC aditiva owner-only comparte resolución entre vista previa y escritura, con bloqueos de fila, lotes de 50 y claves cerradas.
Vitest de parser/mapeo/acción/DAL y pgTAP sintético; BD y e2e pendientes de CI porque Docker no corre localmente.

### [x] SD-1156 · feat(calendar): ocultar conflictos iCal revisados sin borrar reservas
`M` · Review: `R+S`

El dueño puede marcar un conflicto como revisado («Ya lo revisé · ocultar») y restaurarlo desde «Ocultos».
Los descartes persisten por feed, UID y periodo exacto: el trigger omite avisos revisados en cada sync y evita
que vuelvan a alimentar las alertas, sin tocar reservas, bloqueos ni la función de sincronización existente.
Un periodo distinto vuelve a avisar. RPC y RLS solo para el dueño, organización desde la sesión; acciones
con UUID validado y errores genéricos. Migración aditiva y pgTAP de permisos, sync, restauración y cascada;
Vitest de DAL/acciones. pgTAP/e2e se ejecutan en CI (Docker no disponible localmente).

### [x] SD-1157 · feat(dashboard): pantalla «Hoy»
`M` · Review: `R+S`

Portada `/app` en español, fecha America/Lima: pendientes con acciones solo cuando hay casos, llegadas y salidas de hoy y mañana,
recordatorios del día y hasta diez saldos por cobrar con moneda y enlace a reservas. Misma semántica de estancias que
`cron_claim_owner_digest`: sin bloqueos manuales/espejo y solo reservas confirmadas; nombre guardado → reserva → huésped.
Comprobantes y saldos solo para el dueño. Consultas de sesión con RLS, paginadas y errores independientes por sección,
sin migraciones ni cambios de BD. «Hoy» primero en navegación y activo solo en `/app`; móvil a una columna, dos desde `md`,
listas accesibles y objetivos táctiles de 44 px. Vitest de dominio (vacío, fechas, nombres, orden, monedas y límite) y DAL con fallo parcial.

### [x] SD-1158 · feat(dashboard): menú de 5 secciones
`M` · Review: `R`

Cinco secciones en sidebar y barra móvil: Hoy, Calendario, Reservas (Reservas, Cotizar, Huéspedes), Dinero
(Finanzas, Tarifas) y Ajustes (Mi web, Canales, Mensajes, WhatsApp, reglas y cuentas de cobro), sin borrar ni
renombrar rutas. Configuración pura compartida, selección por prefijo más largo (feeds pertenece a Ajustes),
subpestañas centralizadas con aria-current y objetivos de 44 px. Hub con tarjetas y ancla a cuentas de cobro,
conservando permisos de dueño. Interruptores de módulos filtran secciones, pestañas y tarjetas; enlace alternativo
a la primera ruta visible. Vitest cubre cada ruta, rutas hijas, coincidencia exacta de Hoy y módulos ocultos.

### [x] SD-1159 · feat(settings): «Estado del sistema» con semáforos
`M` · Review: `R+S`

Ruta de dueño /app/settings/estado, pestaña y tarjeta en Ajustes; aviso en Hoy solo si hay rojos.
Criterios cubiertos: correo por configuración sin exponer claves, sincronización por feed (40 min / 6 h),
errores iCal traducidos, conflictos, WhatsApp opcional, cuentas activas y web publicada con enlace.
Lecturas aisladas con sesión/RLS, fallos ámbar y logs de código; Vitest de reglas, DAL y navegación.
Sin migraciones: owner_digest_runs y booking_email_events no conceden SELECT a authenticated;
se omite el resumen diario y no se afirma entrega de correo.

### [x] SD-1160 · fix(ical): reconocer automáticamente los bloqueos espejo de Airbnb
`M` · Review: `R+S`

Reconocer bloqueos espejo de Airbnb entre unidades combinadas y no mostrarlos como conflicto.

Criterios cubiertos: el parser conserva solo `blocked: true` para los tres títulos de bloqueo reconocidos;
extrae códigos tanto de `?code=` como de `/reservations/details/`. Los espejos cubiertos noche por noche
por sombras de Airbnb se omiten; una reserva real puede reemplazar espejos de unidades relacionadas en
ambos órdenes de sincronización, liberando al hermano. Bloques manuales, otros canales, cobertura parcial
y reservas reales solapadas mantienen el conflicto. Pruebas Vitest y pgTAP; una migración aditiva.

### [x] SD-1161 · feat(finance): importador único de Airbnb
`L` · Review: `R+S`

Una sola entrada en `/app/finance/importar` para Ganancias → Pendientes / Pagados, solo dueño.
Parser RFC-4180 acotado, sin materializar datos bancarios, con aliases de los tres formatos,
validación por fila de fechas/noches/códigos/monedas/montos, avisos de datos opcionales,
ajustes incluidos en el depositado y cancelaciones compensadas. Vista previa sin escrituras,
anuncios vinculados a casas, conciliación informativa y resultados para revisar a mano.
Pendientes completa huéspedes y muestra por cobrar; Pagados registra Monto como ingreso neto,
después de completar el calendario. Reimportar corrige ingresos CSV previos sin tocar otras fuentes.
Una migración compatible con llamadas antiguas; pruebas sintéticas Vitest y pgTAP.

### [x] SD-1163 · fix(finance): botón de importación Airbnb y flujo guiado
`M` · Review: `R+S`

Importar no exige refrescar manualmente: cambiar una casa actualiza la vista previa automáticamente.
El botón explica cada impedimento y muestra errores de acción junto a él. GUIDs de casas aceptados
con autorización por organización; mapeo recordado por organización tras importar, filtrando ids ajenos.
Historial CSV previo permite proponer casa cuando todos los ingresos del anuncio coinciden.
Ayuda sobre archivos duplicados; pruebas de GUIDs, prefill coherente/ambiguo, razones y objetos planos.
Sin migraciones.


### [x] SD-1166 · feat(finance): Airbnb por cobrar e importación única

- [x] Pendientes guarda una instantánea por organización, solo dueño, sin nombre ni teléfono; RPC validada y RLS con pgTAP.
- [x] Dinero muestra por cobrar por moneda, reservas desplegables, próximo pago, atrasos, pagado del año de Lima y última importación.
- [x] Referencias ya pagadas quedan excluidas de por cobrar, incluso al cargar un archivo antiguo.
- [x] Un botón **Importar** detecta Airbnb o movimientos por cabecera y conserva el archivo seleccionado; enlaces antiguos siguen funcionando.
- [x] Vista previa, resultados de guardado y bajas, tests de dominio/acción y ayuda actualizada. Una migración aditiva; Deploy database requiere aprobación del dueño tras merge.

## Fase 15 — Operación diaria de Saywa Lodges (plan 2026-12-28)

Objetivo: el dueño dedica menos tiempo a administrar, no comete errores de disponibilidad ni de cobro y consigue
más reservas directas. El orden está en `docs/cola.md` (lotes 17–24). Las mejoras comerciales de HostStay siguen
en las fases 13–14 y en [`plan-negocio-hoststay.md`](plan-negocio-hoststay.md); no se mezclan aquí.

**Estado verificado (origin/main `f34fd5b`)**: integrado y desplegado: Hoy (SD-1157), menú (SD-1158), Estado
(SD-1159), espejos Airbnb (SD-1160), importador Airbnb y por cobrar (SD-1161/1163/1165/1166; *Deploy database*
aprobado). Funcionamiento verificado en producción solo para el historial pagado de Airbnb (28 reservas, depósitos
cuadran). Sin verificar: pendientes Airbnb (0 filas importadas), segundo calendario Airbnb (1 solo feed), Booking.
Crons iCal cada 15 min por GitHub Actions (`scheduled-crons.yml`); SD-307 queda cubierto en la práctica.

**Metas de tiempo (móvil)**: entender Hoy 10 s · reserva manual 60 s · gasto 20 s · cobro Booking o cotización 30 s ·
importar Airbnb 2 min · preparar publicación 1 min. Cero cobros duplicados y cero tareas por bloqueos conocidos.

### [ ] SD-1167 · docs(plan): plan de operación de Saywa en lotes 17–24
Claude · Dep: — · Este documento y la cola. Criterio: el dueño aprueba con «dale al lote 17».

### [ ] SD-1168 · test(availability): matriz de exclusividad y retraso de cada canal
Claude (+ dueño en Airbnb/Booking) · Dep: —
- **Problema**: la exclusividad (Villa I 13, Villa II 9, Villa Completa 22; cualquiera ocupa la propiedad) descansa en el
  exclusion constraint y SD-212, sin prueba por origen. Producción tiene 1 `ical_feed` para 2 anuncios de Airbnb.
- **Alcance**: pgTAP y e2e para las 3 modalidades × web, reserva manual y cotización; cancelación, cambio de fechas,
  salida y entrada el mismo día, dos solicitudes simultáneas. Checklist manual Airbnb/Booking en ambos sentidos de
  iCal y tabla de retrasos medidos en `docs/operacion/canales.md`.
- **Criterios**: [ ] reservar cualquier modalidad bloquea las otras dos en todos los orígenes · [ ] salida y entrada el
  mismo día se permite; dos solicitudes simultáneas → una sola gana · [ ] cada calendario externo tiene su feed y su retraso anotado.
- **Regresión**: `supabase/tests` de `calendar_blocks`/unidades combinadas y el e2e de reserva.

### [x] SD-1191 · fix(availability): alquiler exclusivo por propiedad
Claude · Dep: SD-212, SD-1168 · 1 migración · Review: `R+S`
- **Problema**: ocupar Villa I deja libre Villa II, y al revés (SD-212, a propósito); Saywa anuncia que cualquiera de las
  tres modalidades ocupa toda la propiedad.
- **Alcance**: `properties.exclusive_occupancy` (apagado por defecto). Activado, un bloque en cualquier unidad crea sombras
  de SD-212 en todas las demás, bajo el constraint de `calendar_blocks`; la exportación iCal las incluye. El dueño lo cambia
  en Ajustes con `set_exclusive_occupancy`, que no activa si hay solapes y devuelve las fechas. Las estadías ya terminadas
  no cuentan como solape, y un «Not available» de Airbnb cubierto por otra unidad se trata como espejo (SD-1160).
- **Criterios**: [x] activado, cada modalidad bloquea a las otras dos desde los 6 orígenes, también en concurrencia · [x]
  apagado, el comportamiento no cambia · [x] activar con conflictos no cambia nada · [x] desactivar libera solo esas sombras.
- **Regresión**: `0039`, `0060`, `0063`, `0064` (pgTAP) y `scripts/test-calendar-concurrency.py`.

### [x] SD-1192 · fix(availability): eco de cancelación y tramos de espejo
Claude · Dep: SD-1191 · 1 migración · Review: `R+S`
- **Problema**: en modo exclusivo, el «Not available» que Airbnb devuelve tarde tras cancelar se guardaba y cerraba de nuevo los
  otros anuncios; además, los tramos de un evento partido perdían su nota y el segundo podía contar como otra estadía.
- **Alcance**: la sombra de un «Not available» sin nombre no se exporta al canal del que vino (a los demás sí); el tramo con el uid
  del evento existe siempre; panel, notas y recordatorios usan ese uid; un aviso con nota o recordatorio y todas sus noches
  cubiertas queda como fila informativa que no ocupa fechas.
- **Límites**: unas fechas cerradas a mano en Airbnb, sin nombre, ya no cierran los otros anuncios de Airbnb (sí Saywa y Booking);
  para eso, en Calendario se abren esas fechas y se pulsa «Bloquear también en Saywa» (el bloqueo desplaza el aviso), o se escribe el
  nombre. Una reserva de cualquier canal también desplaza el aviso, incluso en la misma unidad; si
  solo entra como conflicto, el aviso sí cierra Airbnb mientras dure. Al borrar ese bloqueo, las noches quedan libres en Saywa
  hasta la siguiente sincronización. Una estadía partida muestra la salida de su primer tramo.
- **Criterios**: [x] tras cancelar, el eco atrasado no cierra nada nuevo y las noches se liberan cuando Airbnb deja de enviarlo ·
  [x] nota y recordatorio sobreviven · [x] una reserva partida cuenta una vez en Hoy, resumen y cobros · [x] apagado, nada cambia.
- **Regresión**: `0060`, `0063`, `0064`, `0065` (pgTAP) y `lib/dal/today.test.ts`.

### [ ] SD-1169 · fix(calendar): clasificar bloques y contar cada estadía una vez
Claude · Dep: — · 1 migración
- **Problema**: `lib/dal/today.ts:14` no lee `ical_blocked`; un «Not available» de Airbnb o un espejo aparece como
  llegada en Hoy y en el resumen diario (`cron_claim_owner_digest`), y `list_ical_rentals_to_complete` puede pedir el
  cobro de un bloqueo. Los bloqueos manuales solo tienen nota, sin motivo.
- **Alcance**: función pura `lib/domain/stay-kind.ts` (reserva, bloqueo personal, mantenimiento, espejo, externo
  incierto) usada por Hoy, calendario, resumen, cobros por completar y ocupación; motivo opcional en bloqueos manuales.
- **Criterios**: [ ] un bloqueo conocido protege las fechas sin generar llegada, salida, cobro ni limpieza · [ ] una
  estadía de 3 noches cuenta una vez aunque tenga espejo · [ ] un evento ambiguo sigue bloqueando y pide revisión una sola vez.
- **Regresión**: `lib/dal/today.test.ts`, pgTAP del resumen diario y de espejos (SD-1160).

### [x] SD-1170 · feat(today): alertas accionables de sincronización y conflictos
Codex · Dep: SD-1169
- **Problema**: Hoy cuenta feeds con `last_error` (`lib/dal/today.ts:136`) pero no detecta una lectura atrasada sin
  error, no dice cuándo fue la última correcta ni lleva al problema; los avisos repetidos no se agrupan.
- **Alcance**: tarjeta de alertas con `last_synced_at` por calendario, atraso > 2 h, conflictos con enlace a la fecha
  en Calendario y «no pudimos leer X» si falla una consulta; avisos agrupados por causa.
- **Criterios**: [x] un feed sin lectura correcta > 2 h muestra hora y botón al problema · [x] 3 conflictos del mismo
  feed → 1 aviso · [x] una consulta fallida muestra error, nunca «todo en orden».
- **Regresión**: `lib/dal/today.test.ts`, `lib/dal/system-status.test.ts`.

### [ ] SD-1171 · docs(ops): línea base de tiempos y pasos en móvil
Dueño + Claude · Dep: —
- **Problema**: no hay medición previa; sin ella no se puede demostrar el ahorro.
- **Alcance**: plantilla `docs/operacion/medicion.md` con los 7 casos de las metas; el dueño cronometra en su celular
  antes del lote 18 y al cerrar cada lote, con los mismos casos.
- **Criterios**: [ ] 7 casos medidos (tiempo y toques) con fecha · [ ] se repite al cerrar cada lote.
- **Regresión**: no aplica (documento).

### Lotes siguientes (detalle al aprobar cada lote)

- **SD-1172 · Ingresos por canal y devoluciones** (Claude, BD) · Dep: SD-1169. Directo = pagos de la reserva con fecha
  editable; «+ Alquiler» pasa a «reserva ya realizada»; cancelación con devolución trazable. Resultado: cada pago cuenta una vez.
- **SD-1173 · Ficha única de estadía** (Codex) · Dep: SD-1169, SD-1172. Desde Hoy o Calendario: huésped, fechas, canal,
  notas, llegada, guía, mensajes, preparación, pagos y saldo. Resultado: una pantalla por estadía.
- **SD-1174 · Cobro de Booking desde la estadía** (Claude BD + Codex) · Dep: SD-1173. Bruto, comisión, neto, quién
  cobra, fecha prevista y pago recibido, con casa y fechas precargadas. Resultado: cobro Booking en 30 s.
- **SD-1175 · Cambio de fechas y cancelación coherentes** (Claude) · Dep: SD-1172. Ajusta disponibilidad, saldo y
  avisos en una transacción. Resultado: nada queda huérfano.
- **SD-1176 · Importar Airbnb en una sesión** (Codex) · Dep: SD-1166. Ambos CSV juntos, fecha y efectos antes de
  confirmar, historial de importaciones. Resultado: importación en 2 min.
- **SD-1177 · Relación anuncio–casa guardada por negocio** (Claude BD + Codex) · Dep: —. Hoy vive en `localStorage`
  (`app/app/finance/importar/import-form.tsx:39`). Resultado: igual en todos los dispositivos.
- **SD-1178 · Pendientes protegidos** (Claude) · Dep: SD-1176. Archivo parcial, antiguo o inválido no borra saldos sin
  confirmación explícita. Resultado: por cobrar confiable.
- **SD-1179 · Conciliar manual, iCal y CSV** (Claude) · Dep: SD-1172. Sugerencias por casa, fechas, canal, moneda e
  importe; vincular o mantener separados (hoy el import v3 salta la fila). Resultado: cero duplicados, PEN/USD separados.
- **SD-1180 · Hoy priorizado** (Codex) · Dep: SD-1170, SD-1173. Llegadas, salidas, comprobantes, saldos y problemas;
  indicadores en segundo plano. Resultado: Hoy se entiende en 10 s.
- **SD-1181 · Limpieza por salida real** (Claude BD + Codex) · Dep: SD-1169. Tarea con próxima entrada, responsable y
  cierre en un toque; el personal solo ve lo operativo. Resultado: cero tareas por bloqueos.
- **SD-1182 · Gasto rápido** (Codex) · Dep: —. Categoría, monto, foto opcional, estadía y recurrentes. Resultado: gasto en 20 s.
- **SD-602 · Datos de llegada por enlace privado** (Claude + Codex) · Dep: SD-1173 (sustituye a SD-601). Grupo, hora y
  pedidos, consentimiento Ley 29733. Resultado: el huésped completa lo que falta.
- **SD-1183 · Mensajes por estadía** (Claude) · Dep: SD-1173. Confirmación, llegada, salida y reseña con plantillas,
  guía, idioma y horario; sin duplicados y parados al cancelar.
- **SD-1305 · Inventario al salir** (existente) · Dep: SD-1181. Opcional.
- **SD-1184 · Portada móvil y Villa II sin precio** (Codex) · Dep: —. Urubamba, privacidad, piscina temperada,
  hasta 22 personas; es/en.
- **SD-1185 · Recomendar villa y fechas alternativas** (Claude) · Dep: SD-1168. Por capacidad, disponibilidad y precio.
- **SD-1186 · Desglose y retención hasta el pago** (Codex) · Dep: SD-1185. Total, cargos, adelanto, saldo, condiciones.
- **SD-1187 · Confianza en la web** (Codex) · Dep: —. Fotos, reseñas verificables, ubicación, FAQ y vista previa móvil.
- **SD-1188 · Fechas para promocionar** (Claude) · Dep: SD-1169. Fines de semana, huecos y cancelaciones según estancia mínima.
- **SD-1189 · Pieza para compartir** (Codex) · Dep: SD-1188, SD-1201. Texto, foto real, enlace con fechas; 9:16, 4:5,
  1:1; oferta con aprobación y precio mínimo; disponibilidad revalidada al abrir.
- **SD-1201 · Atribución hasta el cobro** (existente) · Visitas → cotización → reserva → cobro; origen desconocido permitido.
- **SD-1190 · Caja, rentabilidad y previsión** (Claude) · Dep: SD-1172, SD-1179. Ocupación por noches únicas de la
  propiedad, noches fuera de venta aparte, ADR, RevPAR y % directo; comisiones restadas una vez.
- **SD-1205 · Canales por neto, gastos y publicidad** (existente) · Dep: SD-1190, SD-1201.
- **SD-1206 · Sugerencias con historial** (existente) · Dep: SD-1190. Fechas a promocionar y cotizaciones por retomar.

Aplazado hasta medir utilidad: CRM amplio (SD-601), app nativa, automatización de redes (SD-1203), precios
autónomos y nuevas integraciones.
