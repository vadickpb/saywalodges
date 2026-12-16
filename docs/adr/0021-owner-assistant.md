# ADR 0021 · Killa, asistente del dueño

Estado: aceptado · Fecha: 2026-12-16 · Ticket: SD-1142.

## Contexto

El dueño necesita consultar llegadas, salidas, saldos y recordatorios y registrar reservas mientras atiende su alojamiento.
El chat ofrece una entrada breve y familiar; el calendario sigue siendo la autoridad visual para las fechas.
La instalación se configura por variables y módulos, sin ramas por cliente (ADR 0010 y 0019).

## Decisión

Killa («luna» en quechua) vive en un panel flotante exclusivo del dueño. Su nombre es configurable.
Seis mensajes predefinidos consultan la DAL sin IA ni consumo de cuota: hoy, mañana, semana, saldos, recordatorios y ayuda para registrar.
El texto libre usa el SDK oficial `@anthropic-ai/sdk`; se justifica como cliente mantenido por el proveedor, con tipos,
errores y protocolo de herramientas oficiales, evitando un adaptador propio.

La IA tiene herramientas de lectura y una de borrador. Nunca escribe reservas ni pagos. La tarjeta muestra los datos al dueño;
solo «Confirmar y guardar» ejecuta la acción existente del calendario y `createCalendarBooking` (ADR 0020).
La BD conserva sus controles de dueño, disponibilidad, precios e idempotencia. No hay una segunda vía de escritura.

Haiku 5.5 es el modelo predeterminado. Se permiten Sonnet 5.5 y Opus 5.5 por configuración cerrada.
Cada organización tiene un límite mensual (300 por defecto, mes civil de Lima); una RPC con bloqueo de fila consume
una consulta antes de llamar al proveedor. Un intento fallido también consume; un bucle tiene como máximo cuatro llamadas,
2000 tokens de salida por llamada y 25 segundos compartidos de espera al proveedor, sin reintentos automáticos.
El límite de mensajes limita consultas, no garantiza un presupuesto monetario exacto. Los botones siguen siendo gratuitos.

## Privacidad y consecuencias

La conversación solo vive en el estado del navegador: no hay historial en BD ni almacenamiento local.
Anthropic es encargado del tratamiento de las consultas enviadas; la instalación debe reflejarlo en su información de privacidad.
El modelo recibe el texto que escribe el dueño, hasta diez mensajes de contexto y los campos mínimos de las consultas:
primer nombre, unidad, fechas e importes. Los resultados no incluyen correos ni teléfonos completos; las notas de recordatorios
se filtran para omitir estos datos de contacto. Los registros de errores contienen categorías, nunca mensajes del proveedor.
Las notas y nombres de herramientas se tratan como datos, nunca como instrucciones.

El ledger guarda únicamente contadores por organización y mes, con RLS y sin permisos directos de usuarios.
La cuota y los tokens se leen/escriben por RPC con condición de dueño verificada, usando la sesión del usuario; nunca service-role.
El personal no puede consumir cuota, modificar tokens ni consultar el ledger, ni siquiera mediante PostgREST directo.
Las respuestas de IA pueden equivocarse: las tarjetas y el calendario permiten revisar antes de confirmar.
Si falta la clave, la cuota es cero o se desactiva el módulo, el comportamiento queda explícito en el panel.

## Actualización SD-1143

El nombre predeterminado pasa a Luma; `ASSISTANT_NAME` mantiene la personalización por instalación.
El texto siempre está habilitado: un router puro resuelve consultas rápidas, saludos y ruido antes de comprobar IA o cuota.
Las respuestas locales ofrecen hasta cuatro opciones validadas. Solo las consultas restantes llegan al modelo,
con un máximo local de 500 caracteres. El prompt guía el rechazo de temas ajenos, sin garantizar un filtro estricto.
Cada mensaje que llega al modelo consume una unidad, incluso si está fuera de tema. No hay migración ni nueva dependencia.
