import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./organizations", () => ({ requireActiveOrg: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
import {
  approvePayment,
  cancelBooking,
  createCalendarBooking,
  createManualBooking,
  getBookingDetail,
  listBookings,
  rejectPayment,
} from "./bookings";
import { createCalendarBookingSchema } from "@/lib/domain/calendar-booking";
import { createManualBookingSchema } from "@/lib/domain/manual-booking";

const calendarBookingSchema = createCalendarBookingSchema({ today: () => "2026-12-16" });

const ORG = "bf88f504-051f-4fdc-ab73-4fa12d715817";
type Result = { data: unknown; error: { code?: string } | null; count?: number };

// A chainable, awaitable stand-in for a PostgREST query: every method returns the same object and awaiting it yields the result.
function query(result: Result) {
  const calls: Array<[string, unknown[]]> = [];
  const q: Record<string, unknown> = {
    then: (resolve: (r: Result) => unknown) => resolve(result),
    maybeSingle: () => Promise.resolve(result),
  };
  for (const m of ["select", "eq", "in", "gte", "lte", "order", "range", "limit", "not"]) {
    q[m] = (...args: unknown[]) => {
      calls.push([m, args]);
      return q;
    };
  }
  return { q, calls };
}
function client(tables: Record<string, Result>, rpcResult: { error: { code?: string } | null } = { error: null }) {
  const used: Record<string, ReturnType<typeof query>> = {};
  const rpc = vi.fn().mockResolvedValue(rpcResult);
  const supabase = { from: (t: string) => (used[t] = query(tables[t] ?? { data: [], error: null })).q, rpc };
  return { ctx: { supabase: supabase as never, orgId: ORG, isOwner: true }, used, rpc };
}

const booking = {
  channel: "airbnb",
  channel_ref: "HMABC12345",
  id: "b1",
  status: "pending_payment",
  check_in: "2026-12-01",
  check_out: "2026-12-03",
  guests: 2,
  currency: "USD",
  total_cents: 60000,
  deposit_cents: 30000,
  expires_at: "2026-11-05T00:00:00Z",
  created_at: "2026-11-03T00:00:00Z",
  unit_id: "u1",
  guest_id: "g1",
};

