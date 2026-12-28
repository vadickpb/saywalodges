"use client";

import { useId } from "react";
import { BLOCK_REASONS } from "@/lib/domain/stay-kind";
import { stayKindDictionary } from "@/dictionaries/stay-kind";

const text = stayKindDictionary.es;

/** SD-1169: why the owner closed the dates. Optional; controlled (value + onChange) or part of a plain form (defaultValue). */
export function BlockReasonField({ value, onChange, defaultValue, disabled, errors }: {
  value?: string; onChange?: (value: string) => void; defaultValue?: string; disabled?: boolean; errors?: string[];
}) {
  const id = useId();
  // Uncontrolled: the key remounts the select so a rejected submit keeps the chosen reason (React resets the form after the action).
  return <div className="space-y-2">
    <label htmlFor={id} className="block text-sm font-medium">{text.reason}</label>
    <select key={onChange ? undefined : defaultValue} id={id} name="reason" disabled={disabled} aria-invalid={!!errors}
      {...(onChange ? { value: value ?? "", onChange: (event: React.ChangeEvent<HTMLSelectElement>) => onChange(event.target.value) } : { defaultValue: defaultValue ?? "" })}
      className="h-11 w-full rounded-md border bg-background px-3 focus-visible:outline-ring">
      <option value="">{text.noReason}</option>
      {BLOCK_REASONS.map((reason) => <option key={reason} value={reason}>{text.reasons[reason]}</option>)}
    </select>
    {errors && <p role="alert" className="text-sm text-destructive">{errors.join(" ")}</p>}
  </div>;
}
