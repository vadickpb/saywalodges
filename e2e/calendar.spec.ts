import { createClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { localBookingStack } from "../scripts/booking-e2e-env.mjs";
import { test, expect } from "./booking.fixture";
import type { Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

async function openCalendar(page: Page, unitId: string, month: string) {
  await page.goto("http://app.localhost:3410/login");
  await page.getByLabel("Email", { exact: true }).fill("owner@saywalodges.com");
  await page.getByLabel("Password", { exact: true }).fill("devpassword123");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/app(?:\/.*)?$/);
  await page.goto(`http://app.localhost:3410/app/calendar?${new URLSearchParams({ month, unit: unitId })}`);
  // A working selection verifies hydration before sending low-level pointer/touch input.
  await expect(async () => {
    await page.locator('[data-date][aria-label*="Libre"]').first().click();
    await expect(page.getByRole("region", { name: "Fechas seleccionadas" })).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await page.keyboard.press("Escape");
}

test("mouse drag crosses December into January", async ({ page, stay }) => {
  await page.setViewportSize({ width: 1500, height: 1800 });
  await openCalendar(page, stay.unitId, "2027-12");
  const start = page.locator('[data-date="2027-12-31"]');
  const end = page.locator('[data-date="2028-01-02"]');
  const a = (await start.boundingBox())!;
  const b = (await end.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect(page.getByRole("region", { name: "Fechas seleccionadas" })).toContainText("31 dic → 2 ene · 2 noches");
});

test("pen long press crosses visible months and Escape cancels the preview", async ({ page, stay }) => {
  await page.setViewportSize({ width: 1500, height: 1800 });
  await openCalendar(page, stay.unitId, "2027-12");
  const start = page.locator('[data-date="2027-12-31"]');
  const end = page.locator('[data-date="2028-01-02"]');
  const a = (await start.boundingBox())!;
  const b = (await end.boundingBox())!;
  const pen = { pointerType: "pen", pointerId: 32, isPrimary: true, button: 0, buttons: 1 };
  const from = { ...pen, clientX: a.x + a.width / 2, clientY: a.y + a.height / 2 };
  const to = { ...pen, clientX: b.x + b.width / 2, clientY: b.y + b.height / 2 };
  await start.dispatchEvent("pointerdown", from);
  await page.waitForTimeout(350);
  await end.dispatchEvent("pointermove", to);
  await expect(end).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(end).toHaveAttribute("aria-pressed", "false");
  await end.dispatchEvent("pointerup", { ...to, buttons: 0 });
  await expect(page.getByRole("region", { name: "Fechas seleccionadas" })).toHaveCount(0);
  await start.dispatchEvent("pointerdown", from);
  await page.waitForTimeout(350);
  await end.dispatchEvent("pointermove", to);
  await end.dispatchEvent("pointerup", { ...to, buttons: 0 });
  await expect(page.getByRole("region", { name: "Fechas seleccionadas" })).toContainText("31 dic → 2 ene · 2 noches");
});

test.describe("touch calendar", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("a slow departure tap keeps the already selected arrival", async ({ page, stay }) => {
    await openCalendar(page, stay.unitId, "2027-12");
    const start = page.locator('[data-date="2027-12-08"]');
    const end = page.locator('[data-date="2027-12-10"]');
    await start.tap();
    await end.scrollIntoViewIfNeeded();
    const rect = (await end.boundingBox())!;
    const point = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    await page.waitForTimeout(450);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(page.getByRole("region", { name: "Fechas seleccionadas" })).toContainText("8 dic → 10 dic · 2 noches");
    await cdp.detach();
  });

  test("a vertical swipe before 300ms scrolls without starting a drag", async ({ page, stay }) => {
    await openCalendar(page, stay.unitId, "2027-12");
    const start = page.locator('[data-date="2027-12-08"]');
    await start.scrollIntoViewIfNeeded();
    const rect = (await start.boundingBox())!;
    const point = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    const scrollBefore = await page.evaluate(() => window.scrollY);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove", touchPoints: [{ x: point.x, y: point.y - 100 }],
    });
    await page.waitForTimeout(400);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(page.locator('[data-date][aria-pressed="true"]')).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Fechas seleccionadas" })).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scrollBefore);
    await cdp.detach();
  });

  test("long press and real touch drag select a range; cancellation and short taps remain available", async ({ page, stay }) => {
    await openCalendar(page, stay.unitId, "2027-12");
    const start = page.locator('[data-date="2027-12-08"]');
    const end = page.locator('[data-date="2027-12-10"]');
    await start.scrollIntoViewIfNeeded();
    const a = (await start.boundingBox())!;
    const b = (await end.boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const from = { x: a.x + a.width / 2, y: a.y + a.height / 2 };
    const to = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
    await page.waitForTimeout(350);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [to] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    const bar = page.getByRole("region", { name: "Fechas seleccionadas" });
    await expect(bar).toContainText("8 dic → 10 dic · 2 noches");
    await expect(page.getByText("Mantén presionado un día y arrastra, o toca llegada y salida.")).toBeVisible();
    await page.keyboard.press("Escape");
    await start.scrollIntoViewIfNeeded();
    await start.dispatchEvent("pointerdown", {
      pointerType: "touch", pointerId: 22, isPrimary: true, button: 0, clientX: from.x, clientY: from.y,
    });
    await page.waitForTimeout(350);
    await expect(start).toHaveAttribute("aria-pressed", "true");
    await start.dispatchEvent("pointercancel", { pointerType: "touch", pointerId: 22 });
    await expect(start).toHaveAttribute("aria-pressed", "false");
    await start.tap();
    await end.tap();
    await expect(bar).toContainText("2 noches");
    await page.keyboard.press("Escape");
    await start.scrollIntoViewIfNeeded();
    const restart = (await start.boundingBox())!;
    await start.dispatchEvent("pointerdown", {
      pointerType: "touch", pointerId: 24, isPrimary: true, button: 0,
      clientX: restart.x + restart.width / 2, clientY: restart.y + restart.height / 2,
    });
    await page.waitForTimeout(350);
    await start.dispatchEvent("pointerup", {
      pointerType: "touch", pointerId: 24, clientX: restart.x + restart.width / 2, clientY: restart.y + restart.height / 2,
    });
    await page.keyboard.press("Escape");
    // A touch that begins on a month heading must reset the previous drag flag too.
    const heading = page.getByRole("heading", { name: "diciembre 2027", exact: true });
    await heading.scrollIntoViewIfNeeded();
    const headingRect = (await heading.boundingBox())!;
    const headingPoint = { x: headingRect.x + headingRect.width - 30, y: headingRect.y + headingRect.height / 2 };
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [headingPoint] });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove", touchPoints: [{ x: headingPoint.x - 150, y: headingPoint.y }],
    });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(page).toHaveURL(/month=2028-01/);
    await cdp.detach();
  });
});

