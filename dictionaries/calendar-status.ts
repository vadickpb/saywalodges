export const calendarStatusDictionary = {
  es: {
    title: "Alertas de calendarios",
    noFeeds: "No hay calendarios externos conectados para importar reservas.",
    feedsUnavailable: "No pudimos leer la sincronización de los calendarios.",
    conflictsUnavailable: "No pudimos leer los conflictos de calendario.",
    lastSuccess: "Última lectura correcta (hora de Lima)",
    never: "Nunca",
    stale: "Las reservas del canal llevan más de 2 horas sin actualizarse.",
    firstReadPending: "Todavía no hay una lectura correcta para este calendario.",
    checkFeed: "Revisar sincronización",
    otherChannel: "Otro canal",
    unknownFeed: "Calendario externo",
    noPendingBookings: "Sin pendientes de reservas",
    conflictCount: (count: number) => count === 1 ? "1 conflicto de calendario" : `${count} conflictos de calendario`,
    viewDate: (date: string) => `Ver ${date} en Calendario`,
    errors: {
      URL: "El enlace del calendario no está permitido.",
      NETWORK: "No se pudo descargar el calendario.",
      SIZE: "El calendario supera el tamaño permitido.",
      FORMAT: "El formato del calendario no es válido.",
    },
    importFailed: "No se pudo importar el calendario.",
  },
  en: {
    title: "Calendar alerts",
    noFeeds: "No external calendars are connected to import reservations.",
    feedsUnavailable: "We couldn't read calendar sync status.",
    conflictsUnavailable: "We couldn't read calendar conflicts.",
    lastSuccess: "Last successful read (Lima time)",
    never: "Never",
    stale: "Reservations from this channel haven't updated in over 2 hours.",
    firstReadPending: "This calendar hasn't had a successful read yet.",
    checkFeed: "Review sync",
    otherChannel: "Other channel",
    unknownFeed: "External calendar",
    noPendingBookings: "No pending booking tasks",
    conflictCount: (count: number) => count === 1 ? "1 calendar conflict" : `${count} calendar conflicts`,
    viewDate: (date: string) => `View ${date} in Calendar`,
    errors: {
      URL: "The calendar link is not allowed.",
      NETWORK: "The calendar could not be downloaded.",
      SIZE: "The calendar exceeds the size limit.",
      FORMAT: "The calendar format is invalid.",
    },
    importFailed: "The calendar could not be imported.",
  },
};

export function calendarImportError(code: string, lang: keyof typeof calendarStatusDictionary) {
  const { errors, importFailed } = calendarStatusDictionary[lang];
  switch (code) {
    case "URL": return errors.URL;
    case "NETWORK": return errors.NETWORK;
    case "SIZE": return errors.SIZE;
    case "FORMAT": return errors.FORMAT;
    default: return importFailed;
  }
}
