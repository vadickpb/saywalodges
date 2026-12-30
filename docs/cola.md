# Cola de trabajo

Es la **única fuente del orden de trabajo**. `docs/roadmap.md` dice *qué* es cada ticket; este archivo dice
*cuándo* se hace y *quién* lo hace. Lo mantiene el coordinador (Claude) y el dueño lo aprueba por lotes.
El proceso completo está en [`docs/workflow.md`](workflow.md#modo-automático-sd-901) y la guía del dueño en
[`docs/guia-dueno.md`](guia-dueno.md).

## Cómo se lee

- **Lote**: un grupo de 3–5 tickets con un objetivo común. El dueño aprueba un lote entero con una palabra
  («dale al lote N»); dentro del lote los tickets avanzan solos.
- **Quién**: `Codex` implementa UI, CRUD, textos, tests y docs. `Claude` implementa base de datos, RLS, RPC,
  dinero, seguridad y diseño. Quien no implementa, revisa (si el PR es `risk:high`).
- **Riesgo**: lo pone GitHub solo (`risk:low` / `risk:high`) según los archivos del PR. `risk:low` se mergea
  solo con CI verde; `risk:high` pasa por la revisión de Claude.
- **Estado**: `pendiente` → `en curso` (con rama) → `PR #n` → `hecho`. Un lote se cierra cuando todos sus
  tickets están `hecho` y el dueño revisó la demo.
- Como máximo **3 tickets en curso a la vez**, y nunca dos que toquen los mismos archivos.

## Lote 1 · Cerrar el flujo de reservas (cerrado)

| Ticket | Qué | Quién | Estado |
|---|---|---|---|
| SD-407 | Emails del ciclo de la reserva + aviso al dueño de cada comprobante | Codex | hecho (#74) |
| SD-410 | E2E Playwright del flujo completo en CI | Codex | hecho (#76) |
| SD-412 | Purga de comprobantes huérfanos/rechazados | Codex (+ revisión de seguridad de Claude) | hecho (#75) |
| SD-901 | Trabajo automático: cola, riesgo, auto-merge, guía del dueño | Claude | hecho (#64) |

Cierre de implementación: PRs #74, #76 y #75 mergeados. La decisión de conservación y la puesta en operación de SD-412
siguen abiertas en el roadmap; el cierre del lote no acredita una prueba de la demo por el dueño.

## Lote 2 · Saywa Lodges en producción con huéspedes reales (listo para revisar)

Objetivo: la primera reserva real pagada por el sistema. Es lo que valida el producto antes de venderlo.

| Ticket | Qué | Quién | Estado |
|---|---|---|---|
| SD-902 | Ordenar el roadmap: cerrar los `[~]` que ya cumplen, mover sobrantes a tickets nuevos | Codex | hecho (#77) |
| SD-409 | Anti-abuso: límite por origen, BotID/captcha en cotizar, reservar y subir comprobante | Claude | hecho (#78); BotID/captcha pendiente si hay abuso real |
| SD-413 | Reserva manual, pago de saldo, *snapshot* del huésped, aprobar/cancelar solo el dueño | Claude | hecho (#80, #81, #82, #83) |
| SD-701 | CSP y cabeceras de seguridad | Codex (+ revisión de seguridad) | implementado (ADR 0011); falta verificar en preview (ver `docs/produccion.md`); no bloquea la prueba, sí la publicidad |
| SD-702 | Checklist de producción (backups probados, dominios, cron, monitoreo activo) | Claude + dueño | hecho (#79); el dueño ejecuta el checklist por instalación |

**Auditoría de salida (2026-11-19, SD-1121)**: [`lanzamiento-saywa-lodges.md`](lanzamiento-saywa-lodges.md) lista qué está hecho, qué falta y los pasos exactos del dueño. SD-1120 (#138) programó `booking-emails` y `voucher-purge`. Bloquean la primera reserva: Supabase en plan free, host `app.` sin configurar, y pruebas de Resend/pago/reserva de prueba.

Decisiones del dueño que bloquean este lote: ver [`docs/decisiones-pendientes.md`](decisiones-pendientes.md).

## Lote 2b · Frentes abiertos tras la auditoría (2026-11-19)

El dueño sigue en Supabase **free** (decisión registrada en [`lanzamiento-saywa-lodges.md`](lanzamiento-saywa-lodges.md)), así que se añade respaldo propio. Tres chats en paralelo, sin tocar los mismos archivos; el chat `saywa-datos-casas` sigue con datos y fotos de las villas.

| Chat / worktree | Tickets | Estado |
|---|---|---|
| `saywa-backup` | SD-1122 · volcado diario cifrado (`age`) de BD y Storage a Google Drive; el repo es público, nada de artifacts | en curso |
| `saywa-crm` | SD-601 (huéspedes) → parte pendiente de SD-420 (importar huéspedes y reservas históricas directas) | en curso |
| `saywa-whatsapp` | SD-1009 → SD-1011 → SD-1010 → SD-1012, todo en modo `simulate` hasta que Meta verifique el negocio (D5) | en curso |

Orden después: SD-416/SD-418 (pulido de comprobantes), SD-701 (CSP en Preview, del dueño), SD-605 (auditoría).

## Lote 3 · Versiones y operación para vender

| Ticket | Qué | Quién | Estado |
|---|---|---|---|
| SD-903 | Versiones: `release-please` (CHANGELOG + etiquetas `vX.Y.Z`); `main` → demo, versión → clientes | Claude | en curso (lote 6) |
| SD-605 | Registro de auditoría (cambios de cuentas de pago, aprobaciones) | Claude | pendiente |
| SD-606 | Errores y logs centralizados | Codex | pendiente |
| SD-1009 | WhatsApp: plantillas de reserva y opt-in del huésped | Claude (+ revisión de seguridad) | hecho (#141); falta el trámite de Meta del dueño |
| SD-1011 | WhatsApp: alertas al número del dueño (correo se mantiene) | Claude | hecho (#142) |
| SD-1010 | WhatsApp: reglas y cola idempotente, horario Lima | Claude | hecho (#143) |
| SD-1012 | WhatsApp: bandeja de entrada y auto-respuesta (sin IA) | Claude | hecho (#144) |

## Lote 4 · Mercado Pago

SD-501 → SD-502 → SD-503 → SD-504 → SD-505, en ese orden (cada uno depende del anterior). Claude implementa
501, 502 y 504 (dinero y webhook); Codex 503 y 505.

## Lote 5 · Producto listo para vender e instalar

Objetivo: que cada instalación arranque con los datos del cliente y se maneje cómodo desde el celular.

| Ticket | Qué | Quién | Estado |
|---|---|---|---|
| SD-420 | Asistente de importación único (unidades, tarifas, huéspedes, reservas, gastos) y edición rápida | Claude (RPC) + Codex (pantallas) | en curso: casas y tarifas base hechas (#96, #97); gastos/ingresos CSV hecho (#119, #120); faltan huéspedes y reservas directas (SD-601) y edición rápida |
| SD-421 | Calendario estilo Airbnb, adaptable a móvil, con precios por noche y acciones por rango | Codex (+ revisión de Claude) | hecho (#95, #98, #104, #105; público vía SD-211) |

| SD-211 | Unidades visibles en la web: tarjetas, página por casa, fotos y espacios por unidad, áreas comunes | Claude (BD) + Codex (web y panel) | hecho (#106, #107) |
| SD-212 | Villa completa = Casa 1 + Casa 2, sin doble reserva | Claude | hecho (#108, #109) |
| SD-213 | Fechas especiales en la web (Año Nuevo, Semana Santa, feriados) | Claude (BD) + Codex (web) | hecho (#110, #112) |

Orden: precio por rango (SD-421) → SD-211 → SD-212 → SD-213. Se suman a este lote SD-307 (sincronización iCal automática) y SD-807 (ingresos automáticos), ambos de Claude.

## Lotes 6 a 10 · Comercialización

Plan y motivos del orden: [`plan-comercial.md`](plan-comercial.md). El lote 3 queda repartido entre los lotes 6, 8 y 9.

| Lote | Objetivo | Tickets | Quién |
|---|---|---|---|
| 6 | Vendible tal cual | SD-1101, SD-1102, SD-1103, SD-903, SD-1107 | Claude (1101, 1103, 903), Codex (1102, 1107) |
| 7 | Demo y web de ventas | SD-1007, SD-1104 (hecho), SD-1110 (hecho), SD-1113 (hecho en este PR), SD-1111 (hecho), SD-1114 (hecho en este PR), SD-1115, SD-1112 | Codex; Claude revisa cambios de riesgo alto |
| 8 | WhatsApp automático | SD-1009, SD-1010, SD-1011, SD-1012 | Claude (1010, 1012), Codex (1009, 1011) |
| 9 | Entrega al cliente | SD-1105, SD-1106, SD-1108, SD-605, SD-606 | Claude (1108, 605), Codex (1105, 1106, 606) |
| 10 | CRM y portafolio | SD-601, SD-602, SD-904, SD-703 | Claude (601, 602), Codex (904, 703) |
| 11 | Marketing con datos propios | SD-1201, SD-1202, SD-1203, SD-1204, SD-1205, SD-1206 | Claude (1201, 1203, 1204, 1206), Codex (1202, 1205, pantallas) |

| 12 | Inventario de la casa (por villa y por espacio) | SD-1301, SD-1302, SD-1303, SD-1304; después SD-1305 | Claude (1301, 1305 BD), Codex (1302, 1303, 1304 pantallas); Claude revisa |

| 13 | Errores actuales y bases de la venta (semanas 1–2 de [`plan-negocio-hoststay.md`](plan-negocio-hoststay.md)) | SD-1401, SD-1402, SD-1406, SD-1409 (dueño), SD-1403, SD-1404, SD-1405, SD-1407, SD-1408, SD-1440 | Claude (1401, 1402, 1403, 1404, 1406, 1408), Codex (1407), dueño (1405, 1409, 1440) |
| 14 | Vender y enseñar (semanas 3–4) | SD-1410, SD-1411, SD-1412, SD-1413, SD-1420, SD-1421, SD-1430 (dueño), SD-1431, SD-1432, SD-1441 y SD-1442 (dueño), SD-1422 (dueño) | Codex (1410–1413, 1420, 1421, 1431), Claude (1432); revisa Claude |

El lote 13 va **antes** que los lotes 7 a 12 que aún estén abiertos: desbloquea la primera reserva real. El lote 14 corre en paralelo
con SD-1105, SD-1122 y los tickets del lote 12 que ya están en curso (máximo 3 en curso a la vez).

El lote 4 (Mercado Pago) va entre el 9 y el 10. El lote 12 lo pidió el dueño (2026-11-23) para Saywa Lodges y
puede ir antes de los lotes de comercialización si él lo aprueba («dale al lote 12»).

## Lote 15 · Fácil de usar (fase 1, aprobada 2026-12-18)

Objetivo: el dueño sabe qué hacer hoy en 10 segundos y no ve falsos avisos.

| Ticket | Qué | Quién | Estado |
|---|---|---|---|
| SD-1157 | Pantalla «Hoy» como portada del panel | Codex | hecho (#184) |
| SD-1158 | Menú de 5 secciones sin borrar rutas | Codex | hecho (PR #185) |
| SD-1159 | Estado del sistema con semáforos y acciones | Codex | hecho (#187) |
| SD-1160 | Reconocer espejos Airbnb entre unidades combinadas | Codex | hecho (#186) |
| SD-1161 | Importador único de Airbnb (pedido del dueño 2026-12-18) | Codex | hecho (#188, #189) |
| SD-1163 | Desbloquear Importar de Airbnb, explicar impedimentos y recordar casas | Codex | hecho (#191) |

Congelado: no entran funciones nuevas hasta cerrar este lote.

## Lote 16 · Entregable v1.1 (2026-12-22)

| Ticket | Qué | Quién | Estado |
|---|---|---|---|
| SD-1106 | Manual del cliente: 26 guías por pantalla y plantilla de soporte | Codex | manual escrito; PDF y ayuda en panel pendientes para SD-1421 |
| SD-1431 | Kit de entrega: checklist, acta, bienvenida, seguimiento y demo | Codex | documentación completa; acta como borrador sujeto a revisión legal |
| SD-1303 | Hoja imprimible de inventario por espacio o unidad | Codex | hecho (#192) |
| SD-1165 | «Importar movimientos» reconoce un CSV de Airbnb y lo deriva al importador de Airbnb | Claude | hecho (#196) |
| SD-1166 | Airbnb por cobrar persistente, pagado anual y entrada Importar única | Codex | hecho (#198); migración desplegada; falta importar pendientes en producción |

## Lote 17 · Calendario confiable y Hoy sin falsos avisos (propuesto 2026-12-28)

Meta: ningún bloqueo genera llegadas ni cobros, y Hoy avisa de cada calendario atrasado. Demo: un «Not available» de
Airbnb no aparece como llegada; un feed detenido 2 h muestra alerta con hora y botón. Detalle: roadmap, fase 15.

| Ticket | Qué | Quién | Estado |
|---|---|---|---|
| SD-1167 | Plan de operación en lotes 17–24 | Claude | PR |
| SD-1168 | Matriz de exclusividad y retraso de cada canal | Claude + dueño | pendiente |
| SD-1191 | Alquiler exclusivo: cualquier unidad ocupa toda la propiedad | Claude | PR; tras el deploy, el dueño lo activa en Ajustes |
| SD-1169 | Clasificar bloques y contar cada estadía una vez | Claude | pendiente |
| SD-1170 | Alertas accionables de sincronización y conflictos | Codex | pendiente (tras SD-1169) |
| SD-1171 | Línea base de tiempos en móvil | Dueño + Claude | pendiente |

## Lotes 18–24 · Operación de Saywa (títulos; se detallan al aprobar)

| Lote | Meta verificable | Tickets |
|---|---|---|
| 18 | Una ficha por estadía; cada pago cuenta una vez | SD-1172 (Claude), SD-1173 (Codex), SD-1174 (Claude + Codex), SD-1175 (Claude) |
| 19 | Airbnb en 2 min sin perder saldos | SD-1176 (Codex), SD-1177 (Claude + Codex), SD-1178 (Claude), SD-1179 (Claude) |
| 20 | Operar desde el celular | SD-1180 (Codex), SD-1181 (Claude + Codex), SD-1182 (Codex), SD-1305 opcional |
| 21 | Huésped informado sin escribirle a mano | SD-602 (Claude + Codex), SD-1183 (Claude) |
| 22 | Web que convierte en móvil | SD-1184, SD-1186, SD-1187 (Codex), SD-1185 (Claude) |
| 23 | Promocionar fechas libres y medir ventas | SD-1188 (Claude), SD-1189 (Codex), SD-1201 (Claude) |
| 24 | Resultados para decidir | SD-1190 (Claude), SD-1205 (Codex), SD-1206 (Claude) |

Mejoras comerciales de HostStay: siguen en los lotes 13–14; no compiten con estos lotes sin aprobación del dueño.

## Después (sin lote)

| Ticket | Qué | Quién | Estado |
|---|---|---|---|
| PP-10 | PDF de guía y contraseñas memorables | Codex | mergeado (#85) |
| PP-11 | PDF desde el editor, impresión sin página vacía, referencias de fotos, texto WhatsApp y mensaje personalizado | Codex | completado (#86) |
| SD-419 | Importar historial CSV de Airbnb en Finanzas | Claude (partes 1–3), Codex (parte 4) | hecho (#88, #90; neto #91)|

SD-1006 (web de ventas, necesita precio aprobado), SD-601 y SD-602 (CRM y check-in), SD-807 (ingresos
automáticos), SD-307 (sincronización iCal programada), SD-703 (portafolio), SD-1001 pendiente (`siteOrigin`),
SD-108 (límites/privilegios en BD), SD-414 (FK de reservas),
SD-419 (importar historial Airbnb, ver roadmap), SD-415 (concurrencia en CI), SD-416 (comprobante purgado) SD-417 (borrado de aprobados tras decidir el plazo) y SD-418 (aviso de revisión demorada).

## Mantenimiento semanal (lunes, automático)

- Dependabot abre PRs de dependencias (`risk:high`): Claude los revisa y mergea en una pasada.
- `Installation health` vigila las instalaciones y avisa por email si algo falla.
- El coordinador limpia worktrees y ramas locales ya mergeadas.
