# Cron de expiración de holds (SD-408)

Ruta: `GET` o `POST /api/cron/expire-holds` en el dominio de plataforma (`ROOT_DOMAIN`, no en un sitio de tenant).
**En modo instalación** (`DEPLOYMENT_MODE=installation`, ADR 0010) la ruta vive en `app.<ROOT_DOMAIN>`: el dominio raíz es
el sitio del cliente y responde 404 a cualquier `/api/*`. Los ejemplos de abajo con `https://<ROOT_DOMAIN>/api/...` deben
usar `https://app.<ROOT_DOMAIN>/api/...` en ese modo.
Ejecuta `expire_holds()` con la service-role. Es idempotente: ejecutarla dos veces seguidas no hace daño.

## Seguridad
- Exige `Authorization: Bearer <CRON_SECRET>`. Sin cabecera, con valor incorrecto o con `CRON_SECRET`
  sin configurar (o de menos de 32 caracteres) responde `401` vacío y **no ejecuta nada**.
- La comparación es en tiempo constante (hash SHA-256 de ambos lados + `timingSafeEqual`).
- Un fallo interno responde `500 {"error":"internal"}`; el detalle queda solo en el log del servidor.
- Cada llamada deja una línea de log estructurada sin datos sensibles y devuelve `x-request-id` (ver `docs/observability.md`).
- Respuesta correcta: `200 {"expired": N}` (N = holds liberados). Siempre `Cache-Control: no-store`.

## Qué libera
Reservas `pending_payment` con `expires_at <= now()` pasan a `expired` y se borra su bloque de calendario
(las fechas vuelven a estar libres). Las que tienen un comprobante en revisión **no** se expiran: decide el dueño.
Mientras el job no corre, la página de estado ya muestra «retención vencida» (`hold_lapsed`), y
`create_booking_from_quote` libera los holds vencidos de esa unidad antes de reservar, así que un retraso del
cron nunca bloquea fechas.

## Pasos manuales del dueño (no hechos por el agente)
1. Generar el secreto: `openssl rand -hex 32`.
2. Guardarlo como `CRON_SECRET` en Vercel (Settings → Environment Variables) — o en `.env.local` en local.
3. Programar la llamada **sin plan de pago**. Este repo no define `crons` en Vercel (el plan Hobby solo permite
   ejecuciones diarias). Opciones gratuitas:
   - **GitHub Actions** (`schedule: cron: "*/15 * * * *"`) con un paso
     `curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://<ROOT_DOMAIN>/api/cron/expire-holds`
     y el secreto guardado en *Secrets* del repositorio.
   - **cron-job.org** (u otro servicio gratuito): URL de la ruta, método POST, cabecera `Authorization: Bearer <secreto>`,
     cada 5–15 minutos.
   - **Supabase pg_cron**: puede llamar `public.expire_holds()` directamente en la BD (sin HTTP). Requiere
     habilitar la extensión desde el panel de Supabase.
4. Con un intervalo de 15 min, un hold vence como mucho 15 min después de su `expires_at`; el mínimo de
   `booking_hold_minutes` es 15.

## Probar en local
```bash
CRON_SECRET=$(openssl rand -hex 32) npm run dev
curl -i -X POST http://localhost:3000/api/cron/expire-holds                                   # 401
curl -i -X POST -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/expire-holds  # 200
```

# Cron de sincronización iCal y alertas (SD-307)

Ruta: `GET` o `POST /api/cron/ical-sync` (dominio de plataforma). Misma autenticación que `expire-holds`:
`Authorization: Bearer <CRON_SECRET>`; sin secreto, con uno incorrecto o con `CRON_SECRET` sin configurar
(< 32 caracteres) responde `401` vacío y no ejecuta nada. Reutiliza `CRON_SECRET`; no añade variables.

## Qué hace en cada ejecución
- Pide a la BD hasta **25 feeds** con `import_url` cuyo último intento sea > 10 min (los más antiguos primero, así que
  los que fallan no matan de hambre a los demás), los procesa **5 en paralelo** y no empieza otro grupo pasados ~45 s
  (`maxDuration = 60`); lo que quede se atiende en la siguiente ejecución. Responde `200` con un resumen de contadores
  (`due`, `synced`, `failed`, `skipped`, `deferred`, `alerts*`), sin URLs ni datos de reservas.