describe("listBookings", () => {
  it("scopes every read to the organization and maps names and the voucher-to-review flag", async () => {
    const c = client({
      bookings: { data: [booking], error: null, count: 1 },
      guests: { data: [{ id: "g1", name: "Ana" }], error: null },
      units: { data: [{ id: "u1", name: "Suite" }], error: null },
      payments: { data: [{ booking_id: "b1" }], error: null },
    });
    const { rows, total } = await listBookings(c.ctx, { filter: "all", from: null, to: null, page: 1 });
    expect(total).toBe(1);
    expect(rows[0]).toMatchObject({
      id: "b1",
      guestName: "Ana",
      unitName: "Suite",
      hasVoucherToReview: true,
      depositCents: 30000,
    });
    for (const t of ["bookings", "guests", "units", "payments"])
      expect(c.used[t].calls).toContainEqual(["eq", ["org_id", ORG]]);
  });
  it("applies the status and arrival-date filters and the page window", async () => {
    const c = client({ bookings: { data: [], error: null, count: 0 } });
    await listBookings(c.ctx, { filter: "confirmed", from: "2026-12-01", to: "2026-12-31", page: 3 });
    const calls = c.used.bookings.calls;
    expect(calls).toContainEqual(["eq", ["status", "confirmed"]]);
    expect(calls).toContainEqual(["gte", ["check_in", "2026-12-01"]]);
    expect(calls).toContainEqual(["lte", ["check_in", "2026-12-31"]]);
    expect(calls).toContainEqual(["range", [40, 59]]);
  });
  it("'needs_review' is ONE query: pending bookings joined to a payment under review (no id list in the URL, no cap)", async () => {
    const c = client({ bookings: { data: [], error: null, count: 0 } });
    await listBookings(c.ctx, { filter: "needs_review", from: null, to: null, page: 1 });
    expect(c.used.payments).toBeUndefined();
    expect(c.used.bookings.calls).toContainEqual([
      "select",
      [expect.stringContaining("payments!inner(id)"), { count: "exact" }],
    ]);
    expect(c.used.bookings.calls).toContainEqual(["eq", ["payments.status", "pending_review"]]);
    expect(c.used.bookings.calls).toContainEqual(["eq", ["status", "pending_payment"]]);
  });
  it("a page past the end reports the real total instead of failing, so the screen can go to the last page", async () => {
    let call = 0;
    const out = { data: null, error: { code: "PGRST103" } as { code?: string }, count: undefined };
    const head = { data: null, error: null, count: 45 };
    const used: ReturnType<typeof query>[] = [];
    const supabase = {
      from: () => {
        const r = query(call++ === 0 ? out : head);
        used.push(r);
        return r.q;
      },
      rpc: vi.fn(),
    };
    const res = await listBookings(
      { supabase: supabase as never, orgId: ORG, isOwner: true },
      { filter: "all", from: null, to: null, page: 99 },
    );
    expect(res).toEqual({ rows: [], total: 45 });
    expect(used[1].calls).toContainEqual(["select", ["id", { count: "exact", head: true }]]);
  });
  it("fails with a generic message and no database text", async () => {
    const c = client({ bookings: { data: null, error: { code: "XX000" } } });
    await expect(listBookings(c.ctx, { filter: "all", from: null, to: null, page: 1 })).rejects.toThrow(
      "No se pudieron cargar las reservas. Intenta de nuevo.",
    );
  });
});

describe("getBookingDetail", () => {
  it("returns null when the booking is not visible to the organization", async () => {
    const c = client({ bookings: { data: null, error: null } });
    expect(await getBookingDetail(c.ctx, "b1")).toBeNull();
    expect(c.used.bookings.calls).toContainEqual(["eq", ["org_id", ORG]]);
  });
  it("never exposes the voucher path, only whether there is one", async () => {
    const c = client({
      bookings: { data: { ...booking, confirmed_at: null, cancelled_at: null, cancel_reason: null }, error: null },
      guests: { data: { name: "Ana", email: "a@x.pe", phone: null }, error: null },
      units: { data: { name: "Suite" }, error: null },
      payments: {
        data: [
          {
            id: "p1",
            status: "pending_review",
            method: "yape",
            amount_cents: 30000,
            currency: "USD",
            reference: "Op 1",
            voucher_path: "org/token/file.png",
            reject_reason: null,
            created_at: "2026-11-03T01:00:00Z",
            reviewed_at: null,
          },
        ],
        error: null,
      },
    });
    const d = await getBookingDetail(c.ctx, "b1");
    expect(d?.payments[0]).toMatchObject({ id: "p1", hasVoucher: true, status: "pending_review" });
    expect(JSON.stringify(d)).not.toContain("org/token/file.png");
    expect(d?.hasVoucherToReview).toBe(true);
    expect(d).toMatchObject({ channel: "airbnb", channelRef: "HMABC12345" });
  });
});

