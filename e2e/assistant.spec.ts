import { test, expect } from "@playwright/test";

test("owner gets today's free answer without an Anthropic key", async ({ page }) => {
  await page.goto("http://app.localhost:3410/login");
  await page.getByLabel("Email", { exact: true }).fill("owner@saywalodges.com");
  await page.getByLabel("Password", { exact: true }).fill("devpassword123");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/app(?:\/.*)?$/);
  await page.getByRole("button", { name: "Abrir Killa, tu asistente" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Killa · tu asistente" })).toBeVisible();
  await expect(dialog.getByLabel("Mensaje para el asistente")).toBeDisabled();
  await dialog.getByRole("button", { name: "¿Qué hay hoy?", exact: true }).click();
  await expect(dialog.getByRole("log")).toContainText(/No hay llegadas|estadía\(s\).*hoy/);
  await expect(dialog).toContainText("Mensajes con IA este mes: 0 de 300");
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole("button", { name: "Abrir Killa, tu asistente" })).toBeFocused();
});