- **Aislamiento**: cada feed es su propio dominio de fallo; uno que falla (URL no permitida, red, tamaño, formato) queda
  registrado solo en ese feed (`last_error` con código cerrado) y los demás siguen.
- **Seguridad de la descarga**: es el mismo importador que el botón manual (allowlist de hosts, bloqueo de IP privadas/DNS,
  límite de tamaño y de tiempo). Semántica de datos idéntica a SD-305: instantánea validada completa o nada, lease de 2 min
  (`sync_token`), cierre obsoleto rechazado si cambió la URL, los conflictos no sobrescriben reservas.
- **Base de datos**: las RPC de SD-305 (`begin/finish_ical_sync`) siguen siendo solo para el owner. El cron usa
  `cron_list_due_ical_feeds`, `cron_begin_ical_sync`, `cron_finish_ical_sync`, `cron_claim_ical_alert` y
  `cron_settle_ical_alert`, **ejecutables solo por `service_role`** (anon/authenticated sin permiso). Reciben solo el id del
  feed: la organización la deriva la BD de la fila del feed, nunca el llamador. Ejecutan el mismo núcleo privado que las
  RPC del owner, sin saltar el lease.
- **Reintentos/solapes**: una segunda ejecución simultánea no toma el lease (`skipped`) y un feed intentado hace < 10 min no
  vuelve a ser elegible.

## Alertas al owner (correo)
- **Conflicto nuevo**: un evento importado que choca con fechas ocupadas. **Feed caído**: fallos continuos desde hace
  > 24 h (`ical_feeds.failing_since`, se limpia con la primera sincronización correcta).
- Destinatarios: usuarios con rol `owner` de la organización del feed. El correo solo lleva canal, nombre de la casa y
  cuántos conflictos nuevos; ni fechas, ni UIDs, ni URLs de feeds, ni datos de huéspedes. Los logs no llevan destinatarios.
- **Sin duplicados (persistente)**: tabla `ical_alerts` (única por feed + tipo + clave: hash del conflicto o inicio del
  corte). Se reclama de forma atómica antes de enviar; entrega real → queda cerrada; fallo → se libera y se reintenta en la
  próxima ejecución; un reclamo abandonado se recupera a los 10 min. Un conflicto que se vuelve a crear en cada sync no
  vuelve a alertar; un corte nuevo (otra racha de fallos) sí.
- **Modo simulación** (`lib/email`, sin `RESEND_API_KEY` fuera de producción): se renderiza y se registra `email.simulated`
  pero **no se marca como enviada**, así que cuando el correo se configure las alertas pendientes salen. Consecuencia: en
  simulación se repite el log cada ejecución mientras exista el conflicto. En producción sin clave, `not_configured` se cuenta
  en `alertsFailed` y también se reintenta.
- Idioma: español (aún no hay preferencia de idioma por usuario).

## Pasos manuales del dueño (no hechos por el agente)
1. `CRON_SECRET` configurado (ver arriba).
2. **Programar** la llamada cada 15 min. **Hecho en el repo**: `.github/workflows/scheduled-crons.yml` llama a `ical-sync`,
   `expire-holds`, `booking-emails`, `whatsapp-dispatch` y `owner-digest` cada 15 min y a `voucher-purge` y `whatsapp-purge` una vez al día. Solo falta crear dos *secrets* del repositorio: `CRON_URL` (`https://app.<dominio>`, sin barra
   final) y `CRON_SECRET` (el mismo valor que en Vercel). Sin ellos el job se omite. Alternativas previas: el repo **no** define `crons` en Vercel (Hobby solo permite ejecuciones diarias; cada
   15 min exige Pro). Opciones gratuitas: GitHub Actions (`*/15 * * * *` con
   `curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://<ROOT_DOMAIN>/api/cron/ical-sync`), cron-job.org, o
   Vercel Cron Pro si el dueño decide pagarlo. Hasta que se programe, **no hay sincronización automática** y el criterio
   «cada 15 min» no está cumplido.
3. Aplicar la migración `20261030120000_ical_cron_sync.sql` en la BD remota **antes** de desplegar/programar el cron
   (crea columnas `last_attempt_at`/`failing_since`, la tabla `ical_alerts` y las RPC `cron_*`; reemplaza `begin/finish_ical_sync`
   por envoltorios del mismo contrato).
