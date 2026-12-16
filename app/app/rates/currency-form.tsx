"use client";

import { useId, useState } from "react";
import { CURRENCIES, currencySchema, type Currency } from "@/lib/domain/currencies";
import { RowAction } from "@/components/dashboard/row-action";
import { savePropertyCurrencyAction } from "./actions";

export function CurrencyForm({ currency, hasPrices }: { currency: Currency; hasPrices: boolean }) {
  const id = useId();
  const [selected, setSelected] = useState(currency);
  const label = CURRENCIES.find((item) => item.code === selected)!.label;
  return <div className="space-y-2">
    <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => event.preventDefault()}>
      <label htmlFor={id} className="text-sm">Moneda de la propiedad</label>
      <select id={id} name="currency" value={selected} className="rounded-md border bg-background px-3 py-2 text-sm"
        onChange={(event) => { const parsed = currencySchema.safeParse(event.target.value); if (parsed.success) setSelected(parsed.data); }}>
        {CURRENCIES.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}
      </select>
      <RowAction action={savePropertyCurrencyAction} fields={{ currency: selected }} label="Guardar moneda" disabled={selected === currency}
        successMessage="Moneda guardada. Revisa tus tarifas."
        confirm={hasPrices ? { title: "Cambiar moneda de la propiedad", confirmLabel: "Guardar moneda", description: `Cambiar la moneda no convierte los precios: los montos de tus tarifas y cargos se mantienen tal cual y pasarán a expresarse en ${label}. Las reservas y cotizaciones ya creadas conservan su moneda. Revisa tus tarifas después.` } : undefined} />
    </form>
    <p className="text-sm text-muted-foreground">Cambiar la moneda no convierte los precios. Las reservas y cotizaciones ya creadas conservan su moneda.</p>
  </div>;
}
