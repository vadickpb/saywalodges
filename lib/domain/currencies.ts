import { z } from "zod";

// The property selector and its validation share this list. New installations use PEN.
export const CURRENCIES = [
  { code: "PEN", label: "Soles (S/)" },
  { code: "USD", label: "Dólares (US$)" },
] as const;
export const currencySchema = z.enum(CURRENCIES.map((currency) => currency.code));
export type Currency = z.infer<typeof currencySchema>;
export const CURRENCY_ERROR = "No se pudo guardar la moneda. Actualiza la página y vuelve a intentarlo.";
