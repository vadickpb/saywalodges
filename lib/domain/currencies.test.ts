import { describe, expect, it } from "vitest";
import { CURRENCIES, currencySchema } from "./currencies";

describe("property currencies", () => {
  it("offers soles first and accepts every offered currency", () => {
    expect(CURRENCIES.map((item) => item.code)).toEqual(["PEN", "USD"]);
    for (const item of CURRENCIES) expect(currencySchema.parse(item.code)).toBe(item.code);
  });
  it.each(["EUR", "usd", "", null, undefined, 1, { currency: "PEN" }])("rejects unsupported input %j", (input) => {
    expect(currencySchema.safeParse(input).success).toBe(false);
  });
});
