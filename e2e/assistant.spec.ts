import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { bookingAppEnv } from "../scripts/booking-e2e-env.mjs";

test("owner types free queries, noise and greetings without an Anthropic key or quota use", async ({ page }) => {
  const local = bookingAppEnv();
  const supabase = createClient(local.NEXT_PUBLIC_SUPABASE_URL, local.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  const login = await supabase.auth.signInWithPassword({ email: "owner@saywalodges.com", password: "devpassword123" });
  expect(login.error).toBeNull();
  const membership = await supabase.from("memberships").select("org_id")
    .eq("user_id", login.data.user!.id).eq("role", "owner").order("created_at").limit(1).single();
  expect(membership.error).toBeNull();
  async function usage() {
    const result = await supabase.rpc("assistant_usage_summary", { p_org_id: membership.data!.org_id });
    expect(result.error).toBeNull();
    return z.object({ messages: z.number().int().nonnegative() }).parse(result.data).messages;
  }
  const usageBefore = await usage();
  await page.goto("http://app.localhost:3410/login");
  await page.getByLabel("Email", { exact: true }).fill("owner@saywalodges.com");
  await page.getByLabel("Password", { exact: true }).fill("devpassword123");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/app(?:\/.*)?$/);
  const trigger = page.getByRole("button", { name: "Abrir Luma, tu asistente" });
  await trigger.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Luma · tu asistente" })).toBeVisible();
  const input = dialog.getByLabel("Mensaje para Luma");
  await expect(input).toBeEnabled();
  await expect(input).toHaveAttribute("placeholder", "Escribe o toca una opción…");
  const log = dialog.getByRole("log");
  async function send(text: string) {
    await input.fill(text);
    await dialog.getByRole("button", { name: "Enviar", exact: true }).click();
    await expect(dialog.getByRole("status")).toHaveCount(0);
    await expect(input).toBeFocused();
  }
  await send("que hay hoy");
  await expect(log).toContainText(/No hay llegadas|estadía\(s\).*hoy/);
  await send("asdfgh");
  await expect(log).toContainText("No te entendí");
  const suggestions = log.getByRole("group", { name: "Opciones sugeridas" }).last();
  await expect(suggestions.getByRole("button")).toHaveCount(4);
  await suggestions.getByRole("button", { name: "¿Qué hay hoy?", exact: true }).click();
  await expect(log.getByText(/No hay llegadas|estadía\(s\).*hoy/)).toHaveCount(2);
  await send("hola");
  await expect(log).toContainText("¡Hola! Soy Luma");
  await expect(dialog).not.toContainText("Mensajes con IA este mes");
  expect(await usage()).toBe(usageBefore);
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  await supabase.auth.signOut();
});