4. Para entregar correos reales: dominio verificado y `RESEND_API_KEY` (SD-306, pendiente del dueño).
5. Alerta externa de fallo del propio cron (200/401/500): ver `docs/observability.md`.

## Probar en local
```bash
CRON_SECRET=$(openssl rand -hex 32) npm run dev
curl -i -X POST http://localhost:3000/api/cron/ical-sync                                        # 401
curl -i -X POST -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/ical-sync  # 200 {summary}
```

# Página pública de estado

`/[lang]/reserva/[public_token]` en el host del tenant (`saywa-lodges.localhost:3000/es/reserva/<token>`).
El `public_token` (64 hex, columna `bookings.public_token`, inmutable) es la credencial del huésped. La lectura pasa
solo por la RPC `get_booking_status(host, token)`: `anon` no tiene SELECT sobre `bookings`; la RPC exige que la
propiedad esté publicada y que el host coincida con su subdominio/dominio propio, y no devuelve datos personales.
Token inválido, de otro tenant o de propiedad no publicada → el mismo 404. Aún no hay quien entregue el enlace
al huésped: lo hará el flujo de reserva (SD-403/405), que deberá devolver `public_token` al crear el booking.

## Resumen diario al dueño (SD-1138)
`POST /api/cron/owner-digest` (misma autenticación `CRON_SECRET`) corre cada 15 min con las demás rutas, pero **envía un solo correo por
organización y día**: la función `cron_claim_owner_digest` no hace nada antes de las 7:00 (Lima) y la tabla `owner_digest_runs` (clave
`org_id` + día) impide repetirlo. Va a los miembros con rol `owner`. Contiene llegadas y salidas de hoy y mañana (todos los canales; las
reservas pendientes de pago no cuentan), los recordatorios de hoy (`stay_details.remind_on`) y los saldos por cobrar de reservas directas
confirmadas (hasta 25 por sección). Sin nada que contar no se envía correo (la fila queda `skipped`). Reintentos: hasta 3 con espera de 5 min
por intento; un envío abandonado se libera a los 30 min. El correo sale como mucho ~15 min después de las 7:00 (GitHub no programa por minuto).

Límites conocidos: (1) si a las 7:00 no hay nada que contar, la fila queda `skipped` y las reservas que entren después ese día no generan otro
correo (mañana sí). (2) El import iCal no distingue una reserva de un bloqueo «Not available» del canal: ambos salen como llegada o salida,
el bloqueo sin nombre. (3) El resumen siempre sale en español.

## Correos de reservas (SD-407)

Programar `GET /api/cron/booking-emails` cada minuto (o `POST` desde un scheduler externo),
con `Authorization: Bearer <CRON_SECRET>`; mismo secreto y autenticación que `expire-holds`.
Desde SD-1120 lo programa `.github/workflows/scheduled-crons.yml` cada 15 minutos (GitHub no permite cada minuto; un correo
puede tardar hasta ~15 min). Si necesitas inmediatez, usa además un scheduler externo por minuto (cron-job.org).
El workflow queda en rojo si `summary.failed > 0` (incluye reintentos transitorios pendientes).
La ruta devuelve `{summary:{sent,failed,skipped}}`; `sent` incluye simulaciones.
401 = secreto incorrecto/ausente; 500 genérico = configuración/BD, consultar logs.
`summary.failed > 0` requiere alerta del scheduler aunque HTTP sea 200.

Antes de activarlo, configurar las variables existentes de Resend, `EMAIL_BRAND_NAME`,
y las instrucciones `EMAIL_ARRIVAL_INSTRUCTIONS_ES` / `EMAIL_ARRIVAL_INSTRUCTIONS_EN` (texto real de llegada,
1–4000 caracteres). Solo se exige la instrucción del idioma de la reserva al procesar `arrival`;
si falta o no es válida, ese evento termina `failed` y el cron continúa con los demás sin 500.
`EMAIL_ARRIVAL_DAYS` es un entero 0–30, por defecto 3 también si la variable está vacía. En desarrollo se usa el modo simulación existente;
en preview, configurar `EMAIL_ALLOWED_RECIPIENTS` antes de usar Resend.

