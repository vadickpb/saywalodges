# ADR 0020 · Precio acordado por el dueño al registrar una reserva

- Estado: aceptado · Fecha: 2026-12-11 · Complementa ADR 0012 (cotización pública calculada en la base de datos). Ticket: SD-1137.

## Contexto

La regla del proyecto dice que el servidor calcula siempre el precio y nunca se acepta un monto del cliente (ADR 0012). Eso
protege a los huéspedes: nadie puede reservar a un precio que escribió él mismo.

El dueño, en cambio, negocia por WhatsApp o en persona: ofrece un descuento por una estadía larga, una tarifa de familia
o un precio cerrado para una fecha concreta. Al registrar esa reserva desde el calendario necesita guardar **el precio que
acordó**, no el de la tarifa.

## Decisión

Solo la RPC `public.create_calendar_booking` acepta un total acordado (`p_agreed_total_cents`), y únicamente cuando:

1. quien llama es **dueño** de la organización (`private.is_owner`); el personal y el huésped no pueden;
2. el monto es un entero entre 0 y 100 000 000 céntimos y se guarda en la moneda de la propiedad (nunca la envía el cliente);
3. el sistema consulta `private.price_stay` y guarda el precio calculado en `bookings.quoted_total_cents`. Desde SD-1146,
   si devuelve únicamente `MISSING_RATE` y hay precio acordado, permite registrar la reserva sin tarifa: el precio de lista
   queda `NULL`, la cotización privada lleva `manual: true` en su desglose y el adelanto usa el porcentaje de la propiedad.
   Los demás errores de precio siguen rechazándose; sin precio acordado también se rechaza `MISSING_RATE`.

Sin total acordado, el total de la reserva es el calculado. Los flujos públicos (`create_booking_from_quote`,
`create_localized_booking_from_quote`) no cambian: siguen ignorando cualquier monto del cliente.

## Consecuencias

- La excepción es estrecha: una sola función, solo para el dueño, con el precio de tarifa guardado al lado.
- Un dueño comprometido podría registrar un precio arbitrario, pero ya puede registrar pagos y bloqueos de cualquier monto
  (`record_manual_payment`); no se amplía lo que puede hacer.
- Los informes de finanzas siguen sumando lo cobrado (pagos aprobados), no el precio de tarifa.
- Un test pgTAP comprueba que el personal no puede usar la función y que el precio calculado se conserva.
