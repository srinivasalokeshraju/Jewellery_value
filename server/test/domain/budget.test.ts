import { describe, expect, it } from "vitest";
import { gramsForBudget } from "../../src/domain/budget";
import { D } from "../../src/domain/decimal";
import { parseCurrency } from "../../src/domain/money";

const USD = parseCurrency("USD")!;
const INR = parseCurrency("INR")!;
const k22 = new D(22).div(24);

describe("gramsForBudget", () => {
  it("divides the budget by the 22K rate per gram, rounding the rate up and the grams down", () => {
    // 4000 / 31.1034768 × 22/24 = 117.886... per gram, rounded up to 117.89. 1000 / 117.89 = 8.482..., down to 8.48.
    const result = gramsForBudget(1000, new D(4000), k22, USD);
    expect(result).toEqual({ ok: true, value: { ratePerGram: "117.89", maxGrams: "8.48", minGrams: "6.36" } });
  });

  it("never lets the gold in the most weight cost more than the budget", () => {
    const perTroyOz = new D("350123.45");
    const result = gramsForBudget(50000, perTroyOz, k22, INR);
    if (!result.ok) throw new Error(result.error.message);
    const exactPerGram = perTroyOz.div("31.1034768").times(k22);
    expect(new D(result.value.maxGrams).times(exactPerGram).lte(50000)).toBe(true);
    expect(new D(result.value.maxGrams).plus("0.01").times(exactPerGram).gt(50000)).toBe(true);
  });

  it("refuses a budget of zero, below zero, or not a number", () => {
    for (const budget of [0, -5, "abc"]) {
      const result = gramsForBudget(budget, new D(4000), k22, USD);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe("invalid_budget");
    }
  });
});