La migración `20261105120000_booking_lifecycle_emails.sql` añade una cola interna con RLS,
sin acceso para anon ni miembros. Los triggers registran reserva recibida/nueva reserva,
confirmación, rechazo por payment y **cada** voucher recibido, dentro de la transacción;
el correo se envía después, exclusivamente desde el cron con service-role. No se añaden
notificaciones históricas de reservas/pagos existentes. El idioma queda fijado desde el
checkout; clientes anteriores y reservas existentes usan español. Owners reciben el idioma
de la reserva; los destinatarios se resuelven en el primer claim y quedan fijados para los reintentos.

**Supuesto de instalación (ADR 0010):** una organización por instalación; la demo es otra instalación.
La marca y las instrucciones de llegada son por instalación, no por organización ni por propiedad.

Las llegadas se registran para reservas confirmadas entre hoy y X días en `America/Lima`;
esto también cubre confirmaciones tardías y una ejecución diaria perdida. No se envían
instrucciones para llegadas pasadas o reservas canceladas antes de reclamar el evento.

**Garantía de deduplicación:** `unique nulls not distinct (booking_id,event,payment_id)` más
claim atómico `FOR UPDATE SKIP LOCKED`. `attempts` limita a tres intentos por evento. Los fallos
transitorios de proveedor (5xx, 429 o red, resultado `unavailable`) reabren el evento hasta agotar
ese tope; los fallos permanentes terminan `failed`. Un claim sin outcome abandonado durante más
de 30 minutos también se recupera hasta tres intentos; el tercero abandonado termina `failed`.
Cada reintento conserva eventId, snapshot de destinatarios y clave de idempotencia por destinatario;
los resultados de un intento antiguo no pueden cerrar uno más reciente. La deduplicación del
proveedor tiene una ventana finita: ante una interrupción prolongada no hay garantía absoluta de
exactamente una entrega. No resetear contadores ni claims manualmente sin verificar al proveedor.

`received` y `rejected` se omiten (`skipped`) si la reserva está expired/cancelled. Además, se admiten
como máximo tres eventos `received` por email normalizado en 24 horas (incluidos otros tenants);
los excesos se marcan `skipped`. Se cuentan eventos distintos, no sus reintentos. Los claims de
forma inválida con id válido se liquidan `failed` para no dejarlos abandonados.
Revisar `cron.booking_emails.delivery`, `cron.booking_emails.settle_failed`,
`cron.booking_emails.invalid_claim`, `cron.booking_emails.arrival_not_configured` y
`cron.booking_emails.not_configured`. El ledger conserva `attempts`, `first_attempt_at`,
`attempted_at` y `outcome` para investigar fallos y agotamiento.
No hay PII ni tokens en logs. Los correos no incluyen enlaces con credenciales de reserva.

Despliegue: dejar el PR abierto para revisión. Tras el merge, el dueño aprueba **Deploy database**
como indica `docs/workflow.md`, configura las variables en Vercel y programa este cron. Antes de
la migración, el checkout usa la RPC anterior si la nueva aún no existe (sin emails ni idioma
persistido hasta aprobar SQL); la reserva y el pago siguen funcionando. No se modifica ninguna BD remota desde el agente.

> **Aviso (SD-1124)**: entre SD-1120 y este arreglo el workflow *Scheduled crons* era **inválido** (un `if` de job leía `matrix`, que GitHub no permite ahí) y **ningún cron se ejecutó**
> (síntoma: ejecuciones fallidas llamadas `.github/workflows/scheduled-crons.yml` en cada push). Dos jobs (`frequent` y `daily`) lo resuelven. Tras aprobar las migraciones, lanza *Run workflow* una vez y comprueba las 6 rutas en verde.

# Cron de WhatsApp (SD-1009)

Dos rutas más con el mismo `CRON_SECRET` y el mismo patrón (401 vacío sin secreto, 500 genérico, `no-store`, logs sin datos personales):

- `POST /api/cron/whatsapp-dispatch` (cada 15 min, mismo workflow): encola y envía los mensajes de reserva con plantilla a quien dio su opt-in
  (`docs/whatsapp.md`). Idempotente (`unique(booking_id, kind)`), como máximo una vez por mensaje, sin reintentos. En producción sin credenciales de
  WhatsApp responde `200` con `"status":"not_configured"` y **no** reclama nada. Si algún envío falla responde 200 con `"failed":n` y el workflow queda rojo.
