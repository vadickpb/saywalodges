# 15. Importar Airbnb e ingresos y gastos desde Excel

## Para qué sirve

Completa el calendario y los cobros desde archivos. Disponible si tu plan lo incluye. Pendientes = por cobrar, no ingreso; Pagados = ingreso neto depositado.

## Dónde está

Dinero → Importar (`/app/finance/importar`); Usar la plantilla de ingresos y gastos (`/app/finance/importar-movimientos`). Para: dueño.

## Pasos

1. En Airbnb descarga dos archivos separados: **Ganancias → Pendientes → Descargar CSV** y **Ganancias → Pagados → Descargar CSV**. Cárgalos uno por uno en la misma pantalla de HostStay.
2. En **Importar**, elige el CSV de Airbnb (máximo 2 MB) y pulsa **Ver vista previa**. En **Anuncio → casa del calendario**, elige cada casa: la vista previa se actualiza sola. Usa **Actualizar vista previa** si necesitas reintentarla. Tras una importación exitosa, este navegador recuerda las casas; revísalas en cada archivo.
3. Revisa **Se guardará como por cobrar**, **Se importará**, **Ya importada**, **Se actualizará**, **Se registrará al terminar la estadía**, **Error** e **Ignorada**. Lee también **Con advertencia** y el detalle de cada fila.
4. En Pagados con dólares, completa **Tipo de cambio: S/ por 1 USD**. Revisa bruto, comisión y **Depositado**; en Pendientes, **Por cobrar**. Pulsa **3. Importar** cuando esté habilitado y atiende **Revisar a mano**.
5. Puedes volver a subir un archivo: nunca duplica ingresos; puede actualizar los importados. Los pagados de estadías sin terminar se omiten por ahora: vuelve a importar al terminar. Una transferencia al banco no se cuenta como otro ingreso.
6. Para otros gastos o ingresos, abre **Importar → Usar la plantilla de ingresos y gastos** → **Descargar plantilla**. Complétala en Excel, guárdala como CSV, elige el archivo, pulsa **Ver vista previa**, revisa y pulsa **Importar**.

## Cómo sabes que salió bien

Debajo del botón aparece «Listo para importar N reservas», con la cantidad en lugar de N. Al terminar ves «Importación terminada» para Airbnb o «Importación completada» para movimientos. Compara los conteos con Calendario y Finanzas.

## Si algo falla

Debajo del botón, «Falta elegir la casa de: …» indica qué anuncios debes asignar; la vista previa se actualizará sola. «Indica el tipo de cambio (S/ por 1 USD)»: completa ese campo. «El archivo no tiene reservas para importar»: en Pagados descarga un período con reservas. Un Pendientes vacío con cabecera válida muestra una advertencia: al importar se quitará todo lo por cobrar. «Empareja todos los anuncios con una casa antes de importar.»: revisa las casas elegidas y espera la actualización automática.

<!-- captura: Vista previa ficticia de pendientes y pagados con estados, casas y totales -->

### Airbnb por cobrar y pagado

Dinero tiene un solo botón **Importar**. Elige primero el CSV: se reconoce Airbnb o la plantilla de ingresos y gastos, y el formulario conserva ese archivo. Para descargar la plantilla usa **Usar la plantilla de ingresos y gastos**.

En Airbnb descarga **Ganancias → Pendientes → Descargar CSV** y **Ganancias → Pagados → Descargar CSV** por separado. **Pendientes = por cobrar, no es ingreso; Pagados = ingreso depositado; subir dos veces no duplica**. Antes de importar, empareja cada anuncio con su casa.

Pendientes reemplaza la lista completa de por cobrar: usa siempre la exportación completa y más reciente. Las reservas que faltan se quitan (pagadas o canceladas); el resultado muestra cuántas se guardaron y cuántas se quitaron. Si hay filas inválidas, corrige el archivo antes de guardar la instantánea. Pagados registra ingresos; una referencia ya pagada nunca se suma al saldo pendiente.

Solo el dueño ve la tarjeta **Airbnb** en Dinero: saldo y número de reservas por moneda, próximo pago, pagado este año (año de Lima) y última importación. Toca el saldo por cobrar para ver código, casa, fechas, neto y cobro previsto; **atrasado** significa que la fecha prevista ya pasó. Los importes PEN y USD se muestran por separado. La lista de por cobrar no almacena nombres ni teléfonos.

Actualizado para v1.1
