"use client";

import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createManualBookingAction } from "@/app/app/bookings/actions";
import type { BookingFieldErrors } from "@/lib/domain/booking-validation";
import { BookingErrorSummary } from "./booking-error-summary";
import { invalidBookingControl, revealBookingErrors } from "@/lib/booking-error-focus";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function ManualBookingForm({ units }: { units: { id: string; name: string; maxGuests: number }[] }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const summary = useRef<HTMLDivElement>(null);
  const [fieldErrors, setFieldErrors] = useState<BookingFieldErrors>({});
  // Free-text limits are enforced in the shared schema: native maxLength counts UTF-16 units.
  const fieldProps = (name: string, help?: string) => ({
    "aria-invalid": fieldErrors[name] ? true : undefined,
    "aria-describedby": [help, fieldErrors[name] ? `manual-${name}-error` : undefined].filter(Boolean).join(" ") || undefined,
  });
  const fieldError = (name: string) => fieldErrors[name] ? <p id={`manual-${name}-error`} role="alert" className="text-xs text-destructive">{fieldErrors[name]}</p> : null;
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  useEffect(() => { if (!pending) revealBookingErrors(invalidBookingControl(form.current), summary.current); }, [pending, fieldErrors]);
  const submitting = useRef(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    const data = new FormData(event.currentTarget);
    setError("");
    setFieldErrors({});
    startTransition(async () => {
      try {
        const result = await createManualBookingAction(data);
        if (!result.ok) { setError(result.error); setFieldErrors(result.fieldErrors ?? {}); }
        else {
          setSaved(true);
          router.push(`/app/bookings/${result.bookingId}`);
          return;
        }
      } catch {
        setError("No se pudo completar la acción. Revisa tu conexión e inténtalo de nuevo.");
      }
      submitting.current = false;
    });
  }

  return (
    <form ref={form} noValidate onSubmit={submit} className="space-y-4" aria-busy={pending}>
      <p aria-live="polite" className="text-sm text-destructive">{Object.keys(fieldErrors).length && error === "Revisa los datos marcados." ? "" : error}</p>
      <fieldset disabled={pending || saved} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="manual-unit">Unidad</Label>
          <select id="manual-unit" name="unitId" {...fieldProps("unitId")} required className="h-11 w-full rounded-md border bg-background px-3">
            {units.map((unit) => <option key={unit.id} value={unit.id}>{unit.name} · hasta {unit.maxGuests} huéspedes</option>)}
          </select>{fieldError("unitId")}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2"><Label htmlFor="manual-check-in">Entrada</Label><Input id="manual-check-in" name="checkIn" {...fieldProps("checkIn")} type="date" required />{fieldError("checkIn")}</div>
          <div className="space-y-2"><Label htmlFor="manual-check-out">Salida</Label><Input id="manual-check-out" name="checkOut" {...fieldProps("checkOut")} type="date" required />{fieldError("checkOut")}</div>
        </div>
        <div className="space-y-2"><Label htmlFor="manual-guests">Huéspedes</Label><Input id="manual-guests" name="guests" {...fieldProps("guests")} type="number" min={1} max={50} step={1} defaultValue={1} required />{fieldError("guests")}</div>
        <div className="space-y-2"><Label htmlFor="manual-name">Nombre del huésped</Label><Input id="manual-name" name="name" {...fieldProps("name")} autoComplete="name" required />{fieldError("name")}</div>
        <div className="space-y-2">
          <Label htmlFor="manual-email">Correo (opcional)</Label>
          <Input id="manual-email" name="email" type="email" autoComplete="email"
            {...fieldProps("email", "manual-email-help")} />{fieldError("email")}
          <p id="manual-email-help" className="text-xs text-muted-foreground">Sin correo no se envían avisos al huésped.</p>
        </div>
        <div className="space-y-2"><Label htmlFor="manual-phone">Teléfono (opcional)</Label><Input id="manual-phone" name="phone" {...fieldProps("phone")} type="tel" autoComplete="tel" maxLength={30} />{fieldError("phone")}</div>
        <div className="space-y-2">
          <Label htmlFor="manual-lang">Idioma del huésped</Label>
          <select id="manual-lang" name="lang" {...fieldProps("lang")} defaultValue="es" required className="h-11 w-full rounded-md border bg-background px-3">
            <option value="es">Español</option><option value="en">Inglés</option>
          </select>{fieldError("lang")}
        </div>
        <BookingErrorSummary errors={fieldErrors} renderedFields={["unitId", "checkIn", "checkOut", "guests", "name", "email", "phone", "lang"]}
          form={form} summaryRef={summary} labels={{ checkIn: "Entrada", name: "Nombre del huésped", lang: "Idioma del huésped" }} />
        <Button type="submit">{saved ? "Abriendo reserva…" : pending ? "Creando…" : "Crear reserva manual"}</Button>
      </fieldset>
    </form>
  );
}