- `POST /api/cron/whatsapp-purge` (diaria, 07:41 UTC): además borra los datos de estadía (`stay_details`, SD-1129) de estadías terminadas hace más de `STAY_RETENTION_DAYS` (180); y borra de `whatsapp_messages`, `whatsapp_outbox` y `whatsapp_inbox` (SD-1012) lo anterior a `WHATSAPP_RETENTION_DAYS` (365 por defecto).

No hacen falta secretos nuevos. Requiere la migración `whatsapp_templates_optin`; antes de aprobarla en producción las rutas responden 500 (el resto del
sistema no depende de ellas).

# Cron de purga de comprobantes (SD-412)

Ruta: `GET` o `POST /api/cron/voucher-purge`, en el mismo host de plataforma que los cron anteriores
(`app.<ROOT_DOMAIN>` en modo instalación). Usa el mismo `CRON_SECRET`, comparación en tiempo constante,
401 vacío sin ejecutar la DAL y 500 genérico. `Cache-Control: no-store`, `x-request-id` y logs de contadores,
sin rutas de archivos, tokens, organizaciones ni datos personales.

## Política implementada

- Huérfanos (sin fila en `payments`): **más de 24 horas** desde la creación del objeto.
- Organizaciones borradas: objetos de más de 24 horas, sin pago protegido.
- Pagos rechazados: **más de 30 días** desde `reviewed_at`. También se seleccionan comprobantes de
  reservas `expired`/`cancelled` pasados 30 días desde la última actualización de la reserva.
- **Nunca borra objetos asociados a pagos `approved` o `pending_review`**, aunque la reserva esté
  cancelada/expirada o la antigüedad supere cinco años. No modifica los pagos, reservas ni sus estados.
- Constantes en `lib/domain/voucher-purge.ts`; la BD replica los límites en `private.voucher_purge_due`
  para imponerlos de nuevo al reclamar. Cambiar la política exige actualizar ambos y sus pruebas.

