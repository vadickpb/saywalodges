# SD-1144 · notas de implementación y validación

Se confirmó el diagnóstico en Chrome sobre el calendario existente, Villa I, 26–27 de diciembre de 2026:
«Manual», título «Bloqueo», nota «Ocupada por Villa Completa», sin botones para editar o eliminar.
Era una sombra (`derived_from`) del bloqueo real de la unidad combinada; la RPC existente rechaza editar esa sombra.
El nuevo panel resuelve el origen por sesión y RLS y envía su id real y su unidad real a las acciones.

La cancelación reutiliza `cancelBooking` / `cancel_booking`, cuya definición vigente está en
`20261105160000_booking_actions_owner_only.sql`. Exige dueño, acepta confirmed/pending_payment y es idempotente:
cambia el estado a cancelled, elimina bloques booking (y sus sombras por FK), rechaza pagos pending_review y
conserva pagos aprobados e ingresos. No hay reembolso ni nueva RPC de cancelación.
El trigger de correo no crea evento por cancelar; rechazar pagos pendientes puede generar `rejected`, cuyo envío
se omite para reservas cancelled/expired. La app no envía correo directamente.

La función de creación se copia desde `20261216072949_booking_channel.sql`: solo cambia el argumento opcional
final, la variable de bloqueo, la validación/borrado justo antes del insert de calendar_blocks y los grants de firma.
La comparación completa está en [sd-1144-create-calendar-booking.diff](sd-1144-create-calendar-booking.diff).
El replay ocurre antes de esa validación: un reintento no borra otro bloqueo. Cualquier fallo posterior, incluido
registrar el pago, revierte también el borrado. No se toca la base remota.

Despliegue: aprobar la migración por el workflow Deploy database cuando corresponda al PR; sin esa aprobación,
editar notas y convertir muestran un mensaje temporal, mientras el resto de las funciones existentes sigue disponible.
Rollback descrito en el encabezado de la única migración del ticket.

Verificaciones locales completadas el 16 de diciembre de 2026:

- `npm run lint`: sin errores; cuatro warnings preexistentes en tests de cotizar, reservar y WhatsApp.
- `npm run typecheck`: correcto.
- `npm run test`: 171 archivos, 2228 tests correctos.
- `npx supabase@2.122.0 db reset` y `npx supabase@2.122.0 test db`: 56 archivos, 1841 tests correctos.
- `npm run test:e2e -- calendar.spec.ts`: build de producción correcto y 14 tests Playwright correctos,
  incluyendo editar/convertir/cancelar desde el original y desde la sombra, y eliminar el origen desde su sombra.
- `git diff --check`: correcto.

Ejecutar pgTAP después del reset y sin E2E simultáneos: los E2E crean unidades temporales y los tests históricos
de BD verifican los conteos de la semilla. Vitest también debe correr sin los traces HTML temporales de Playwright,
que el guard existente de marca interpreta como archivos de producción hasta que termina Playwright.
La revisión cruzada de corrección y seguridad queda a cargo de la coordinación; este encargo no abre PR.