describe("actions", () => {
  it("call the membership-checked RPCs with the verified organization, never one from the caller", async () => {
    const c = client({});
    await approvePayment(c.ctx, "p1", 3.75);
    await rejectPayment(c.ctx, "p1", "borroso");
    await cancelBooking(c.ctx, "b1", "");
    expect(c.rpc).toHaveBeenNthCalledWith(1, "confirm_payment", {
      p_org_id: ORG,
      p_payment_id: "p1",
      p_fx_rate_pen: 3.75,
    });
    expect(c.rpc).toHaveBeenNthCalledWith(2, "reject_payment", {
      p_org_id: ORG,
      p_payment_id: "p1",
      p_reason: "borroso",
    });
    expect(c.rpc).toHaveBeenNthCalledWith(3, "cancel_booking", {
      p_org_id: ORG,
      p_booking_id: "b1",
      p_reason: undefined,
    });
  });
  it("omits the exchange rate when none was typed", async () => {
    const c = client({});
    await approvePayment(c.ctx, "p1", null);
    expect(c.rpc).toHaveBeenCalledWith("confirm_payment", {
      p_org_id: ORG,
      p_payment_id: "p1",
      p_fx_rate_pen: undefined,
    });
  });
  it("turn database errors into a Spanish message without leaking the database text", async () => {
    const c = client(
      {},
      { error: { code: "55000", message: "cannot confirm payment approved of booking cancelled" } as never },
    );
    const r = await approvePayment(c.ctx, "p1", null);
    expect(r).toEqual({ ok: false, error: expect.stringContaining("cambió de estado") });
    expect(JSON.stringify(r)).not.toContain("cannot confirm");
    const missingFx = client({}, { error: { code: "22023" } });
    expect(await approvePayment(missingFx.ctx, "p1", null)).toEqual({
      ok: false,
      error: expect.stringContaining("tipo de cambio"),
    });
  });
});

