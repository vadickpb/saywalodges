# 15. Importar Airbnb e ingresos y gastos desde Excel

## Para qué sirve

Completa el calendario y los cobros desde archivos. Disponible si tu plan lo incluye. Pendientes = por cobrar, no ingreso; Pagados = ingreso neto depositado.

## Dónde está

Dinero → Finanzas → Importar historial de Airbnb (`/app/finance/importar`); Importar ingresos y gastos (`/app/finance/importar-movimientos`). Para: dueño.

## Pasos

1. En Airbnb descarga dos archivos separados: **Ganancias → Pendientes → Descargar CSV** y **Ganancias → Pagados → Descargar CSV**. Cárgalos uno por uno en la misma pantalla de HostStay.
2. Elige **CSV de Airbnb (máximo 2 MB)** y pulsa **Ver vista previa**. En **Anuncio → casa del calendario**, asigna cada anuncio a la casa correcta. Pulsa **Actualizar vista previa** tras cambiar una casa o el tipo de cambio.
3. Revisa **Se importará**, **Ya importada**, **Se actualizará**, **Se registrará al terminar la estadía**, **Error** e **Ignorada**. Lee también **Con advertencia** y el detalle de cada fila.
4. En Pagados con dólares, completa **Tipo de cambio: S/ por 1 USD**. Revisa bruto, comisión y **Depositado**; en Pendientes revisa **Por cobrar**. Pulsa **3. Importar** y atiende **Revisar a mano**.
5. Puedes volver a subir un archivo: nunca duplica ingresos; puede actualizar los importados. Los pagados de estadías sin terminar se omiten por ahora: vuelve a importar al terminar. Una transferencia al banco no se cuenta como otro ingreso.
6. Para otros gastos o ingresos, abre **Importar ingresos y gastos** → **Descargar plantilla**. Complétala en Excel, guárdala como CSV, elige el archivo, pulsa **Ver vista previa**, revisa y pulsa **Importar**.

## Cómo sabes que salió bien

Ves «Importación terminada» para Airbnb o «Importación completada» para movimientos. Compara los conteos con Calendario y Finanzas. Pendientes no genera ingresos.

## Si algo falla

«Empareja todos los anuncios con una casa antes de importar.»: asigna cada casa y actualiza la vista previa. «El archivo supera 2 MB.»: descarga períodos menores. «El calendario se procesó, pero no se pudieron registrar los ingresos. Vuelve a importar el archivo para reintentarlo sin duplicados.»: repite el mismo archivo.

<!-- captura: Vista previa ficticia de pendientes y pagados con estados, casas y totales -->

Actualizado para v1.1
