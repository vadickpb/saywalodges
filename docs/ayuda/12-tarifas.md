# 12. Configurar tarifas y temporadas

## Para qué sirve

Define el precio base, las temporadas y los cargos. Prueba el total antes de enviar una cotización.

## Dónde está

Dinero → Tarifas (`/app/rates`); Simulador (`/app/rates/simulator`). Para: dueño y personal.

## Pasos

1. En **Tarifas por unidad**, pulsa **Añadir tarifa**. Elige **Unidad** y **Temporada**; para el precio normal usa **Tarifa base (fuera de temporadas)**.
2. Completa el precio por noche, viernes/sábado, huésped extra y **Mínimo de noches al llegar**. Revisa la moneda y pulsa **Guardar**.
3. En **Temporadas**, pulsa **Añadir temporada**. Completa **Nombre**, **Inicio (incluido)**, **Fin (primer día sin esta temporada)** y **Prioridad (gana la más alta)**. Guarda y añade una tarifa para cada unidad en esa temporada.
4. Para un feriado visible en la web, marca **Es una fecha especial (se muestra en la web)** y completa sus nombres públicos. En **Cargos**, usa **Añadir cargo** si corresponde.
5. Abre **Simulador**. Completa casa, fechas y huéspedes; pulsa **Calcular**. El simulador no comprueba disponibilidad ni crea reservas.

## Cómo sabes que salió bien

El simulador muestra el desglose y total esperados. **Adelanto de prueba (%)** solo afecta esa simulación.

## Si algo falla

«No tienes una propiedad activa.»: pide a soporte revisar tu acceso. «No se encontró la unidad en tu propiedad activa.»: vuelve a elegirla. Si faltan precios, revisa que cada temporada tenga su tarifa por unidad.

<!-- captura: Tarifa base y simulador con desglose ficticio -->

Actualizado para v1.1
