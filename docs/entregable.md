# Entregable v1.1: qué es, qué está listo y qué falta

Foto del **2026-12-22**. La mantiene el coordinador (Claude). Cada fila dice cómo se comprobó. Es la página que
responde «¿cuándo tengo algo terminado?». El detalle de cada paso del dueño está en
[`lanzamiento-saywa-lodges.md`](lanzamiento-saywa-lodges.md) y el plan de negocio en
[`plan-negocio-hoststay.md`](plan-negocio-hoststay.md).

## El entregable son dos cosas

1. **Saywa Lodges funcionando de verdad** (instalación n.º 1 y caso de éxito). Está terminado cuando:
   - **a.** entra una reserva real pagada por el sistema;
   - **b.** correo, calendario y respaldos funcionan una semana seguida sin alertas;
   - **c.** el historial de Airbnb está importado y cuadra con lo depositado;
   - **d.** hay un inventario impreso en cada casa.
2. **HostStay v1.1, listo para instalar en un cliente**:
   - versión etiquetada (`v1.1.0`);
   - manual por pantalla (`docs/ayuda/`);
   - kit de entrega (`docs/entrega/`: checklist, acta, correos, plantilla de incidencia y guion de demo);
   - contrato borrador (`docs/legal/`);
   - demo pública (`docs/demo.md`).

Se agrega una función nueva **solo** si alguna de estas dos piezas no se puede entregar sin ella.

## Estado hoy

| Área | Estado | Cómo se comprobó | Quién |
|---|---|---|---|
| Web pública `www.saywalodges.com` `/es` y `/en` | ✅ | HTTP 200 | — |
| Panel | ✅ en `saywalodges.vercel.app` · ⚠️ falta `app.saywalodges.com` | `/login` 200; el dominio `app.` no está en Vercel | Dueño |
| Código en producción | ✅ `main` (#189) *Ready* | Vercel | — |
| Base de datos | ✅ migraciones al día | *Deploy database* de #188 en verde | — |
| Crons (iCal, expirar, correos, WhatsApp, resumen) | ✅ las 5 rutas responden 200 | *Scheduled crons* del 22-dic | — |
| Monitor *Installation health* | ✅ verde cada hora | Actions | — |
| Correo a huéspedes y al dueño | ⚠️ el cron funciona; falta confirmar el dominio *Verified* en Resend | No hay acceso a Resend | Dueño |
| Respaldos | ❌ Supabase sigue en plan free | `lanzamiento-saywa-lodges.md` A1 | Dueño |
| Calendarios Airbnb entre casas combinadas | ✅ arreglado | SD-1160 desplegado | — |
| Importar Airbnb (pendientes y pagados) | ✅ desplegado; falta que importes tus archivos | SD-1161, SD-1162 y SD-1163 (#191) | Dueño (importar) |
| Inventario imprimible | ✅ desplegado (Mi web → Inventario → Imprimir) | SD-1303 (#192) | Dueño (imprimir) |
| Manual del cliente y kit de entrega | ✅ `docs/ayuda/` (26 capítulos) y `docs/entrega/`; faltan capturas, PDF y ayuda dentro del panel (SD-1421) | #193 | Agente (después) |
| Versión etiquetada | ✅ `v1.1.0` publicada el 22-dic | GitHub Releases | — |
| Dependencias | ⚠️ #190 (18 actualizaciones menores) con CI verde, sin mergear; mayores #70–72 sin decidir | GitHub | Dueño mergea #190; agente triagea las mayores |
| Texto legal de reserva (D1) y cuentas de cobro | ❌ | `decisiones-pendientes.md` | Dueño |
| Reserva de prueba de punta a punta | ❌ | `lanzamiento-saywa-lodges.md` C | Dueño |
| Rutas con `%5C` (SD-1407) | ✅ ya no da 500 (`/login%5C` → 307) | `curl` del 22-dic | — (cerrar ticket) |

## Lo que hacen los agentes (lote 16, sin esperar al dueño)

| Ticket | Qué | Quién | Estado |
|---|---|---|---|
| SD-1163 | El botón «Importar» de Airbnb se activa siempre que se puede y explica por qué no; recuerda qué anuncio va con qué casa | Codex (+ revisión de Claude) | hecho (#191) |
| SD-1303 | Hoja de inventario A4 para imprimir por espacio o por casa | Codex (+ revisión de Claude) | hecho (#192) |
| SD-1106 + SD-1431 | Manual por pantalla (26 capítulos) y kit de entrega | Codex (+ revisión de Claude) | hecho (#193) |
| SD-1164 | Esta página | Claude | hecho (#194) |
| SD-1404 | Publicar la versión 1.1.0 | Claude | hecho (`v1.1.0`, #127) |
| SD-1403 | Decidir las actualizaciones mayores #70, #71 y #72 (probar cada una en su rama) | Claude | después |

## Lo que te toca a ti, en orden (lo mínimo)

1. **Mergear #190** (dependencias menores, CI en verde). El agente no tiene permiso para mergear PRs de Dependabot:
   GitHub → Pull requests → #190 → **Squash and merge**.
2. **Supabase Pro**: sin él no hay respaldos. Ver `lanzamiento-saywa-lodges.md` A1.
3. **Resend**: el dominio de `EMAIL_FROM` tiene que estar en **Verified** (resend.com → Domains). Para comprobarlo:
   - crea una reserva de prueba;
   - mira que llegue el correo.
4. **`app.saywalodges.com`**: ver A2. Es opcional, pero los correos dan más confianza con el dominio propio.
5. **Cuenta de cobro y texto legal (D1)**: carga Yape o la transferencia en **Ajustes**. Manda el texto legal o di que sigues
   con el texto neutro por ahora.
6. **Importar Airbnb** (ya desplegado):
   - primero `airbnb_.csv` (pagados);
   - después `airbnb_pending (1).csv`. No hace falta `airbnb_pending.csv`: tiene las mismas 4 reservas, y subirlo
     igual no duplica nada.
7. **Reserva de prueba controlada**: ver C10.
8. **Imprimir el inventario** de cada casa: Mi web → Inventario → **Imprimir toda la casa**.
9. **Reseñas y redes** (sección 6 del plan, puntos 11 y 12): pide reseña en Google a cada huésped que salga.

Cuando 2, 3, 5 y 7 estén hechos, Saywa Lodges cumple los puntos a y b de «terminado». El punto c lo cumple el paso 6 y el
punto d, el paso 8.
