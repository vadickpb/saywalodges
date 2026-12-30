import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ save: vi.fn(), toggle: vi.fn(), remove: vi.fn(), revalidate: vi.fn(), exclusive: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("next/navigation", () => ({ unstable_rethrow: vi.fn() }));
vi.mock("@/lib/dal/payment-accounts", () => {
  class NotOwnerError extends Error {}
  return { savePaymentAccount: mocks.save, setPaymentAccountActive: mocks.toggle, deletePaymentAccount: mocks.remove, NotOwnerError, NOT_OWNER_MESSAGE: "Solo el dueño puede gestionar las cuentas de cobro." };
});
vi.mock("@/lib/dal/exclusive-occupancy", () => ({ setExclusiveOccupancy: mocks.exclusive }));
import { exclusiveOccupancyAction, paymentAccountAction } from "./actions";
import { NotOwnerError } from "@/lib/dal/payment-accounts";
const id = "11111111-1111-4111-8111-111111111111";
function form(over: Record<string, string> = {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries({ operation: "save", id: "", kind: "yape", holder_name: " Ana ", phone: "999888777", currency: "PEN", instructions: "", sort_order: "0", active: "true", ...over })) data.set(key, value);
  return data;
}
beforeEach(() => { vi.resetAllMocks(); });
describe("payment account actions", () => {
  it("tells a staff member that only the owner can do this, for every operation", async () => {
    for (const operation of ["save", "toggle", "delete"]) {
      mocks.save.mockRejectedValue(new NotOwnerError());
      mocks.toggle.mockRejectedValue(new NotOwnerError());
      mocks.remove.mockRejectedValue(new NotOwnerError());
      const result = await paymentAccountAction({ ok: false }, form({ operation, id }));
      expect(result).toEqual({ ok: false, formError: "Solo el dueño puede gestionar las cuentas de cobro." });
    }
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
  it("ignores forged scope and passes normalized fields", async () => {
    expect((await paymentAccountAction({ ok: false }, form({ org_id: "other", property_id: "other" }))).ok).toBe(true);
    expect(mocks.save).toHaveBeenCalledWith(null, expect.objectContaining({ holder_name: "Ana", bank_name: null, phone: "999888777" }));
    expect(mocks.save.mock.calls[0][1]).not.toHaveProperty("org_id");
    expect(mocks.revalidate).toHaveBeenCalledWith("/app/settings");
  });
  it("rejects invalid fields, identifiers and operations before writes", async () => {
    const invalid: Record<string, string>[] = [{ phone: "bad" }, { id: "bad" }, { operation: "other" }, { active: "yes" }, { bank_name: "BCP" }];
    for (const over of invalid) {
      expect((await paymentAccountAction({ ok: false }, form(over))).ok).toBe(false);
    }
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("edits, toggles and deletes validated ids", async () => {
    await paymentAccountAction({ ok: false }, form({ id }));
    expect(mocks.save).toHaveBeenCalledWith(id, expect.any(Object));
    await paymentAccountAction({ ok: false }, form({ id, operation: "toggle", active: "false" }));
    expect(mocks.toggle).toHaveBeenCalledWith(id, false);
    await paymentAccountAction({ ok: false }, form({ id, operation: "delete" }));
    expect(mocks.remove).toHaveBeenCalledWith(id);
    expect((await paymentAccountAction({ ok: false }, form({ operation: "delete" }))).ok).toBe(false);
  });
  it("does not expose backend errors or revalidate failed mutations", async () => {
    mocks.save.mockRejectedValue(new Error("secret db details"));
    const state = await paymentAccountAction({ ok: false }, form());
    expect(state.ok).toBe(false);
    expect(JSON.stringify(state)).not.toContain("secret");
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
});

describe("exclusive occupancy action", () => {
  const toggle = (enabled?: string) => { const data = new FormData(); if (enabled !== undefined) data.set("enabled", enabled); return exclusiveOccupancyAction(null, data); };
  it("rejects anything that is not true or false before writing", async () => {
    for (const value of [undefined, "", "on", "1"]) expect(await toggle(value)).toEqual({ ok: false, reason: "error" });
    expect(mocks.exclusive).not.toHaveBeenCalled();
  });
  it("refreshes settings and calendar only when the mode changed", async () => {
    const refused = { ok: false, reason: "conflicts", total: 1, conflicts: [{ starts: "2027-03-12", ends: "2027-03-14", units: ["A", "B"] }] };
    mocks.exclusive.mockResolvedValueOnce(refused);
    expect(await toggle("true")).toEqual(refused);
    expect(mocks.revalidate).not.toHaveBeenCalled();
    mocks.exclusive.mockResolvedValueOnce({ ok: true, enabled: false });
    expect(await toggle("false")).toEqual({ ok: true, enabled: false });
    expect(mocks.exclusive).toHaveBeenLastCalledWith(false);
    expect(mocks.revalidate.mock.calls).toEqual([["/app/settings"], ["/app/calendar"]]);
  });
});