describe("createCalendarBooking (SD-1137)", () => {
  const input = calendarBookingSchema.parse({
    unitId: "2c19ef14-e784-4a6b-aafd-82af02488d42",
    checkIn: "2026-12-31",
    checkOut: "2027-01-02",
    guests: "2",
    lang: "es",
    bookingId: "9b2f7c3e-0c1d-4a55-9a42-6b1d3c4e5f60",
    paymentId: "5d1c3a52-5d57-4f7b-8f46-0d6a5a3b6c11",
    name: "Ana",
    email: "",
    phone: "",
    agreedTotal: "250",
    paid: "100",
    method: "yape",
    reference: "",
    fxRate: "",
    note: "",
    remindOn: "",
  });
  const answer = {
    ok: true,
    booking_id: "5d1c3a52-5d57-4f7b-8f46-0d6a5a3b6c12",
    total_cents: 25000,
    quoted_total_cents: 30000,
    paid_cents: 10000,
    currency: "PEN",
  };
  it("accepts an absent list price and maps missing rates from the old RPC during deployment", async () => {
    const f = client({}, { data: { ...answer, quoted_total_cents: null }, error: null } as never);
    expect(await createCalendarBooking(f.ctx, input)).toMatchObject({ ok: true, totalCents: 25000 });
    const old = client({}, { data: { ok: false, error: "MISSING_RATE", message: "private database text" }, error: null } as never);
    expect(await createCalendarBooking(old.ctx, input)).toEqual({
      ok: false, error: "Esa noche no tiene tarifa. Escribe el precio acordado o configúralo en Tarifas.",
    });
  });
  it("sends the organization from the session and only the agreed total as an amount", async () => {
    const f = client({}, { data: answer, error: null } as never);
    const result = await createCalendarBooking(f.ctx, input);
    expect(result).toEqual({
      ok: true,
      bookingId: answer.booking_id,
      totalCents: 25000,
      paidCents: 10000,
      currency: "PEN",
    });
    expect(f.rpc).toHaveBeenCalledWith(
      "create_calendar_booking",
      expect.objectContaining({
        p_org_id: ORG,
        p_unit_id: input.unitId,
        p_guest_name: "Ana",
        p_guest_email: undefined,
        p_agreed_total_cents: 25000,
        p_paid_cents: 10000,
        p_payment_method: "yape",
        p_payment_id: input.paymentId,
        p_booking_id: input.bookingId,
      }),
    );
  });
  it("omits new RPC arguments for a plain direct booking during rollout", async () => {
    const f = client({}, { data: answer, error: null } as never);
    await createCalendarBooking(f.ctx, input);
    expect(f.rpc.mock.calls[0][1]).not.toHaveProperty("p_channel");
    expect(f.rpc.mock.calls[0][1]).not.toHaveProperty("p_channel_ref");
    expect(f.rpc.mock.calls[0][1]).not.toHaveProperty("p_replace_block_id");
  });
  it("sends replacement only for conversions and maps a deployment lag to a safe message", async () => {
    for (const code of ["PGRST202", "42883"]) {
      const f = client({}, { error: { code } });
      const result = await createCalendarBooking(f.ctx, { ...input, replaceBlockId: input.unitId });
      expect(f.rpc.mock.calls[0][1]).toHaveProperty("p_replace_block_id", input.unitId);
      expect(result).toMatchObject({ ok: false, error: expect.stringContaining("disponible") });
      expect(JSON.stringify(result)).not.toContain("private details");
    }
  });
  it("sends channel arguments only when needed and maps missing functions safely", async () => {
    for (const extra of [
      { channel: "airbnb", channelRef: "HMABC12345", code: "PGRST202" },
      { channel: "direct", channelRef: "ABC123", code: "42883" },
    ]) {
      const parsed = calendarBookingSchema.parse({ ...input, ...extra, agreedTotal: "250", paid: "100" });
      const f = client({}, { error: { code: extra.code } });
      expect(await createCalendarBooking(f.ctx, parsed)).toEqual({
        ok: false,
        error: "Esta opción estará disponible en unos minutos; registra la reserva como Directo o inténtalo luego.",
      });
      expect(f.rpc.mock.calls[0][1]).toMatchObject({ p_channel: extra.channel, p_channel_ref: extra.channelRef });
    }
  });
  it("validates first USD payment against the property's currency and latest organization FX", async () => {
    for (const currency of ["PEN", "USD"]) {
      for (const rate of [null, 3.75]) {
        const f = client({
          units: { data: { property_id: "property-1" }, error: null },
          properties: { data: { currency }, error: null },
          finance_entries: { data: rate === null ? [] : [{ fx_rate_pen: rate }], error: null },
        }, { data: answer, error: null } as never);
        const result = await createCalendarBooking(f.ctx, input);
        if (currency === "USD" && rate === null) {
          expect(result).toMatchObject({ ok: false, fieldErrors: { fxRate: "Indica el tipo de cambio para tu primer cobro en dólares" } });
          expect(f.rpc).not.toHaveBeenCalled();
        } else expect(result.ok).toBe(true);
        if (currency === "USD") {
          expect(f.used.finance_entries.calls).toContainEqual(["eq", ["org_id", ORG]]);
          expect(f.used.finance_entries.calls).toContainEqual(["order", ["id", { ascending: false }]]);
        } else expect(f.used.finance_entries).toBeUndefined();
      }
    }
  });
  it("does not look up FX without a payment or with an explicit rate", async () => {
    for (const extra of [{ paid: null }, { fxRate: 3.75 }]) {
      const f = client({}, { data: answer, error: null } as never);
      expect((await createCalendarBooking(f.ctx, { ...input, ...extra })).ok).toBe(true);
      expect(f.used.units).toBeUndefined();
    }
  });
  it("logs only the code and nonempty field names for an unexpected 22023", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const f = client({}, { error: { code: "22023", message: "private guest data" } } as never);
    expect(await createCalendarBooking(f.ctx, { ...input, email: "private@example.com" })).toMatchObject({ ok: false, error: expect.stringContaining("algún dato no es válido") });
    expect(warn).toHaveBeenCalledOnce();
    const entry = JSON.parse(warn.mock.calls[0][0]);
    expect(Object.keys(entry).sort()).toEqual(["code", "event", "level", "nonEmptyFields"]);
    expect(entry.nonEmptyFields.split(",")).toContain("email");
    expect(JSON.stringify(entry)).not.toMatch(/private|Ana/);
    warn.mockRestore();
  });
  it("does not call the database for staff", async () => {
    const f = client({});
    const result = await createCalendarBooking({ ...f.ctx, isOwner: false }, input);
    expect(result.ok).toBe(false);
    expect(f.rpc).not.toHaveBeenCalled();
  });
  it("maps database errors and pricing refusals to screen messages, never database text", async () => {
    const taken = await createCalendarBooking(
      client({}, {
        data: null,
        error: { code: "23P01", message: "conflicting key value violates exclusion constraint" },
      } as never).ctx,
      input,
    );
    expect(taken).toEqual({ ok: false, error: expect.stringContaining("ocupadas") });
    const pricing = await createCalendarBooking(
      client({}, { data: { ok: false, error: "MIN_NIGHTS" }, error: null } as never).ctx,
      input,
    );
    expect(pricing).toEqual({ ok: false, error: expect.stringContaining("mínimo de noches") });
    const garbage = await createCalendarBooking(client({}, { data: { ok: "yes" }, error: null } as never).ctx, input);
    expect(garbage.ok).toBe(false);
    expect(JSON.stringify([taken, pricing, garbage])).not.toContain("exclusion");
  });
});