**Decisión pendiente del dueño:** se propone conservar aprobados durante **5 años**
(`VOUCHER_APPROVED_RETENTION_YEARS`), desde la aprobación. Esta constante es documental y **no activa
su borrado**. La [Ley 29733, artículo 8](https://www.smv.gob.pe/Uploads/Ley_29733_vigente_2025.pdf)
exige limitar la conservación a lo necesario para la finalidad; los cinco años son una propuesta de producto,
no un plazo impuesto por esa ley. El dueño debe validar finalidad y obligaciones contables/contractuales y
aprobar la política antes de un ticket posterior que habilite el borrado de aprobados. Mientras tanto se conservan.

## Lotes, concurrencia y reintentos

Cada pasada lista hasta **100** objetos elegibles, los más antiguos primero, valida la respuesta con zod y
aplica la selección pura del dominio. Antes del borrado, `cron_claim_voucher_purge` vuelve a comprobar
la instantánea y los plazos bajo el mismo bloqueo que el trigger de escritura de pagos. Si un huésped
asoció el archivo entre la lectura y la reclamación, se omite. Si ganó el cron, una marca persistente impide
asociarlo durante/después del borrado; el huésped debe subir un archivo nuevo (otro UUID).

Las marcas privadas solo guardan un hash de 64 bits y fecha, sin rutas ni tokens, sin FK a organizaciones.
RLS habilitado y sin acceso directo a roles API. Se conservan para impedir reutilización de rutas borradas;
una colisión de hash solo rechaza la reutilización de otra ruta, nunca habilita un borrado adicional.
Las RPC son ejecutables solo por `service_role`. El borrado de archivos se hace exclusivamente con
`storage.from('payment-vouchers').remove(paths)`, nunca con DELETE SQL en `storage.objects`.

Si Storage falla o el proceso se interrumpe, las marcas quedan y la siguiente pasada reintenta los objetos
que todavía existan. Dos ejecuciones solapadas pueden pedir borrar el mismo objeto: es idempotente.
La respuesta `200 {"selected": N, "deleted": M}` cuenta candidatos y rutas enviadas con éxito a Storage
(incluye objetos ya eliminados por una ejecución concurrente). Un fallo de Storage devuelve 500 para alertar/reintentar.

## Activación por el dueño después de revisar el PR

1. Tras el futuro merge, aprobar **Deploy database** para la migración `20261105031219_voucher_purge.sql`
   siguiendo `docs/workflow.md`; comprobar la ejecución verde y la versión en *Migrations after*.
   Es aditiva: el código anterior sigue funcionando. Antes de la migración, el nuevo cron falla con 500 sin borrar.
2. Con `CRON_SECRET` ya configurado, añadir al scheduler externo una llamada **diaria**:
   `POST https://<HOST_DE_PLATAFORMA>/api/cron/voucher-purge`, cabecera `Authorization: Bearer <CRON_SECRET>`.
   Comprobar 200 con contadores y `cron.voucher_purge.completed` en Vercel Logs; alertar por 401/500.
   Si hay más de 100 candidatos, se procesan en pasadas posteriores; aumentar la frecuencia si hace falta.
   No se añade `vercel.json`: el patrón del repositorio usa scheduler externo (ver SD-408).
3. Hasta programarlo no hay purga automática. Confirmar por separado la propuesta de cinco años;
   no afecta al cron actual porque los aprobados permanecen protegidos.

## Espejos Airbnb entre unidades combinadas (SD-1160)

Cuando Airbnb enlaza una casa completa con sus unidades, puede emitir «Airbnb (Not available)»,
«Not available» o «Blocked» en el calendario relacionado. El importador conserva solo una marca booleana,
sin guardar el título. Si las sombras de reservas Airbnb relacionadas cubren todas las noches, omite el
espejo sin conflicto. Si llegó primero el espejo, la reserva real lo reemplaza y libera sus sombras,
incluido cualquier hermano bloqueado por una casa completa. Otros canales, bloqueos manuales,
coberturas parciales y solapes entre reservas reales mantienen las reglas habituales.

Los espejos existentes se importaron con `ical_blocked=false`, por lo que la recuperación puede necesitar dos rondas:
después de aprobar **Deploy database**, pulsar **Sincronizar ahora** en cada calendario y repetir una vez
más en todos los calendarios (o esperar 30 minutos). La primera ronda marca los espejos; la segunda permite
recuperar las reservas reales que se procesaron antes de marcar su espejo.
Los conflictos se recalculan por feed; las decisiones de ocultarlos (`ical_conflict_dismissals`) no cambian.
El código admite la BD anterior mientras se espera la aprobación de la migración.

## Límite de peticiones públicas (SD-409)

Cotizar, crear la reserva y registrar el comprobante pasan por `allowPublicRequest` (`lib/dal/public/rate-limit.ts`).
Los contadores viven en la tabla `public_rate_limits` (RPC `check_public_rate_limit`, ventana fija); la clave es un
HMAC (con `CRON_SECRET`) de la IP o del email, así que la base nunca guarda IPs ni emails.

| Acción | Límite por IP | Extra |
|---|---|---|
| Cotizar | 30 / 10 min | |
| Reservar | 10 / hora | 5 / hora por email |
| Registrar comprobante | 10 / hora | |

- Al excederse, el huésped ve «Demasiadas solicitudes, inténtalo en unos minutos». Se registra `ratelimit.blocked`.
- Sin `CRON_SECRET` (desarrollo local) no se limita. Si el contador falla, la petición pasa y se registra `ratelimit.check_failed`.
- La IP sale de `x-vercel-forwarded-for` (solo si corre en Vercel), `x-real-ip` o `x-forwarded-for`. En IPv6 se cuenta por prefijo /64.
  Si una instalación corre detrás de otro proxy, ese proxy debe sobrescribir `x-real-ip`/`x-forwarded-for` y quitar `x-vercel-forwarded-for`.
- `check_public_rate_limit` solo la ejecuta `service_role` (desde `lib/dal/public/rate-limit.ts`); `anon` no puede escribir contadores.
- Requiere `CRON_SECRET` de 32+ caracteres; sin él el límite queda apagado y producción lo registra como `ratelimit.disabled`.
- Alcance: frena el abuso a través de la aplicación. Quien llame a las RPC directamente no pasa por aquí (siguen los
  topes de la base: 3 reservas pendientes por unidad, máximo de cotizaciones por organización, 5 comprobantes por reserva).
- Pendiente: BotID/captcha (añade una dependencia y depende del plan de Vercel; ticket aparte si se observa abuso real).
