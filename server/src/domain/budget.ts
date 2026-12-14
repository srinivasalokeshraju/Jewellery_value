import { D, parseDecimal } from "./decimal";
import { minorUnits, type Currency } from "./money";
import { err, ok, type Result } from "./result";
import { UNITS } from "./units";

/** The least weight is this share of the most, so a budget finds pieces near it rather than the lightest in the catalog. */
const LEAST_SHARE = "0.75";

export interface BudgetGrams {
  /** The gold rate for this purity, per gram, rounded up to the currency's minor unit. */
  ratePerGram: string;
  /** budget ÷ ratePerGram, rounded down to 0.01 g, so the gold in it never costs more than the budget. */
  maxGrams: string;
  /** 75 percent of maxGrams, rounded up to 0.01 g. */
  minGrams: string;
}

/**
 * The gram range a budget buys in gold of one purity, at the gold rate alone. A shop's price also holds making
 * charges and tax, so a piece at `maxGrams` costs more than the budget in a shop.
 */
export function gramsForBudget(budget: string | number, perTroyOz: D, fraction: D, currency: Currency): Result<BudgetGrams> {
  const amount = parseDecimal(budget);
  if (!amount || amount.lte(0)) {
    return err(
      "invalid_budget",
      `Budget "${budget}" must be a number above zero.`,
      "Ask the person for their budget as a number, such as 50000.",
    );
  }
  const perGram = perTroyOz.div(UNITS.ozt.gramsPerUnit).times(fraction).toDecimalPlaces(minorUnits(currency), D.ROUND_UP);
  const max = amount.div(perGram).toDecimalPlaces(2, D.ROUND_DOWN);
  const min = max.times(LEAST_SHARE).toDecimalPlaces(2, D.ROUND_UP);
  return ok({ ratePerGram: perGram.toFixed(minorUnits(currency)), maxGrams: max.toFixed(2), minGrams: min.toFixed(2) });
}
