# ADR 0011 · CSP con nonce por petición y headers de seguridad

- Estado: **provisional** (SD-701) · Fecha: 2026-10-30 · **Chrome real en CI (carga inicial) añadido; preview report-only pendiente** (ver "Verificación en navegador" y "Pendiente")

## Contexto
La app renderiza HTML con datos de tenants (nombre, textos, tema) y usa Supabase (Auth/Storage) desde el
navegador. Un CSP estricto limita el daño de un XSS. Next 16 aplica el nonce al renderizar en servidor,
leyéndolo del header CSP de la petición reenviada por `proxy.ts`.

## Decisión
- `proxy.ts` genera un nonce (16 bytes aleatorios, base64) **por petición**, construye el CSP con
  `lib/security/csp.ts` (función pura, probada) y lo pone en la petición reenviada (`x-nonce` +
  `Content-Security-Policy`, para que Next lo estampe en sus scripts) y en la respuesta. Cubre rewrites de
  host/idioma, rutas de plataforma, redirects, errores 400/404 y `/api/*` (cron, iCal). No consulta la BD ni
  autoriza; el refresco de sesión de SD-103 se conserva (los headers se copian *después* de refrescar).
- Política de producción:
  `script-src 'self' 'nonce-…' 'strict-dynamic'` · `style-src 'self' 'nonce-…'` ·
  `style-src-elem 'self' 'nonce-…' 'sha256-<sonner>'` · `style-src-attr 'unsafe-inline'` ·
  `img-src 'self' data: blob: <origen Supabase>` · `connect-src 'self' <origen Supabase>` · `font-src 'self'` ·
  `frame-src 'none'` · `object-src 'none'` · `base-uri 'self'` · `form-action 'self'` ·
  `frame-ancestors 'self'` · `upgrade-insecure-requests`.
- **Sin `unsafe-eval`** (solo en `next dev`, como indica la guía de Next) y **sin `unsafe-inline` en scripts ni
  en elementos `<style>`** en producción.
- Excepciones documentadas:
  1. `style-src-attr 'unsafe-inline'`: los atributos `style=""` no admiten nonce. Lo necesitan el tema del
     tenant (SD-209: variables CSS en `<body style>`, ya validadas por `themeToCssVars`) y los estilos que
     Radix/sonner emiten en el HTML del servidor. Solo cubre atributos: no ejecuta scripts ni permite inyectar
     elementos `<style>`. Alternativa descartada por ahora: mover el tema a `<style nonce>` (no elimina los
     atributos de Radix/sonner).
  2. `sonner` inyecta un `<style>` sin soporte de nonce: se permite **solo ese CSS por hash**
     (`SONNER_STYLE_HASH`). `lib/security/csp.test.ts` recalcula el hash desde `node_modules/sonner` y falla al
     actualizar la librería (actualizar la constante entonces).
- Orígenes: solo el origen exacto de `NEXT_PUBLIC_SUPABASE_URL` (validado por `toExactOrigin`: https, o http
  en localhost/127.0.0.1; sin comodines, esquemas sueltos, rutas ni credenciales). Las imágenes de Storage
  pasan por `next/image` (`/_next/image`, mismo origen); el origen en `img-src` cubre `<img>` directos.
- Renderizado dinámico: el nonce solo llega a páginas renderizadas por petición. Los tenants y el dashboard
  ya eran dinámicos; `app/(platform)/layout.tsx` hace `await connection()` para que `/`, `/login`,
  `/forgot-password` y `/update-password` dejen de prerenderizarse. PPR/`cacheComponents` serían incompatibles.
- Headers sin nonce (`next.config.ts` → `staticSecurityHeaders`): `X-Content-Type-Options`,
  `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy`,
  `Cross-Origin-Opener-Policy: same-origin-allow-popups` y, solo en producción,
  `Strict-Transport-Security: max-age=63072000` (sin `includeSubDomains` ni `preload`: la cabecera también sale en el
  dominio raíz de cada cliente y en dominios propios de tenants, y `includeSubDomains` forzaría HTTPS durante dos años en
  subdominios que la app no controla, sin forma de revertirlo desde el servidor; hallazgo de la revisión de seguridad).
