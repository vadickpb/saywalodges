import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
const { rpc, send, log } = vi.hoisted(() => ({ rpc: vi.fn(), send: vi.fn(), log: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => ({ rpc }) }));
vi.mock("@/lib/email/send", () => ({ sendEmail: send }));
vi.mock("@/lib/log", () => ({ log }));
import { deliverOwnerDigests } from "./owner-digest";

const source = { EMAIL_MODE: "simulate", NODE_ENV: "test" };
const ORG = "11111111-1111-4111-8111-111111111111";
const claim = {
  orgId: ORG, date: "2026-12-14", attempt: 1, lang: "es", recipients: ["owner@example.com"],
  arrivals: [{ date: "2026-12-14", unit: "Casa", name: "Ana", phone: null, guests: 2, channel: "direct" }],
  departures: [], reminders: [], balances: [],
};
beforeEach(() => {
  vi.clearAllMocks();
  rpc.mockResolvedValue({ data: null, error: null });
  send.mockResolvedValue({ ok: true, id: "sim", simulated: true });
});

describe("owner digest delivery", () => {
  it("claims, sends with a key per organization, day and recipient (not its position), settles, and stops on an empty claim", async () => {
    rpc.mockResolvedValueOnce({ data: claim, error: null }).mockResolvedValueOnce({ data: null, error: null }).mockResolvedValueOnce({ data: null, error: null });
    expect(await deliverOwnerDigests(undefined, undefined, source)).toEqual({ sent: 1, failed: 0, skipped: 0 });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({ template: "ownerDigest", lang: "es", to: "owner@example.com", idempotencyKey: `owner-digest:${ORG}:2026-12-14:${createHash("sha256").update("owner@example.com").digest("hex").slice(0, 16)}` });
    expect(rpc).toHaveBeenCalledWith("cron_settle_owner_digest", { p_org_id: ORG, p_date: "2026-12-14", p_attempt: 1, p_outcome: "simulated" });
    await deliverOwnerDigests(undefined, undefined, source);
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("counts a run the database skipped (nothing to report) without sending", async () => {
    rpc.mockResolvedValueOnce({ data: { skip: true }, error: null }).mockResolvedValueOnce({ data: null, error: null });
    expect(await deliverOwnerDigests(undefined, undefined, source)).toEqual({ sent: 0, failed: 0, skipped: 1 });
    expect(send).not.toHaveBeenCalled();
  });
  it.each(["result", "throw"])("asks for a retry on a transient %s failure without leaking recipients", async (mode) => {
    rpc.mockResolvedValueOnce({ data: claim, error: null });
    if (mode === "throw") send.mockRejectedValue(new Error("secret owner@example.com"));
    else send.mockResolvedValue({ ok: false, reason: "unavailable" });
    expect(await deliverOwnerDigests(undefined, undefined, source)).toMatchObject({ failed: 1 });
    expect(rpc).toHaveBeenCalledWith("cron_settle_owner_digest", { p_org_id: ORG, p_date: "2026-12-14", p_attempt: 1, p_outcome: "retry" });
    expect(JSON.stringify(log.mock.calls)).not.toContain("example.com");
  });
  it("marks a permanent failure as failed, not retry", async () => {
    rpc.mockResolvedValueOnce({ data: claim, error: null });
    send.mockResolvedValue({ ok: false, reason: "rejected" });
    await deliverOwnerDigests(undefined, undefined, source);
    expect(rpc).toHaveBeenCalledWith("cron_settle_owner_digest", expect.objectContaining({ p_outcome: "failed" }));
  });
  it("settles an invalid claim as failed instead of sending it", async () => {
    rpc.mockResolvedValueOnce({ data: { ...claim, recipients: ["not-an-email"] }, error: null });
    expect(await deliverOwnerDigests(undefined, undefined, source)).toMatchObject({ failed: 1 });
    expect(send).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith("cron_settle_owner_digest", { p_org_id: ORG, p_date: "2026-12-14", p_attempt: 1, p_outcome: "failed" });
  });
  it("refuses to run when e-mail is not configured, and throws when the claim fails", async () => {
    await expect(deliverOwnerDigests(undefined, undefined, { NODE_ENV: "production" })).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValueOnce({ data: null, error: { code: "XX000" } });
    await expect(deliverOwnerDigests(undefined, undefined, source)).rejects.toThrow("Digest claim failed");
  });
});
