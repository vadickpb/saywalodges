import { describe, expect, it, vi } from "vitest";
import { finishWithFallback } from "./ical-finish";

const plain = { uid: "a".repeat(64), start: "2030-01-01", end: "2030-01-03" };
const rich = { ...plain, code: "HMABC12345", last4: "7788" };

describe("finishWithFallback (SD-1160 expand/contract)", () => {
  it("drops only blocked on an older database rejection, preserving stay hints", async () => {
    const blocked = { ...rich, blocked: true as const };
    const finish = vi.fn()
      .mockResolvedValueOnce({ error: { code: "22023" }, data: null })
      .mockResolvedValueOnce({ error: null, data: true });
    await finishWithFallback(finish, [blocked, plain, rich]);
    expect(finish).toHaveBeenNthCalledWith(1, [blocked, plain, rich]);
    expect(finish).toHaveBeenNthCalledWith(2, [rich, plain, rich]);
    expect(finish).toHaveBeenCalledTimes(2);
    expect(blocked.blocked).toBe(true);
  });
  it("sends the hints when the database accepts them", async () => {
    const finish = vi.fn(async () => ({ error: null, data: true }));
    await finishWithFallback(finish, [rich]);
    expect(finish).toHaveBeenCalledTimes(1);
    expect(finish).toHaveBeenCalledWith([rich]);
  });
  it("does not retry again if the compatible snapshot also fails", async () => {
    const finish = vi.fn(async () => ({ error: { code: "22023" }, data: null }));
    const result = await finishWithFallback(finish, [{ ...rich, blocked: true }]);
    expect(result).toEqual({ error: { code: "22023" }, data: null });
    expect(finish).toHaveBeenCalledTimes(2);
    expect(finish).toHaveBeenNthCalledWith(2, [rich]);
  });
  it("does not retry when there was nothing extra to drop, or for other errors", async () => {
    const same = vi.fn(async () => ({ error: { code: "22023" } }));
    await finishWithFallback(same, [plain]);
    expect(same).toHaveBeenCalledTimes(1);
    same.mockClear();
    await finishWithFallback(same, [rich]);
    expect(same).toHaveBeenCalledTimes(1);
    const other = vi.fn(async () => ({ error: { code: "42501" } }));
    await finishWithFallback(other, [{ ...rich, blocked: true }]);
    expect(other).toHaveBeenCalledTimes(1);
  });
});
