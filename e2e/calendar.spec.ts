import { createClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { localBookingStack } from "../scripts/booking-e2e-env.mjs";
import { test, expect } from "./booking.fixture";

// SD-1135: a stay that crosses a month boundary (31 dic → 2 ene) can be picked in the owner calendar,
// even after moving to the next month between the two taps.
test("owner blocks 31 Dec → 2 Jan across a month change", async ({ page, stay }) => {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const year = Number(today.slice(0, 4)) + (today >= `${today.slice(0, 4)}-12-30` ? 1 : 0);
  const start = `${year}-12-31`;
  const end = `${year + 1}-01-02`;

  await page.goto("http://app.localhost:3410/login");
  await page.getByLabel("Email", { exact: true }).fill("owner@saywalodges.com");
  await page.getByLabel("Password", { exact: true }).fill("devpassword123");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/app(?:\/.*)?$/);

  const bar = page.getByRole("region", { name: "Fechas seleccionadas" });
  // November + December are visible: tap the arrival, then move one month forward.
  await page.goto(`http://app.localhost:3410/app/calendar?${new URLSearchParams({ month: `${year}-11`, unit: stay.unitId })}`);
  // Retry the first tap until the client calendar is hydrated and reacts.
  await expect(async () => {
    await page.locator(`[data-date="${start}"]`).click();
    await expect(bar.getByText("Llegada: 31 dic.")).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await page.getByRole("button", { name: "Mes siguiente", exact: true }).click();
  await expect(page.locator(`[data-date="${end}"]`)).toBeVisible();
  // The arrival survived the navigation.
  await expect(bar.getByText("Llegada: 31 dic.")).toBeVisible();
  await page.locator(`[data-date="${end}"]`).click();

  await expect(bar.getByText("31 dic → 2 ene · 2 noches")).toBeVisible();
  await bar.getByRole("button", { name: "Bloquear fechas", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Bloquear fechas", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Bloqueo creado." })).toBeVisible();

  const stack = localBookingStack();
  const admin = createClient<Database>(stack.API_URL, stack.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await admin.from("calendar_blocks").select("period, source").eq("unit_id", stay.unitId).single();
  expect(error).toBeNull();
  expect(data).toEqual({ period: `[${start},${end})`, source: "manual" });
});

// SD-1137: the owner registers a stay from the selected dates with an agreed price and a first payment; the database keeps both prices.
test("owner registers a booking from the calendar with an agreed price and a payment", async ({ page, stay }) => {
  await page.goto("http://app.localhost:3410/login");
  await page.getByLabel("Email", { exact: true }).fill("owner@saywalodges.com");
  await page.getByLabel("Password", { exact: true }).fill("devpassword123");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/app(?:\/.*)?$/);

  await page.goto(`http://app.localhost:3410/app/calendar?${new URLSearchParams({ month: stay.checkIn.slice(0, 7), unit: stay.unitId })}`);
  const bar = page.getByRole("region", { name: "Fechas seleccionadas" });
  // Retry the first tap until the client calendar is hydrated and reacts.
  await expect(async () => {
    await page.locator(`[data-date="${stay.checkIn}"]`).click();
    await expect(bar).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await page.locator(`[data-date="${stay.checkOut}"]`).click();
  await expect(bar.getByText("2 noches")).toBeVisible();
  await bar.getByRole("button", { name: "Registrar reserva", exact: true }).click();

  const dialog = page.getByRole("dialog");
  await dialog.getByText("Airbnb", { exact: true }).click();
  await expect(dialog.getByRole("radio", { name: "Airbnb", exact: true })).toBeChecked();
  await dialog.getByLabel("Código de reserva (opcional)").fill("hmabc12345");
  await dialog.getByLabel("Nombre (opcional)").fill("Ana E2E");
  await dialog.getByLabel(/^Precio total acordado/).fill("300");
  await dialog.getByLabel(/^Monto/).fill("100");
  await dialog.getByLabel("Cómo pagó").selectOption("cash");
  const fx = dialog.getByLabel(/^Tipo de cambio/);
  if (await fx.count()) await fx.fill("3.75");
  await dialog.getByRole("button", { name: "Registrar reserva", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Reserva registrada con su pago." })).toBeVisible();

  const stack = localBookingStack();
  const admin = createClient<Database>(stack.API_URL, stack.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const booking = await admin.from("bookings").select("id, status, total_cents, quoted_total_cents, guest_id, guest_name, expires_at").eq("unit_id", stay.unitId).single();
  expect(booking.error).toBeNull();
  // The system priced 2 nights x 220.00; the owner agreed 300.00; no guest row without an e-mail; confirmed, so it never expires.
  expect(booking.data).toMatchObject({ status: "confirmed", total_cents: 30000, quoted_total_cents: 44000, guest_id: null, guest_name: "Ana E2E", expires_at: null });
  const payment = await admin.from("payments").select("status, amount_cents").eq("booking_id", booking.data!.id).single();
  expect(payment.data).toEqual({ status: "approved", amount_cents: 10000 });

  // SD-1136: the stay shows as one bar with the guest's name, and opening it shows who, when and how much (like Airbnb).
  await expect(page.getByTitle(/^Ana · /).first()).toBeVisible();
  await expect(page.locator(`[data-date="${stay.checkIn}"]`)).toHaveAttribute("aria-label", /Airbnb/);
  await page.locator(`[data-date="${stay.checkIn}"]`).click();
  const panel = page.getByRole("dialog");
  await expect(panel.getByRole("heading", { name: "Ana E2E" })).toBeVisible();
  await expect(panel.getByText("Canal: Airbnb · HMABC12345", { exact: true })).toBeVisible();
  await expect(panel.getByRole("link", { name: "Abrir en Airbnb" })).toBeVisible();
  await expect(panel.getByText("Confirmada", { exact: true })).toBeVisible();
  await expect(panel.getByText("Saldo", { exact: true })).toBeVisible();
  await panel.getByRole("link", { name: "Ver reserva completa y pagos" }).click();
  await expect(page.getByText("Canal: Airbnb · HMABC12345", { exact: true })).toBeVisible();
});