for (const mobile of [false, true]) {
  test.describe(mobile ? "mobile manual blocks" : "desktop manual blocks", () => {
    test.use({ hasTouch: mobile, viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 } });
    test("owner creates, opens and deletes a multiweek manual block", async ({ page, stay }) => {
      await openCalendar(page, stay.unitId, "2027-12");
      const start = page.locator('[data-date="2027-12-08"]');
      const end = page.locator('[data-date="2027-12-27"]');
      const activate = async (target: typeof start) => mobile ? target.tap() : target.click();
      await activate(start);
      await activate(end);
      await page.getByRole("region", { name: "Fechas seleccionadas" })
        .getByRole("button", { name: "Bloquear fechas", exact: true }).click();
      await page.getByRole("dialog").getByLabel("Nota (opcional)").fill("Mantenimiento E2E");
      await page.getByRole("dialog").getByRole("button", { name: "Bloquear fechas", exact: true }).click();
      await expect(page.locator("p[role=status]").filter({ hasText: "Bloqueo creado." })).toBeVisible();
      await expect(start).toHaveAttribute("aria-label", `2027-12-08: ${stay.unitName} · Bloqueado · 2027-12-08 → 2027-12-27 (salida libre). Ver detalle`);
      if (mobile) {
        // Occupied days never enter drag mode, even when held longer than the activation threshold.
        await start.scrollIntoViewIfNeeded();
        const rect = (await start.boundingBox())!;
        const point = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
        await page.waitForTimeout(450);
        await expect(start).toHaveAttribute("aria-pressed", "false");
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await cdp.detach();
      } else await activate(start);
      const detail = page.getByRole("dialog");
      await expect(detail.getByText("Mantenimiento E2E", { exact: true })).toBeVisible();
      await expect(detail.getByText("19", { exact: true })).toBeVisible();
      await expect(detail.getByText(/Se libera sola/)).toHaveCount(0);
      await detail.getByRole("button", { name: "Eliminar bloqueo", exact: true }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Eliminar bloqueo", exact: true }).click();
      await expect(page.locator("p[role=status]").filter({ hasText: "Bloqueo eliminado." })).toBeVisible();
      await expect(start).toHaveAttribute("aria-label", /Libre/);
      await expect(page.locator('[data-date="2027-12-20"]')).toHaveAttribute("aria-label", /Libre/);
      await expect(end).toHaveAttribute("aria-label", /Libre/);
    });
  });
}

