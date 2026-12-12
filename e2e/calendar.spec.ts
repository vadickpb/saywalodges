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
