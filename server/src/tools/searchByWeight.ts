import { z } from "zod";
import { gramsForBudget } from "../domain/budget";
import { D } from "../domain/decimal";
import { parsePurity } from "../domain/purity";
import { at, type CardTemplate } from "./card";
import { catalogKarat, findPieces, JEWELLERY_TYPES, lightestPiece, milligrams, pieceLines, PRICE_NOTE, productSchema } from "./catalog";
import { done, failed, placeFields, priceIn, ratesSchema, warningSchema, type ToolDeps, type ToolResult, type Warning } from "./rates";

export const RATE_ONLY_NOTE =
  "The range uses the gold rate alone. A shop adds making charges and tax, so a piece near the top of the range costs more than the budget there.";

export const searchByWeightInput = z.object({
  karat: z.string().max(16).describe("Gold karat: 9K, 14K, 18K, 22K, or 24K."),
  type: z.enum(JEWELLERY_TYPES).optional().describe("The kind of piece. Leave it out to search every kind."),
  budget: z.number().optional().describe("The most the person wants to spend, in the given currency. Give this or a gram range, not both."),
  min_grams: z.number().min(0).optional().describe("The least gold weight in grams."),
  max_grams: z.number().positive().optional().describe("The most gold weight in grams."),
  style: z.string().max(200).optional().describe('Style words from the person, such as "rope" or "temple".'),
  limit: z.number().int().min(1).max(10).optional().describe("Pieces to return, 1 to 10. 6 when left out."),
  ...placeFields,
});

export const searchByWeightOutput = z.object({
  karat: z.string(),
  grams: z.object({ min: z.string(), max: z.string() }).describe("The gold weight range searched, in grams."),
  basis: z
    .object({
      budget: z.string(),
      currency: z.string(),
      rate_per_gram: z.string().describe("Today's gold rate for this karat per gram. The most weight is budget ÷ this rate."),
      source: z.string(),
      as_of_text: z.string(),
      note: z.string(),
    })
    .optional()
    .describe("How a budget became grams. Absent when the person gave grams."),
  products: z.array(productSchema),
  note: z.string(),
  rates: ratesSchema.optional(),
  warnings: z.array(warningSchema),
  inputs: searchByWeightInput,
});

export type SearchByWeightInput = z.infer<typeof searchByWeightInput>;
export type SearchByWeightOutput = z.infer<typeof searchByWeightOutput>;

type Range = { min: string; max: string };

function gramsGiven(input: SearchByWeightInput): ToolResult<Range> {
  const min = new D(input.min_grams ?? 0);
  if (input.max_grams === undefined) {
    return failed({
      code: "missing_range",
      message: "A gram search needs the most weight, max_grams.",
      fix: "Ask the person for the most weight in grams, or for a budget and pass budget instead.",
    });
  }
  const max = new D(input.max_grams);
  if (min.gt(max)) {
    return failed({
      code: "invalid_range",
      message: `min_grams ${input.min_grams} is above max_grams ${input.max_grams}.`,
      fix: "Pass the smaller weight as min_grams.",
    });
  }
  return done({ min: min.toFixed(2, D.ROUND_UP), max: max.toFixed(2, D.ROUND_DOWN) });
}

