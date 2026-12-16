import { beforeEach, describe, expect, it, vi } from "vitest";
import { CURRENCY_ERROR } from "@/lib/domain/currencies";

const mocks = vi.hoisted(() => ({ save: vi.fn(), revalidate: vi.fn() }));
vi.mock("@/lib/dal/rates", () => ({ savePropertyCurrency: mocks.save }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
import { savePropertyCurrencyAction } from "./actions";

function form(currency?: string) {
  const data = new FormData();
  if (currency !== undefined) data.set("currency", currency);
  data.set("orgId", "forged-org");
  data.set("propertyId", "forged-property");
  return data;
}
beforeEach(() => { vi.clearAllMocks(); mocks.save.mockResolvedValue({ ok: true }); });

describe("savePropertyCurrencyAction", () => {
  it.each(["PEN", "USD"])("passes only validated %s to the DAL and refreshes affected screens", async (currency) => {
    expect(await savePropertyCurrencyAction(form(currency))).toEqual({ ok: true });
    expect(mocks.save).toHaveBeenCalledExactlyOnceWith(currency);
    expect(mocks.revalidate.mock.calls).toEqual([
      ["/app/rates", "layout"], ["/app/calendar"], ["/app/bookings", "layout"],
      ["/app/quotes", "layout"], ["/app/finance", "layout"], ["/sites/[host]/[lang]", "layout"],
    ]);
  });
  it.each(["EUR", "usd", "", undefined])("refuses invalid input %s before the DAL", async (currency) => {
    expect(await savePropertyCurrencyAction(form(currency))).toEqual({ ok: false, error: CURRENCY_ERROR });
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
  it("handles owner refusal and never reveals DAL/database errors", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.save.mockResolvedValueOnce({ ok: false, error: "private database details" });
    expect(await savePropertyCurrencyAction(form("PEN"))).toEqual({ ok: false, error: CURRENCY_ERROR });
    mocks.save.mockRejectedValueOnce(new Error("private database details"));
    expect(await savePropertyCurrencyAction(form("USD"))).toEqual({ ok: false, error: CURRENCY_ERROR });
    expect(mocks.revalidate).not.toHaveBeenCalled();
    log.mockRestore();
  });
});