test("iCal stay shows the channel title, code, partial phone and explanation", async ({ page, stay }) => {
  const stack = localBookingStack();
  // The same isolated local fixture credentials as booking.fixture; never hosted credentials.
  const admin = createClient<Database>(stack.API_URL, stack.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const orgId = "bf88f504-051f-4fdc-ab73-4fa12d715817";
  const feed = await admin.from("ical_feeds").insert({ org_id: orgId, unit_id: stay.unitId, channel: "airbnb" })
    .select("id").single();
  expect(feed.error).toBeNull();
  const feedId = feed.data!.id;
  const externalUid = "a".repeat(64);
  const start = new Date(Date.parse(`${stay.checkIn}T12:00:00Z`) - 61 * 86_400_000).toISOString().slice(0, 10);
  const end = new Date(Date.parse(`${stay.checkOut}T12:00:00Z`) - 61 * 86_400_000).toISOString().slice(0, 10);
  try {
    const block = await admin.from("calendar_blocks").insert({
      org_id: orgId, property_id: "131583b5-785e-4127-81f0-e097163c5654", unit_id: stay.unitId,
      source: "ical", period: `[${start},${end})`, feed_id: feedId, external_uid: externalUid,
    });
    expect(block.error).toBeNull();
    const details = await admin.from("stay_details").insert({
      org_id: orgId, feed_id: feedId, external_uid: externalUid, ref_code: "HMABC12345", phone_last4: "0123",
    });
    expect(details.error).toBeNull();
    // The helper probes hydration on a free cell; the next click opens the occupied imported arrival.
    await openCalendar(page, stay.unitId, start.slice(0, 7));
    await page.locator(`[data-date="${start}"]`).click();
    const panel = page.getByRole("dialog");
    await expect(panel.getByRole("heading", { name: "Reserva de Airbnb", exact: true })).toBeVisible();
    await expect(panel.getByText("Código de reserva: HMABC12345", { exact: true })).toBeVisible();
    await expect(panel.getByText("Teléfono: …0123", { exact: true })).toBeVisible();
    await expect(panel.getByText(/^Airbnb solo comparte fechas/)).toBeVisible();
    await expect(panel.getByText("Se actualiza sola desde Airbnb. Para cambiarla, hazlo allí.")).toBeVisible();
    await expect(panel.getByRole("link", { name: "Abrir en Airbnb", exact: true })).toHaveAttribute("href", /HMABC12345$/);
    await panel.getByRole("link", { name: "Registrar el ingreso en Finanzas", exact: true }).click();
    await expect(page).toHaveURL(/\/app\/finance#ical-rentals$/);
    await expect(page.getByRole("heading", { name: "Alquileres por completar" })).toBeVisible();
  } finally {
    await admin.from("calendar_blocks").delete().eq("feed_id", feedId);
    await admin.from("stay_details").delete().eq("feed_id", feedId);
    await admin.from("ical_feeds").delete().eq("id", feedId);
  }
});

test("a refreshed calendar closes the detail when another action removes its block", async ({ page, stay }) => {
  await openCalendar(page, stay.unitId, "2027-12");
  const start = page.locator('[data-date="2027-12-08"]');
  await start.click();
  await page.locator('[data-date="2027-12-10"]').click();
  await page.getByRole("region", { name: "Fechas seleccionadas" })
    .getByRole("button", { name: "Bloquear fechas", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Bloquear fechas", exact: true }).click();
  await expect(start).toHaveAttribute("aria-label", `2027-12-08: ${stay.unitName} · Bloqueado · 2027-12-08 → 2027-12-10 (salida libre). Ver detalle`);
  await start.click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Detalle de la estadía" })).toBeVisible();
  // Invoke a separate page action to simulate removal from another flow while the detail stays open.
  // Its server revalidation replaces blocks without calling BlockDetail.onDeleted.
  await page.getByRole("button", { name: "Eliminar bloqueo del 2027-12-08 al 2027-12-10", exact: true, includeHidden: true })
    .evaluate((button) => {
      if (!(button instanceof HTMLButtonElement)) throw new Error("Expected the block removal button");
      button.click();
    });
  await page.getByRole("alertdialog").getByRole("button", { name: "Eliminar", exact: true }).click();
  await expect(start).toHaveAttribute("aria-label", /Libre/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("combined-unit shadow deletes its origin and frees both units", async ({ page, stay }) => {
  const stack = localBookingStack();
  const admin = createClient<Database>(stack.API_URL, stack.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const orgId = "bf88f504-051f-4fdc-ab73-4fa12d715817";
  const propertyId = "131583b5-785e-4127-81f0-e097163c5654";
  const childId = randomUUID();
  const child = await admin.from("units").insert({
    id: childId, org_id: orgId, property_id: propertyId, name: `E2E child ${childId}`,
    kind: "entire_place", max_guests: 2, included_guests: 2, active: true,
  });
  expect(child.error).toBeNull();
  try {
    const relation = await admin.from("unit_components").insert({
      org_id: orgId, property_id: propertyId, parent_unit_id: stay.unitId, child_unit_id: childId,
    });
    expect(relation.error).toBeNull();
    await openCalendar(page, stay.unitId, "2027-12");
    await page.locator('[data-date="2027-12-08"]').click();
    await page.locator('[data-date="2027-12-10"]').click();
    await page.getByRole("region", { name: "Fechas seleccionadas" })
      .getByRole("button", { name: "Bloquear fechas", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Bloquear fechas", exact: true }).click();
    await expect(page.locator('[data-date="2027-12-08"]')).toHaveAttribute("aria-label",
      `2027-12-08: ${stay.unitName} · Bloqueado · 2027-12-08 → 2027-12-10 (salida libre). Ver detalle`);
    await page.goto(`http://app.localhost:3410/app/calendar?month=2027-12&unit=${childId}`);
    await expect(async () => {
      await page.locator('[data-date="2027-12-08"]').click();
      await expect(page.getByRole("dialog")).toBeVisible({ timeout: 1_000 });
    }).toPass();
    await expect(page.locator('[data-date="2027-12-08"]')).toHaveAttribute("aria-label",
      `2027-12-08: E2E child ${childId} · Ocupada por ${stay.unitName} · 2027-12-08 → 2027-12-10 (salida libre). Ver detalle`);
    const shadow = page.getByRole("dialog");
    await expect(shadow.getByRole("heading", { name: `Ocupada por ${stay.unitName}`, exact: true })).toBeVisible();
    await expect(shadow.getByText("Sin nota.", { exact: true })).toBeVisible();
    await expect(shadow.getByRole("link", { name: `Ir al calendario de ${stay.unitName}` })).toBeVisible();
    await expect(shadow.getByRole("button", { name: "Eliminar bloqueo", exact: true })).toHaveCount(0);
    await shadow.getByRole("button", { name: `Eliminar el bloqueo en ${stay.unitName}`, exact: true }).click();
    await expect(page.getByRole("alertdialog").getByText(/Se liberarán las fechas en ambas unidades/)).toBeVisible();
    await page.getByRole("alertdialog").getByRole("button", { name: "Eliminar bloqueo", exact: true }).click();
    await expect(page.locator('[data-date="2027-12-08"]')).toHaveAttribute("aria-label", /Libre/);
    const shadows = await admin.from("calendar_blocks").select("id").eq("unit_id", childId);
    expect(shadows.error).toBeNull();
    expect(shadows.data).toEqual([]);
    const original = await admin.from("calendar_blocks").select("id").eq("unit_id", stay.unitId);
    expect(original.error).toBeNull();
    expect(original.data).toEqual([]);
  } finally {
    await admin.from("calendar_blocks").delete().eq("unit_id", stay.unitId);
    await admin.from("unit_components").delete().eq("parent_unit_id", stay.unitId);
    await admin.from("units").delete().eq("id", childId);
  }
});

for (const fromShadow of [false, true]) {
  test(`owner edits, converts and cancels from the ${fromShadow ? "shadow" : "original"} panel`, async ({ page, stay }) => {
    const stack = localBookingStack();
    const admin = createClient<Database>(stack.API_URL, stack.SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const orgId = "bf88f504-051f-4fdc-ab73-4fa12d715817";
    const propertyId = "131583b5-785e-4127-81f0-e097163c5654";
    const childId = randomUUID();
    if (fromShadow) {
      const child = await admin.from("units").insert({ id: childId, org_id: orgId, property_id: propertyId,
        name: `E2E child ${childId}`, kind: "entire_place", max_guests: 2, included_guests: 2, active: true });
      expect(child.error).toBeNull();
      const relation = await admin.from("unit_components").insert({ org_id: orgId, property_id: propertyId,
        parent_unit_id: stay.unitId, child_unit_id: childId });
      expect(relation.error).toBeNull();
    }
    try {
      await openCalendar(page, stay.unitId, stay.checkIn.slice(0, 7));
      await page.locator(`[data-date="${stay.checkIn}"]`).click();
      await page.locator(`[data-date="${stay.checkOut}"]`).click();
      await page.getByRole("region", { name: "Fechas seleccionadas" })
        .getByRole("button", { name: "Bloquear fechas", exact: true }).click();
      await page.getByRole("dialog").getByLabel("Nota (opcional)", { exact: true }).fill("Nota de origen");
      await page.getByRole("dialog").getByRole("button", { name: "Bloquear fechas", exact: true }).click();
      await expect(page.locator(`[data-date="${stay.checkIn}"]`)).toHaveAttribute("aria-label",
        `${stay.checkIn}: ${stay.unitName} · Bloqueado · ${stay.checkIn} → ${stay.checkOut} (salida libre). Ver detalle`);
      if (fromShadow) await page.goto(`http://app.localhost:3410/app/calendar?month=${stay.checkIn.slice(0, 7)}&unit=${childId}`);
      const unitName = fromShadow ? `E2E child ${childId}` : stay.unitName;
      const manualLabel = fromShadow ? `Ocupada por ${stay.unitName}` : "Bloqueado";
      const oldTitle = `${unitName} · ${manualLabel} · ${stay.checkIn} → ${stay.checkOut} (salida libre)`;
      await expect(page.getByTitle(oldTitle, { exact: true }).and(page.locator('span[aria-hidden="true"]')).first()).toHaveText(fromShadow ? `↳ ${stay.unitName}` : manualLabel);
      await expect(async () => {
        await page.locator(`[data-date="${stay.checkIn}"]`).click();
        await expect(page.getByRole("dialog")).toBeVisible({ timeout: 1_000 });
      }).toPass();
      const panel = page.getByRole("dialog");
      if (fromShadow) {
        await expect(panel.getByText("Nota de origen", { exact: true })).toBeVisible();
        await expect(panel.getByLabel("Nota del bloqueo", { exact: true })).toHaveCount(0);
        await panel.getByRole("button", { name: `Editar nota del bloqueo en ${stay.unitName}` }).click();
      }
      await panel.getByLabel("Nota del bloqueo", { exact: true }).fill("Llegan por la tarde");
      await panel.getByRole("button", { name: "Guardar nota", exact: true }).click();
      await expect(panel.getByText("Nota guardada.", { exact: true })).toBeVisible();
      const original = await admin.from("calendar_blocks").select("id, note").eq("unit_id", stay.unitId)
        .is("derived_from", null).single();
      expect(original.error).toBeNull();
      expect(original.data?.note).toBe("Llegan por la tarde");
      await panel.getByRole("button", { name: "Convertir en reserva", exact: true }).click();
      if (fromShadow) await expect(panel.getByText(`La reserva se creará en ${stay.unitName}.`, { exact: true })).toBeVisible();
      await expect(panel.getByText("Las noches que no uses quedarán libres.")).toBeVisible();
      const shortenedEnd = new Date(Date.parse(`${stay.checkOut}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);
      await panel.getByLabel("Salida", { exact: true }).fill(shortenedEnd);
      await panel.getByLabel("Nombre (opcional)").fill("Conversión E2E");
      await panel.getByLabel(/^Precio total acordado/).fill("200");
      await panel.getByLabel(/^Monto/).fill("100");
      await panel.getByLabel("Cómo pagó").selectOption("cash");
      const fx = panel.getByLabel(/^Tipo de cambio/);
      if (await fx.count()) await fx.fill("3.75");
      await panel.getByRole("button", { name: "Registrar reserva", exact: true }).click();
      await expect(page.locator("p[role=status]").filter({ hasText: "Reserva registrada con su pago." })).toBeVisible();
      await expect(page.locator("[data-sonner-toast]").getByText("Reserva registrada con su pago.", { exact: true })).toBeVisible();
      await expect(panel).not.toBeVisible();
      const guestLabel = fromShadow ? `Ocupada por ${stay.unitName} · Conversión E2E` : "Conversión E2E";
      const reservationTitle = `${unitName} · ${guestLabel} · ${stay.checkIn} → ${shortenedEnd} (salida libre)`;
      const reservationBars = page.getByTitle(reservationTitle, { exact: true }).and(page.locator('span[aria-hidden="true"]'));
      await expect(page.getByTitle(oldTitle, { exact: true })).toHaveCount(0);
      await expect(reservationBars.first()).toBeVisible();
      await expect(reservationBars.first()).toHaveText(fromShadow ? `↳ ${stay.unitName} · Conversión` : (Date.parse(shortenedEnd) - Date.parse(stay.checkIn) === 86400000 ? "Conversión" : guestLabel));
      await expect(page.locator(`[data-date="${stay.checkIn}"]`)).toHaveAttribute("aria-label",
        `${stay.checkIn}: ${unitName} · ${guestLabel} · ${stay.checkIn} → ${shortenedEnd} (salida libre). Ver detalle`);
      const removed = await admin.from("calendar_blocks").select("id").eq("id", original.data!.id);
      expect(removed.error).toBeNull();
      expect(removed.data).toEqual([]);
      const booking = await admin.from("bookings").select("id, unit_id, check_out").eq("unit_id", stay.unitId).single();
      expect(booking.error).toBeNull();
      expect(booking.data).toMatchObject({ unit_id: stay.unitId, check_out: shortenedEnd });
      if (fromShadow) await page.reload();
      await expect(reservationBars.first()).toHaveAttribute("data-shadow", String(fromShadow));
      await expect(reservationBars.first()).toHaveClass(fromShadow ? /calendar-shadow/ : /border-solid/);
      await expect(reservationBars.first()).toHaveClass(fromShadow ? /bg-emerald-100/ : /bg-emerald-700/);
      if (fromShadow) {
        await expect(reservationBars.first()).toHaveCSS("background-image", /repeating-linear-gradient/);
        await expect(page.locator(`[data-date="${stay.checkIn}"]`)).toHaveAttribute("data-shadow", "true");
        await page.goto(`http://app.localhost:3410/app/calendar?month=${stay.checkIn.slice(0, 7)}&unit=${stay.unitId}`);
        const ownTitle = `${stay.unitName} · Conversión E2E · ${stay.checkIn} → ${shortenedEnd} (salida libre)`;
        // A stay can have multiple bar fragments when it crosses a week boundary.
        const ownBar = page.getByTitle(ownTitle, { exact: true }).and(page.locator("span[data-shadow=false]")).first();
        await expect(ownBar).toHaveClass(/bg-emerald-700/);
        await expect(ownBar).not.toHaveClass(/calendar-shadow/);
        await expect(ownBar).toHaveCSS("background-image", "none");
        await expect(page.getByRole("heading", { name: stay.unitName, exact: true })).toBeVisible();
        await page.goto(`http://app.localhost:3410/app/calendar?month=${stay.checkIn.slice(0, 7)}&unit=${childId}`);
      }
      await expect(page.locator(`[data-date="${shortenedEnd}"]`)).toHaveAttribute("aria-label", /Libre/);
      await page.locator(`[data-date="${stay.checkIn}"]`).click();
      await expect(panel.getByText(/Esta reserva tiene pagos registrados/)).toBeVisible();
      await panel.getByLabel("Motivo de cancelación (opcional)").fill("Cambio de planes");
      await panel.getByRole("button", {
        name: fromShadow ? `Cancelar reserva en ${stay.unitName}` : "Cancelar reserva", exact: true,
      }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Cancelar reserva", exact: true }).click();
      await expect(page.locator(`[data-date="${stay.checkIn}"]`)).toHaveAttribute("aria-label", /Libre/);
      const blocks = await admin.from("calendar_blocks").select("id").in("unit_id", [stay.unitId, childId]);
      expect(blocks.error).toBeNull();
      expect(blocks.data).toEqual([]);
      const payments = await admin.from("payments").select("status").eq("booking_id", booking.data!.id);
      expect(payments.error).toBeNull();
      expect(payments.data).toEqual([{ status: "approved" }]);
    } finally {
      if (fromShadow) {
        await admin.from("calendar_blocks").delete().eq("unit_id", stay.unitId);
        await admin.from("unit_components").delete().eq("parent_unit_id", stay.unitId);
        await admin.from("units").delete().eq("id", childId);
      }
    }
  });
}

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
  await expect(page.locator("p[role=status]").filter({ hasText: "Bloqueo creado." })).toBeVisible();

  const stack = localBookingStack();
  const admin = createClient<Database>(stack.API_URL, stack.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await admin.from("calendar_blocks").select("period, source").eq("unit_id", stay.unitId).single();
  expect(error).toBeNull();
  expect(data).toEqual({ period: `[${start},${end})`, source: "manual" });
});

// SD-1146: reuse the owner registration journey for one night without rates (no extra E2E case).
test("owner registers a one-night booking without rates with an agreed price and a payment", async ({ page, stay }) => {
  const stack = localBookingStack();
  const admin = createClient<Database>(stack.API_URL, stack.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const removedRates = await admin.from("unit_rates").delete().eq("unit_id", stay.unitId);
  expect(removedRates.error).toBeNull();
  const checkOut = new Date(Date.parse(`${stay.checkIn}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);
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
  await page.locator(`[data-date="${checkOut}"]`).click();
  await expect(bar.getByText("1 noche")).toBeVisible();
  await bar.getByRole("button", { name: "Registrar reserva", exact: true }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Correo (opcional)")).toHaveValue("");
  await expect(dialog.getByLabel("Correo (opcional)")).not.toHaveAttribute("required");
  await expect(dialog.getByText("Sin correo no se envían avisos al huésped.")).toBeVisible();
  await dialog.getByText("Airbnb", { exact: true }).click();
  await expect(dialog.getByRole("radio", { name: "Airbnb", exact: true })).toBeChecked();
  await dialog.getByLabel("Código de reserva (opcional)").fill("hmabc12345");
  await dialog.getByLabel("Nombre (opcional)").fill("Ana E2E");
  await dialog.getByRole("button", { name: "Registrar reserva", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Esa noche no tiene tarifa. Escribe el precio acordado o configúralo en Tarifas.");
  await dialog.getByLabel(/^Precio total acordado/).fill("300");
  await dialog.getByLabel(/^Monto/).fill("100");
  await dialog.getByLabel("Cómo pagó").selectOption("cash");
  const fx = dialog.getByLabel(/^Tipo de cambio/);
  if (await fx.count()) await fx.fill("3.75");
  await dialog.getByRole("button", { name: "Registrar reserva", exact: true }).click();
  await expect(page.locator("p[role=status]").filter({ hasText: "Reserva registrada con su pago." })).toBeVisible();

  const booking = await admin.from("bookings").select("id, status, total_cents, quoted_total_cents, guest_id, guest_name, expires_at").eq("unit_id", stay.unitId).single();
  expect(booking.error).toBeNull();
  // No list price exists; the agreed total is sufficient. The booking is confirmed and never expires.
  expect(booking.data).toMatchObject({ status: "confirmed", total_cents: 30000, quoted_total_cents: null, guest_id: null, guest_name: "Ana E2E", expires_at: null });
  const payment = await admin.from("payments").select("status, amount_cents").eq("booking_id", booking.data!.id).single();
  expect(payment.data).toEqual({ status: "approved", amount_cents: 10000 });

  // SD-1136: the stay shows as one bar with the guest's name, and opening it shows who, when and how much (like Airbnb).
  const reservationTitle = `${stay.unitName} · Ana E2E · ${stay.checkIn} → ${checkOut} (salida libre)`;
  const reservationBar = page.getByTitle(reservationTitle, { exact: true }).and(page.locator('span[aria-hidden="true"]')).first();
  await expect(reservationBar).toBeVisible();
  await expect(reservationBar).toHaveText("Ana");
  await expect(reservationBar).toHaveClass(/bg-rose-700/);
  await expect(page.locator(`[data-date="${stay.checkIn}"]`)).toHaveAttribute("aria-label",
    `${stay.checkIn}: ${stay.unitName} · Ana E2E · ${stay.checkIn} → ${checkOut} (salida libre). Ver detalle`);
  await page.locator(`[data-date="${stay.checkIn}"]`).click();
  const panel = page.getByRole("dialog");
  await expect(panel.getByRole("heading", { name: "Ana E2E" })).toBeVisible();
  await expect(panel.getByText("Canal: Airbnb · HMABC12345", { exact: true })).toBeVisible();
  await expect(panel.getByRole("link", { name: "Abrir en Airbnb" })).toBeVisible();
  await expect(panel.getByText("Confirmada", { exact: true })).toBeVisible();
  await expect(panel.getByText("Saldo", { exact: true })).toBeVisible();
  await expect(panel.getByText(/Tarifa del sistema:/)).toHaveCount(0);
  await panel.getByRole("link", { name: "Ver reserva completa y pagos" }).click();
  await expect(page.getByText("Canal: Airbnb · HMABC12345", { exact: true })).toBeVisible();
});