export async function searchByWeight(input: SearchByWeightInput, deps: ToolDeps): Promise<ToolResult<SearchByWeightOutput>> {
  const karat = catalogKarat(input.karat);
  if (karat === undefined) {
    return failed({
      code: "unknown_karat",
      message: `"${input.karat}" is not a gold karat in the catalog.`,
      fix: "Pass one of 9K, 14K, 18K, 22K, or 24K. The catalog searches gold only.",
    });
  }
  const hasGrams = input.min_grams !== undefined || input.max_grams !== undefined;
  if (input.budget !== undefined && hasGrams) {
    return failed({
      code: "range_and_budget",
      message: "Both a budget and a gram range were given.",
      fix: "Pass either budget or min_grams and max_grams. Ask the person which one they mean.",
    });
  }
  if (input.budget === undefined && !hasGrams) {
    return failed({
      code: "missing_range",
      message: "No budget and no gram range were given.",
      fix: "Ask the person for a budget or for a gold weight in grams, then call again.",
    });
  }

  let range: Range;
  let basis: SearchByWeightOutput["basis"];
  let rates: SearchByWeightOutput["rates"];
  const warnings: Warning[] = [];
  if (input.budget === undefined) {
    const given = gramsGiven(input);
    if (!given.ok) return given;
    range = given.value;
  } else {
    const purity = parsePurity(karat, "gold");
    if (!purity.ok) return failed(purity.error);
    const priced = await priceIn("gold", input.currency, deps);
    if (!priced.ok) return priced;
    const grams = gramsForBudget(input.budget, priced.value.perTroyOz, purity.value.fraction, priced.value.currency);
    if (!grams.ok) return failed(grams.error);
    range = { min: grams.value.minGrams, max: grams.value.maxGrams };
    rates = priced.value.rates;
    warnings.push(...priced.value.warnings);
    basis = {
      budget: new D(input.budget).toFixed(),
      currency: priced.value.currency,
      rate_per_gram: grams.value.ratePerGram,
      source: priced.value.source,
      as_of_text: priced.value.rates.spot.as_of_text,
      note: RATE_ONLY_NOTE,
    };
  }

  // Style words alone rank best: the filter already holds the karat and type, and repeating them in the text drowns
  // the style out ("rope 22K gold chain" ranked no rope chain first; "rope" did).
  const style = input.style?.trim();
  const words = style ? style : `${karat} gold ${input.type ?? "jewellery"}`;
  const found = await findPieces(deps.catalog, {
    text: words,
    karat,
    ...(input.type === undefined ? {} : { type: input.type }),
    plain: true,
    minMg: milligrams(range.min),
    maxMg: milligrams(range.max),
    limit: input.limit ?? 6,
  });
  if (!found.ok) return failed(found.error);

  if (found.value.length === 0) {
    const lightest = await lightestPiece(deps.catalog, karat, input.type);
    const kind = input.type ?? "piece";
    warnings.push({
      code: "no_pieces_in_range",
      message:
        lightest === undefined
          ? `The catalog has no plain ${karat} gold ${kind} from ${range.min} to ${range.max} g.`
          : `The catalog has no plain ${karat} gold ${kind} from ${range.min} to ${range.max} g. The lightest one it has is ${lightest} g.`,
    });
  }

  const output: SearchByWeightOutput = { karat, grams: range, products: found.value, note: PRICE_NOTE, warnings, inputs: input };
  if (basis !== undefined) output.basis = basis;
  if (rates !== undefined) output.rates = rates;
  return done(output);
}

export function summarizeSearchByWeight(output: SearchByWeightOutput): string {
  const { karat, grams, basis, products, note, warnings } = output;
  const lines = [
    basis === undefined
      ? `Plain ${karat} gold pieces from ${grams.min} to ${grams.max} g.`
      : `A budget of ${basis.budget} ${basis.currency} buys ${grams.min} to ${grams.max} g of ${karat} gold at ${basis.rate_per_gram} ${basis.currency} per gram, from ${basis.source}, ${basis.as_of_text}. ${basis.note}`,
    ...pieceLines(products),
    note,
    ...warnings.map((warning) => `Warning: ${warning.message}`),
  ];
  return lines.join("\n");
}

export const searchByWeightCard: CardTemplate<SearchByWeightOutput> = {
  title: "Gold jewellery by weight",
  blocks: [
    { kind: "headline", label: "Gold weight searched", text: [at("grams.min"), " to ", at("grams.max"), " g of ", at("karat"), " gold"] },
    { kind: "row_if_present", label: "Budget", text: [at("basis.budget"), " ", at("basis.currency")] },
    {
      kind: "row_if_present",
      label: "Gold rate",
      text: [at("basis.rate_per_gram"), " ", at("basis.currency"), " per gram of ", at("karat")],
    },
    {
      kind: "table",
      each: "products",
      columns: [
        { label: "Piece", at: "title" },
        { label: "Store", at: "store" },
        { label: "Gold (g)", at: "weight_g" },
        { label: "Buy at", at: "url" },
      ],
    },
    { kind: "note", text: [at("basis.note")] },
    { kind: "note", text: ["Gold rate from ", at("basis.source"), ", ", at("basis.as_of_text"), "."] },
    { kind: "note", text: [at("note")] },
  ],
};
