"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  createManualBlock, deleteManualBlock, getCalendarContext, updateManualBlockNote, CALENDAR_ERROR,
} from "@/lib/dal/calendar";
import { manualBlockSchema } from "@/lib/domain/calendar";
import { clearPriceRangeSchema, priceRangeSchema } from "@/lib/domain/price-ranges";
import { clearPriceRange, setPriceRange } from "@/lib/dal/rates";
import { cancelBooking, createCalendarBooking, getBookingsContext } from "@/lib/dal/bookings";
import { calendarBookingError, calendarBookingSchema } from "@/lib/domain/calendar-booking";
import { bookingFailureMessage, bookingFieldErrors, type BookingFieldErrors } from "@/lib/domain/booking-validation";
import { readText, type FormState } from "@/app/app/site/_lib/form-state";
import { updateManualBlockNoteSchema, cancelBookingFromCalendarSchema } from "@/lib/domain/manage-calendar-blocks";

/** Absent means "unchanged"; an empty value means "no reason". */
function optionalReason(formData: FormData): { reason?: string } {
  const reason = formData.get("reason");
  return typeof reason === "string" ? { reason } : {};
}

export async function createManualBlockAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const values = { ...readText(formData, ["unitId", "start", "end", "note"]), ...optionalReason(formData) };
  const ctx = await getCalendarContext();
  if (!ctx) return { ok: false, formError: "No tienes una propiedad activa.", values };
  const parsed = manualBlockSchema.safeParse(values);
  if (!parsed.success) return { ok: false, errors: parsed.error.flatten().fieldErrors, values };
  const result = await createManualBlock(ctx, parsed.data);
  if (!result.ok) return { ok: false, formError: result.error, values };
  revalidatePath("/app/calendar");
  return { ok: true, savedAt: Date.now() };
}

export async function deleteManualBlockAction(formData: FormData) {
  const ctx = await getCalendarContext();
  if (!ctx) return { ok: false, error: "No tienes una propiedad activa." } as const;
  const parsed = z.uuid().safeParse(formData.get("id"));
  if (!parsed.success) return { ok: false, error: CALENDAR_ERROR } as const;
  const result = await deleteManualBlock(ctx, parsed.data);
  if (result.ok) revalidatePath("/app/calendar");
  return result;
}

// SD-421 part 3. Both actions only forward validated text; amounts become cents in the schema and the database re-validates.
export async function setPriceRangeAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const values = readText(formData, ["unitId", "start", "end", "price", "minNights"]);
  const parsed = priceRangeSchema.safeParse(values);
  if (!parsed.success) return { ok: false, errors: parsed.error.flatten().fieldErrors, values };
  const result = await setPriceRange(parsed.data);
  if (!result.ok) return { ok: false, formError: result.error, values };
  revalidatePath("/app/calendar");
  revalidatePath("/app/rates");
  return { ok: true, savedAt: Date.now() };
}

export async function clearPriceRangeAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const values = readText(formData, ["unitId", "start", "end"]);
  const parsed = clearPriceRangeSchema.safeParse(values);
  if (!parsed.success) return { ok: false, errors: parsed.error.flatten().fieldErrors, values };
  const result = await clearPriceRange(parsed.data);
  if (!result.ok) return { ok: false, formError: result.error, values };
  revalidatePath("/app/calendar");
  revalidatePath("/app/rates");
  return { ok: true, savedAt: Date.now() };
}

// SD-1137: register a booking for the selected dates. Owner only; the form sends text, the schema turns it into cents and the database
// prices the stay, so the only amount that can come from here is the total the owner agreed (ADR 0020).
export type CalendarBookingState = { ok: true; message: string } | { ok: false; error: string; fieldErrors?: BookingFieldErrors };

export async function createCalendarBookingAction(_previous: CalendarBookingState | null, formData: FormData): Promise<CalendarBookingState> {
  return saveCalendarBooking(formData, false);
}

export async function convertBlockToBookingAction(_previous: CalendarBookingState | null, formData: FormData): Promise<CalendarBookingState> {
  return saveCalendarBooking(formData, true);
}

async function saveCalendarBooking(formData: FormData, converting: boolean): Promise<CalendarBookingState> {
  const values = readText(formData, [
    "channel", "channelRef", "unitId", "checkIn", "checkOut", "guests", "name", "email", "phone", "lang",
    "agreedTotal", "paid", "method", "reference", "fxRate", "bookingId", "paymentId", "note", "remindOn",
  ]);
  if (!formData.has("channel")) values.channel = "direct";
  if (converting) values.replaceBlockId = String(formData.get("replaceBlockId") ?? "");
  const parsed = calendarBookingSchema.safeParse(values);
  if (!parsed.success) return { ok: false, error: "Revisa los datos marcados.", fieldErrors: bookingFieldErrors(parsed.error) };
  try {
    const ctx = converting ? await getCalendarContext() : await getBookingsContext();
    if (!ctx) return { ok: false, error: "No tienes una propiedad activa." };
    const result = await createCalendarBooking(ctx, parsed.data);
    if (!result.ok) return { ...result, error: bookingFailureMessage(result.error, result.fieldErrors, calendarBookingError(undefined)) };
    revalidatePath("/app/calendar");
    revalidatePath("/app/bookings");
    return { ok: true, message: result.paidCents > 0 ? "Reserva registrada con su pago." : "Reserva registrada." };
  } catch {
    // The DAL already logged a closed machine code. Never forward the thrown message.
    return { ok: false, error: calendarBookingError(undefined) };
  }
}

export async function updateManualBlockNoteAction(formData: FormData) {
  try {
    const ctx = await getCalendarContext();
    const parsed = updateManualBlockNoteSchema.safeParse({ ...readText(formData, ["id", "note"]), ...optionalReason(formData) });
    if (!ctx || !parsed.success) return { ok: false, error: CALENDAR_ERROR } as const;
    const result = await updateManualBlockNote(ctx, parsed.data);
    if (result.ok) revalidatePath("/app/calendar");
    return result;
  } catch { return { ok: false, error: CALENDAR_ERROR } as const; }
}

export async function cancelBookingFromCalendarAction(formData: FormData) {
  try {
    const ctx = await getCalendarContext();
    const parsed = cancelBookingFromCalendarSchema.safeParse(readText(formData, ["bookingId", "reason"]));
    if (!ctx?.isOwner || !parsed.success) return { ok: false, error: CALENDAR_ERROR } as const;
    const result = await cancelBooking(ctx, parsed.data.bookingId, parsed.data.reason);
    if (result.ok) {
      revalidatePath("/app/calendar");
      revalidatePath("/app/bookings");
    }
    return result;
  } catch { return { ok: false, error: CALENDAR_ERROR } as const; }
}