describe("bookings without a guest row (SD-1137)", () => {
  it("loads the detail without querying a null guest id", async () => {
    const f = client({ bookings: { data: { ...booking, guest_id: null, guest_name: "Ana sin correo" }, error: null } });
    expect(await getBookingDetail(f.ctx, "b1")).toMatchObject({ guest: { name: "Ana sin correo", email: "" } });
    expect(f.used.guests).toBeUndefined();
  });
  it("shows the name typed on the booking when there is no guest", async () => {
    const f = client({
      bookings: { data: [{ ...booking, guest_id: null, guest_name: "Ana sin correo" }], error: null, count: 1 },
    });
    const page = await listBookings(f.ctx, {} as never);
    expect(page.rows[0].guestName).toBe("Ana sin correo");
    expect(f.used.guests).toBeUndefined();
  });
});

describe("manual booking optional e-mail", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-10T17:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());
  const input = createManualBookingSchema(() => "2027-01-10").parse({
    unitId: "2c19ef14-e784-4a6b-aafd-82af02488d42", checkIn: "2027-01-10", checkOut: "2027-01-12",
    guests: 2, name: "Ana", email: "", phone: "", lang: "es",
  });
  it("keeps the generic date error for null e-mail with invalid data even if the DAL is called directly", async () => {
    const f = client({}, { error: { code: "22023" } });
    for (const dates of [
      { checkIn: "2027-01-08" }, { checkOut: "2027-04-11" },
      { checkIn: "2029-01-10", checkOut: "2029-01-12" }, { phone: "1234" },
    ]) {
      expect(await createManualBooking(f.ctx, { ...input, ...dates })).toEqual({
        ok: false, error: expect.stringContaining("algún dato no es válido"),
      });
    }
  });
  it("sends an explicit null to the unchanged RPC signature and accepts the new database", async () => {
    const bookingId = "5d1c3a52-5d57-4f7b-8f46-0d6a5a3b6c12";
    const f = client({}, { data: { ok: true, booking_id: bookingId }, error: null } as never);
    expect(await createManualBooking(f.ctx, input)).toEqual({ ok: true, bookingId });
    expect(f.rpc).toHaveBeenCalledWith("create_manual_booking", expect.objectContaining({ p_guest_email: null }));
  });
  it("reports an honest fallback regardless of whether e-mail is present", async () => {
    const f = client({}, { error: { code: "22023", message: "invalid input secret" } } as never);
    expect(await createManualBooking(f.ctx, input)).toEqual({
      ok: false, error: expect.stringContaining("algún dato no es válido"),
    });
    expect(await createManualBooking(f.ctx, { ...input, email: "ana@example.com" }))
      .toEqual({ ok: false, error: expect.stringContaining("algún dato no es válido") });
  });
});
