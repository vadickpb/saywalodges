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
  await page.getByRole("button", { name: "Crear reserva manual", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/bookings\/[0-9a-f-]{36}$/);
  await expect(page.getByText(stay.guestName, { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Esperando pago", { exact: true }).first()).toBeVisible();
  await page.goto("http://app.localhost:3410/app/bookings");
  const row = page.getByRole("listitem").filter({ hasText: stay.unitName });
  await expect(row).toContainText(stay.guestName);
  await row.getByRole("link").first().click();
  await expect(page.getByText(stay.guestName, { exact: true }).first()).toBeVisible();
});