- `CSP_REPORT_ONLY=1` envía `Content-Security-Policy-Report-Only` (Next también lee el nonce de ese header),
  para validar en un preview sin bloquear nada. **Se ignora en un despliegue de Producción de Vercel**
  (`VERCEL_ENV=production`): una variable olvidada no puede apagar la protección. El modo Report-Only no tiene
  `report-uri`: las violaciones solo se ven en la consola del navegador. Como Next lee `content-security-policy ||
  content-security-policy-report-only`, el proxy descarta del request reenviado la cabecera de CSP que no usa, para que
  una enviada por el cliente no gane.

## Mercado Pago (futuro, no integrado)
Hoy **no se añade ningún dominio de pagos**: `PAYMENT_PROVIDER_SOURCES` está vacío y un test lo exige.
El ticket que integre Mercado Pago debe, con la documentación oficial vigente en ese momento:
1. Elegir Checkout Pro por redirección (la navegación por enlace no está limitada por CSP, pero `form-action 'self'`
   sí limita los envíos de un `<form>` real, y Chrome también bloquea la redirección de ese POST a otro origen; las
   server actions van por `fetch` y no se ven afectadas. Revisarlo si el pago usa un formulario) o SDK en página. Si es SDK, cargarlo con `<Script nonce>` (`strict-dynamic` ya lo permite sin añadir
   host) y listar en `connect-src`/`frame-src`/`img-src` solo los **orígenes exactos** que el SDK use,
   pasando por `toExactOrigin` (sin comodines tipo `*.mercadopago.com` salvo que la documentación lo exija,
   justificado en el PR).
2. Añadir un test que fije esas listas y verificar con `CSP_REPORT_ONLY=1` en un preview.
3. Webhooks y consultas a la API son servidor→servidor: no tocan el CSP.

## Consecuencias
- Cada petición de página se renderiza en servidor (ya ocurría salvo 4 páginas de plataforma; menor caché CDN).
- `/_not-found` global sigue siendo estático: sus scripts no llevan nonce y el navegador los bloquea (la
  página de error es de solo lectura, sin hidratación necesaria; produce ruido en consola). Solo afecta a rutas
  inexistentes del dominio de plataforma.
- Actualizar `sonner` exige actualizar el hash (el test lo detecta).

## Verificación en navegador (Chrome real, en CI)
`scripts/lighthouse-mobile.mjs` (job `db`, stack local sembrado, sin servicios de pago ni dependencias nuevas)
reutiliza las cargas Lighthouse móvil de SD-209 y añade `--only-audits=errors-in-console`: no cambia las
categorías ni los umbrales (rendimiento y accesibilidad ≥ 90, mediana de 3 cargas). Chrome reporta cada bloqueo
CSP como error de consola; `lib/security/lighthouse-csp.ts` (pura, con test) los separa del resto y **cualquier
violación CSP en cualquiera de las cargas falla el job**. Otros errores de consola (p. ej. un 404 de favicon)
se imprimen como `NOTE` sin fallar, para no volver el CI frágil.
- **Alcance exacto**: carga inicial (`/es`) de `saywa-lodges.localhost` y `demo.localhost` en producción
  (`next start`). No ejecuta interacciones (widget de reserva, calendario), el dashboard, el login contra
  Supabase real, ni `/en` (se puede ampliar con `LH_LANGS=es,en`).
- **Canario anti-vacío**: antes de medir, el script sirve una página local con un CSP que bloquea su propio
  script inline y exige que la auditoría lo detecte. Si Lighthouse cambia/renombra la auditoría, falla en
  `NO_FCP` o no detecta el canario, el job falla en vez de pasar sin medir. Probado en Chrome 156 + Lighthouse
  13.6.0 en local (violación detectada, página limpia sin hallazgos).
