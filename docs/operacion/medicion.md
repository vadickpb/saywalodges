# Línea base de operación en móvil

Mide los siete casos **antes del lote 18** y repítelos **al cerrar cada lote**. Conserva la columna «Antes». Agrega un par de columnas «Después» y «Fecha» por cada lote para guardar el historial.

## Cómo medir

1. Entra como dueño desde tu celular y deja **Hoy** (`/app`) abierto, arriba de la página. Usa el mismo celular, navegador y tipo de conexión en cada ronda. Ten a mano los datos de cada caso y los CSV ya descargados. Usa una demo con datos de prueba que permitan guardar reservas, gastos y cobros.
2. Abre el **Cronómetro** de la app Reloj, ponlo en cero, pulsa **Iniciar** y vuelve enseguida a **Hoy**. Incluye las esperas del panel. Al llegar al resultado indicado en la tabla, vuelve enseguida a Reloj y pulsa **Detener**. Si alguien te acompaña, puede usar el cronómetro de su celular desde que tienes Hoy abierto hasta el resultado. Usa siempre el mismo método, porque cambiar de app añade segundos.
3. Cuenta un toque por cada control que pulses, incluidos los campos, las opciones de fecha, el pegado y la selección de archivos. Cuenta cada pulsación prolongada como un toque. Excluye las teclas para escribir, los deslizamientos y los gestos para manejar el cronómetro. Pídele a alguien que cuente o usa una grabación de pantalla de la demo para revisar los pasos después.
4. Anota el tiempo en segundos, los toques y la fecha de cada intento. Vuelve a **Hoy** y pon el cronómetro en cero antes del siguiente caso. Entre rondas usa casos equivalentes, con las mismas condiciones de partida. Por ejemplo, usa fechas libres comparables para una reserva y el mismo número de filas y anuncios para los CSV. Si no llegas al resultado, anota «Incompleto», el tiempo y los toques hasta ese punto, y el motivo.

## Hoja de medición

| Caso | Meta | Pasos en el panel actual, desde Hoy | Antes (s / toques) | Fecha antes | Después (s / toques) | Fecha después / lote |
| --- | --- | --- | --- | --- | --- | --- |
| Entender Hoy | 10 s | En **Hoy** (`/app`), lee **Pendientes**, **Llegadas** y **Salidas**. Detén el cronómetro cuando puedas decir qué requiere atención y cuántas llegadas y salidas hay hoy. Si una tarjeta indica que falló la carga, anota el fallo. | ___ / ___ | ___ | ___ / ___ | ___ |
| Reserva manual | 60 s | **Reservas → Nueva reserva manual** (`/app/bookings/nueva`). Completa **Unidad**, **Entrada**, **Salida**, **Huéspedes** y **Nombre del huésped**. Deja **Idioma del huésped** en Español para este caso. Pulsa **Crear reserva manual**. Termina al abrirse la ficha de la reserva. | ___ / ___ | ___ | ___ / ___ | ___ |
| Gasto | 20 s | **Dinero → + Egreso** (`/app/finance/new?type=expense`). Elige **Categoría**, escribe **Monto** y revisa **Moneda** y **Fecha**. Usa un gasto general en soles, sin comprobante, en todas las rondas. Pulsa **Registrar**. Termina cuando veas el egreso en Finanzas. | ___ / ___ | ___ | ___ / ___ | ___ |
| Cobro de Booking | 30 s | Usa un cobro recibido que aún no esté registrado, de una estadía que no se haya importado por iCal. Ve a **Dinero → + Alquiler** (`/app/finance/new?type=rental`). Completa **Casa**, **Llegada**, **Salida**, **Canal → Booking**, **Monto cobrado**, **Moneda** y **Fecha del cobro**. Si hay comisión, completa **Comisión de la plataforma**. Si es en dólares, revisa **Tipo de cambio a soles**. Pulsa **Registrar**. Termina cuando veas el ingreso de Booking en Finanzas. | ___ / ___ | ___ | ___ / ___ | ___ |
| Cotización | 30 s | **Reservas → Cotizar** (`/app/quotes`). Completa **Unidad**, **Huéspedes**, **Entrada**, **Salida** e **Idioma del mensaje**. Pulsa **Generar cotización** y luego **Copiar para WhatsApp**. Termina al ver **Copiado**. | ___ / ___ | ___ | ___ / ___ | ___ |
| Importar Airbnb | 2 min | **Dinero → Importar** (`/app/finance/importar`). En **Elige tu archivo CSV**, selecciona el archivo de **Pagados**. Pulsa **Ver vista previa**, revisa las filas y asigna a cada anuncio su casa si hace falta. Si editas el tipo de cambio, pulsa **Actualizar vista previa**. Pulsa **3. Importar** y espera **Importación terminada**. Pulsa **← Volver a Finanzas → Importar** y repite con el CSV completo y reciente de **Pendientes**, que reemplaza la lista anterior. Termina al ver **Importación terminada** por segunda vez. | ___ / ___ | ___ | ___ / ___ | ___ |
| Preparar una publicación | 1 min | **Calendario** (`/app/calendar`) → elige **Mes** y **Unidad / vista** → **Ver calendario**. Identifica un rango libre. Ve a **Ajustes → Mi web → Fotos** (`/app/site/photos`), desplaza las pestañas si hace falta y elige una foto de **Portada y galería** cuya copia tengas guardada en el celular. Pulsa **Ver mi sitio** en el encabezado y copia el enlace público desde la barra del navegador. Abre la app de notas del celular, escribe un borrador corto con casa y fechas, pega el enlace y adjunta la foto. Termina con el borrador listo. | ___ / ___ | ___ | ___ / ___ | ___ |

## Cobros duplicados y tareas por bloqueos

Revisa ambos conteos antes del lote 18 y al cerrar cada lote. Usa periodos de la misma duración y anota sus fechas. Escribe **0** cuando hayas revisado el periodo y no encuentres casos. Si falta revisar, escribe **Pendiente**.

- **Cobros duplicados (meta: 0).** En **Dinero**, compara los ingresos del periodo con los pagos realmente recibidos. Cruza referencia de pago, canal, casa, fechas, importe y moneda. Si un pago figura tres veces, cuenta dos duplicados. Registra la referencia y el origen de cada fila extra. Los abonos distintos y los egresos por comisión son movimientos separados.
- **Tareas por bloqueos conocidos (meta: 0).** Contrasta las tareas de limpieza o preparación del periodo con las fechas y el origen del bloque en **Calendario**. Cuenta una vez cada tarea creada por un bloqueo que no corresponde a una salida real, como un cierre manual, un bloqueo de canal sin reserva o un espejo de otra villa. Incluye las que ya se corrigieron. Anota casa, fechas y tipo de bloqueo.

| Periodo (desde–hasta) | Lote o línea base | Cobros duplicados | Tareas por bloqueos | Referencias o causa |
| --- | --- | --- | --- | --- |
| ___ | Antes del lote 18 | ___ | ___ | ___ |
| ___ | Cierre del lote ___ | ___ | ___ | ___ |
