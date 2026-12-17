import { test, expect } from "./booking.fixture";

test("owner registers a manual booking without e-mail and sees its name in detail and list", async ({ page, stay }) => {
  await page.goto("http://app.localhost:3410/login");
  await page.getByLabel("Email", { exact: true }).fill("owner@saywalodges.com");
  await page.getByLabel("Password", { exact: true }).fill("devpassword123");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/app(?:\/.*)?$/);
  await page.goto("http://app.localhost:3410/app/bookings/nueva");
  await page.getByLabel("Unidad", { exact: true }).selectOption(stay.unitId);
  await page.getByLabel("Entrada", { exact: true }).fill(stay.checkIn);
  await page.getByLabel("Salida", { exact: true }).fill(stay.checkOut);
  await page.getByLabel("Nombre del huésped", { exact: true }).fill(stay.guestName);
  const email = page.getByLabel("Correo (opcional)", { exact: true });
  await expect(email).toHaveValue("");
  await expect(email).not.toHaveAttribute("required");
  await expect(page.getByText("Sin correo no se envían avisos al huésped.")).toBeVisible();
  // Browser validation accepts a blank optional e-mail; malformed nonempty values remain invalid.
  expect(await email.evaluate((el: HTMLInputElement) => el.checkValidity())).toBe(true);
  await email.fill("malformed");
  expect(await email.evaluate((el: HTMLInputElement) => el.checkValidity())).toBe(false);
  await email.fill("");
  const phone = page.getByLabel("Teléfono (opcional)", { exact: true });
  await phone.fill("abc");
  await page.getByRole("button", { name: "Crear reserva manual", exact: true }).click();
  await expect(phone).toHaveAttribute("aria-invalid", "true");
  await expect(phone).toHaveAttribute("aria-describedby", "manual-phone-error");
  await expect(phone.locator("..").getByRole("alert")).toContainText("El teléfono debe tener entre 5 y 30 caracteres");
  await expect(page.getByRole("alert").filter({ hasText: "Revisa los datos marcados:" })
    .getByRole("button", { name: /^Teléfono: El teléfono/ })).toBeVisible();
  await expect(phone).toBeFocused();
  await phone.fill("");
  await page.getByRole("button", { name: "Crear reserva manual", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/bookings\/[0-9a-f-]{36}$/);
  await expect(page.getByText(stay.guestName, { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Esperando pago", { exact: true }).first()).toBeVisible();
  await page.goto("http://app.localhost:3410/app/bookings");
  const row = page.getByRole("listitem").filter({ hasText: stay.unitName });
  await expect(row).toContainText(stay.guestName);
  await row.getByRole("link").first().click();
  await expect(page).toHaveURL(/\/app\/bookings\/[0-9a-f-]{36}$/);
  await expect(page.getByText(stay.guestName, { exact: true }).first()).toBeVisible();
  const bookingUrl = page.url();
  const total = page.locator("dt").filter({ hasText: /^Total$/ }).locator("+ dd");
  const originalTotal = await total.innerText();
  await page.goto("http://app.localhost:3410/app/rates");
  const currency = page.getByLabel("Moneda de la propiedad", { exact: true });
  const original = await currency.inputValue();
  const next = original === "PEN" ? "USD" : "PEN";
  try {
    await currency.selectOption(next);
    await page.getByRole("button", { name: "Guardar moneda", exact: true }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Cambiar la moneda no convierte los precios");
    await expect(dialog).toContainText("Las reservas y cotizaciones ya creadas conservan su moneda.");
    await dialog.getByRole("button", { name: "Cancelar", exact: true }).click();
    await expect(page.getByText(`Moneda actual: ${original}.`, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Guardar moneda", exact: true }).click();
    await dialog.getByRole("button", { name: "Guardar moneda", exact: true }).click();
    await expect(page.getByText(`Moneda actual: ${next}.`, { exact: true })).toBeVisible();
    // Every section shares the setting; the existing booking keeps its snapshot.
    await page.goto("http://app.localhost:3410/app/rates/fees");
    await expect(page.getByText(`Moneda actual: ${next}.`, { exact: true })).toBeVisible();
    await page.goto(bookingUrl);
    await expect(total).toHaveText(originalTotal);
  } finally {
    // Restore through the owner UI even on failure: other journeys share this local property.
    await page.goto("http://app.localhost:3410/app/rates");
    if (await currency.inputValue() !== original) {
      await currency.selectOption(original);
      await page.getByRole("button", { name: "Guardar moneda", exact: true }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Guardar moneda", exact: true }).click();
      await expect(page.getByText(`Moneda actual: ${original}.`, { exact: true })).toBeVisible();
    }
  }
});