- **No verificado en local**: el tramo con Supabase sembrado (no hay Docker en la máquina de desarrollo); lo
  ejecuta el job `db` tras el push.

## Pendiente
- Revisar la consola en un preview con `CSP_REPORT_ONLY=1` (el modo report-only sigue disponible y sin cambios)
  sobre: interacciones del sitio de tenant, dashboard (toasts, selects, uploads) y login contra Supabase real.
  Nada de eso lo cubre el job de CI; hasta hacerlo, esas superficies no están validadas en navegador.
- Tras la revisión, retirar `CSP_REPORT_ONLY` del preview; la producción nunca lo usa (y el proxy lo ignora ahí).
- HSTS dura 2 años en cada host que el navegador visita (sin `includeSubDomains`): antes de producción, confirmar que
  los hosts de la app (raíz, `app.` y subdominios de sitio) se sirven siempre por HTTPS.
- `Permissions-Policy` no incluye `payment=()` ni `interest-cohort`: el ticket de pagos (Mercado Pago) debe decidir su
  valor según el flujo elegido.
- El smoke HTTP (`scripts/test-csp-http.mjs`) solo cubre el modo plataforma; el modo instalación está cubierto por los
  tests del proxy pero no por una prueba HTTP real.


## Addendum SD-1150 · nonce en el bloqueo de scroll de Radix (2026-12-16)

Al abrir un diálogo, `react-remove-scroll-bar@2.3.8` genera CSS con las medidas del navegador;
`react-style-singleton@2.2.3` lo inserta en un `<style>` y obtiene el nonce de `get-nonce@1.0.1`.
La cadena Radix instalada usa `react-remove-scroll@2.7.2` (Dialog, Menu, Popover y Select);
`npm ls` y el lockfile muestran una sola versión de cada paquete, sin copias activas duplicadas.
El módulo compilado que se empaqueta es `dist/es2015/component.js` (`module` en su package.json).
Con márgenes cero y gap de 15 px, su CSS produce exactamente
`sha256-kAApudxpTi9mfjlC9lC8ZaS9xFHU9/NLLbB173MU7SU=`. Con gap de 0 px produce
`sha256-nzTgYzXYDNe6BAHiiI7NNlfK8n/auuOAhh2t92YvuXo=`; con 17 px,
`sha256-Q9MUdYBtYzn5frLpoNRLdFYW76cJ4ok2SmIKzTFq57Q=`. No existe una lista finita de hashes:
también cambian con los márgenes del body. El test recalcula estos ejemplos desde el módulo instalado.

Se elige la opción **nonce**, sin modificar la política ni añadir hashes. Los controles Radix que pueden
bloquear scroll importan `lib/security/style-nonce.ts` antes de montarse. Este módulo solo en el navegador
lee `HTMLScriptElement.nonce` del script que Next ya autorizó y llama a la API pública `setNonce`.
Se declara `get-nonce@1.0.1` como dependencia directa porque ahora la app usa su API; ya estaba en el
lockfile y no se añade otra versión. Esto evita depender de la transformación de `__webpack_nonce__`
de Webpack/Turbopack, del orden de efectos React o de añadir otro script inline al HTML.
El nonce se conserva durante la vida del documento: la navegación cliente no debe sustituirlo por el de
una respuesta RSC. En SSR no se consulta el DOM y en desarrollo sin nonce no se hace nada.
Los tests ejercitan la inserción real de `react-style-singleton` con el nonce antes de adjuntar el estilo.

Verificación manual pendiente en dashboard: abrir DevTools → Console, seleccionar una fecha bloqueada,
comprobar que no aparece la violación CSP, que el fondo no se desplaza y que no hay salto de layout;
cerrar/reabrir y repetir después de navegar dentro del dashboard. En Elements, el `<style>` de
`body[data-scroll-locked]` debe llevar el mismo nonce que los scripts del documento.
