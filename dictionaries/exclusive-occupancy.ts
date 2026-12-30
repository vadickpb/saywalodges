export const exclusiveOccupancyDictionary = {
  es: {
    title: "Alquiler exclusivo",
    description: "Si se ocupa una unidad, toda la propiedad queda ocupada esas noches. Vale para reservas, bloqueos y calendarios de Airbnb y Booking. Si cierras fechas a mano en Airbnb, Airbnb no cierra tus otros anuncios: bloquéalas en Calendario o escribe ahí el nombre del huésped. Apagado, cada unidad se alquila por separado.",
    label: "Alquilar a un solo grupo a la vez",
    on: "Activado",
    off: "Desactivado",
    saving: "Guardando…",
    savedOn: "Activado. Cualquier unidad ocupada bloquea a las demás.",
    savedOff: "Desactivado. Las unidades vuelven a alquilarse por separado.",
    conflictTitle: "No se activó y no cambió nada: hay unidades ocupadas a la vez en estas fechas. Libera una de las dos en Calendario y vuelve a intentarlo.",
    conflict: "{a} y {b}: {dates}",
    more: "Y {count} más.",
    unavailable: "Esta opción todavía no está disponible. Inténtalo más tarde.",
    ownerOnly: "Solo el dueño puede cambiar el alquiler exclusivo.",
    error: "No se pudo guardar el cambio. Actualiza la página y vuelve a intentarlo.",
  },
  en: {
    title: "Exclusive rental",
    description: "When one unit is occupied, the whole property is occupied on those nights. Applies to bookings, blocks and the Airbnb and Booking calendars. If you close dates by hand on Airbnb, Airbnb does not close your other listings: block them in Calendar or write the guest's name there. When off, each unit is rented separately.",
    label: "Rent to one group at a time",
    on: "On",
    off: "Off",
    saving: "Saving…",
    savedOn: "On. Any occupied unit blocks the others.",
    savedOff: "Off. Units are rented separately again.",
    conflictTitle: "It was not turned on and nothing changed: some units are occupied on the same dates. Free one of the two in Calendar and try again.",
    conflict: "{a} and {b}: {dates}",
    more: "And {count} more.",
    unavailable: "This option is not available yet. Try again later.",
    ownerOnly: "Only the owner can change exclusive rental.",
    error: "The change could not be saved. Refresh the page and try again.",
  },
};

export type ExclusiveOccupancyText = (typeof exclusiveOccupancyDictionary)["es"];
export type ExclusiveOccupancyLocale = keyof typeof exclusiveOccupancyDictionary;
