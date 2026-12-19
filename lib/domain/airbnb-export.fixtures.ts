// Synthetic exports only. Never copy downloaded guest/bank data into fixtures.
export const pendingHeader = "Fecha,Tipo,Código de confirmación,Estado de la reservación,Fecha de la reservación,Fecha de inicio,Fecha de finalización,Noches,Huésped,Contacto,Adultos,Niños,Bebés,Anuncio,Detalles,Código de referencia,Moneda,Monto,Tarifa por servicio,Tarifa de limpieza,Ingresos brutos,Impuestos liquidados por Airbnb,Ingresos del año";
export const paidHeader = "Fecha,Llega en esta fecha,Tipo,Código de confirmación,Estado de la reservación,Fecha de la reservación,Fecha de inicio,Fecha de finalización,Noches,Huésped,Contacto,Adultos,Niños,Bebés,Anuncio,Detalles,Código de referencia,Moneda,Monto,Total pagado,Tarifa por servicio,Tarifa de Pago rápido,Tarifa de limpieza,Ingresos brutos,Impuestos liquidados por Airbnb,Ingresos del año";
export const oldHeader = paidHeader.replace("Anuncio", "Espacio").replace("Total pagado", "Ingresos recibidos").replace("Tarifa por servicio", "Tarifa de servicio").replace("Tarifa de Pago rápido", "Tarifa por Pago rápido").replace("Impuestos liquidados por Airbnb", "Impuesto liquidado por Airbnb").replace("Ingresos del año", "Año de ingresos");
const base: Record<string, string> = {
  Fecha: "12/01/2026", Tipo: "Reservación", "Código de confirmación": "HMTEST1234", "Estado de la reservación": "Confirmada",
  "Fecha de la reservación": "10/01/2026", "Fecha de inicio": "11/28/2026", "Fecha de finalización": "11/30/2026", Noches: "2",
  Huésped: "Persona Sintética", Contacto: "+51 999 000 000", Adultos: "2", Niños: "1", Bebés: "5",
  Anuncio: "Casa Prueba", Espacio: "Casa Prueba", Moneda: "PEN", Monto: "85.00", "Ingresos brutos": "100.00",
  "Tarifa por servicio": "15.00", "Tarifa de servicio": "15.00", "Tarifa de Pago rápido": "0", "Tarifa por Pago rápido": "0",
  Detalles: "SYNTHETIC BANK DO NOT COLLECT", "Código de referencia": "SYNTHETIC PRIVATE REFERENCE",
};
export function exportFixture(header = pendingHeader, changes: Record<string, string>[] = [{}]) {
  const quote = (s: string) => /[,"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  return [header, ...changes.map((c) => header.split(",").map((h) => quote(({ ...base, ...c })[h] ?? "")).join(","))].join("\n");
}
