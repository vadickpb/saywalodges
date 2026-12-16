import { test, expect } from "@playwright/test";

test("owner gets today's free answer without an Anthropic key", async ({ page }) => {
  await page.goto("http://app.localhost:3410/login");
  await page.getByLabel("Email", { exact: true }).fill("owner@saywalodges.com");
  await page.getByLabel("Password", { exact: true }).fill("devpassword123");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/app(?:\/.*)?$/);
  const actions: string[] = [];
  let releaseUsage = () => {};
  const usageGate = new Promise<void>((resolve) => {
    releaseUsage = resolve;
  });
  let heldUsage = false;
  await page.route("http://app.localhost:3410/**", async (route) => {
    const request = route.request();
    if (request.method() === "POST" && request.headers()["next-action"]) {
      actions.push(request.headers()["next-action"]);
      if (!heldUsage) {
        heldUsage = true;
        await usageGate;
      }
    }
    await route.continue();
  });
  await page.getByRole("button", { name: "Abrir Killa, tu asistente" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Killa · tu asistente" })).toBeVisible();
  await expect(dialog.getByLabel("Mensaje para el asistente")).toBeDisabled();
  const todayChip = dialog.getByRole("button", { name: "¿Qué hay hoy?", exact: true });
  await expect.poll(() => heldUsage).toBe(true);
  await expect(todayChip).toBeEnabled();
  releaseUsage();
  await expect(dialog).toContainText("Mensajes con IA este mes: 0 de 300");
  const beforeChip = actions.length;
  await todayChip.click();
  await expect(dialog.getByRole("log")).toContainText(/No hay llegadas|estadía\(s\).*hoy/);
  await expect(todayChip).toBeEnabled();
  expect(actions).toHaveLength(beforeChip + 1);
  await expect(dialog).toContainText("Mensajes con IA este mes: 0 de 300");
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole("button", { name: "Abrir Killa, tu asistente" })).toBeFocused();
});
