import { describe, expect, it } from "vitest";
import type { Catalog } from "../../src/tools/catalog";
import { findSimilar, publicImageLink, summarizeFindSimilar } from "../../src/tools/findSimilar";
import type { ToolResult } from "../../src/tools/rates";
import { RATE_ONLY_NOTE, searchByWeight, summarizeSearchByWeight, type SearchByWeightInput } from "../../src/tools/searchByWeight";
import { fakeCatalog, fakeDeps, SHOP_PIECE } from "./fakes";

function value<T>(result: ToolResult<T>): T {
  if (!result.ok) throw new Error(`expected a result, got ${JSON.stringify(result.error)}`);
  return result.value;
}

function code<T>(result: ToolResult<T>): string {
  if (result.ok) throw new Error("expected an error");
  return result.error.code;
}

const piece = SHOP_PIECE;

const budget: SearchByWeightInput = { karat: "22K", type: "ring", budget: 1000, country: "US", currency: "USD" };

describe("searchByWeight", () => {
  it("turns a budget into grams at the gold rate alone, then searches plain gold in that range", async () => {
    const catalog = fakeCatalog();
    const out = value(await searchByWeight(budget, { ...fakeDeps(), catalog }));
    // 4000 USD per troy ounce × 22/24 ÷ 31.1034768 = 117.886..., rounded up to 117.89. 1000 ÷ 117.89 = 8.48 g; 75% is 6.36 g.
    expect(out.grams).toEqual({ min: "6.36", max: "8.48" });
    expect(out.basis).toMatchObject({ budget: "1000", currency: "USD", rate_per_gram: "117.89", note: RATE_ONLY_NOTE });
    expect(catalog.queries).toEqual([
      { text: "22K gold ring", karat: "22K", type: "ring", plain: true, minMg: 6360, maxMg: 8480, limit: 6 },
    ]);
    expect(out.products).toEqual([
      {
        title: "Rope Chain",
        store: "PC Jeweller",
        type: "chain",
        karat: "22K",
        colour: "Yellow",
        weight_g: "9.13",
        image_url: "https://img/p1.webp",
        url: "https://www.pcjeweller.com/p1",
      },
    ]);
    expect(JSON.stringify(out)).not.toContain('price"');
  });

  it("searches a gram range as given, sends style words alone, and needs no rate", async () => {
    const catalog = fakeCatalog();
    const out = value(
      await searchByWeight({ karat: "18k", min_grams: 8, max_grams: 10, style: " rope ", country: "IN" }, { ...fakeDeps(), catalog }),
    );
    expect(out.grams).toEqual({ min: "8.00", max: "10.00" });
    expect(out.basis).toBeUndefined();
    expect(out.rates).toBeUndefined();
    expect(catalog.queries[0]).toMatchObject({ text: "rope", karat: "18K", minMg: 8000, maxMg: 10000 });
  });

  it("says when the range holds nothing, naming the lightest piece the catalog has", async () => {
    const out = value(await searchByWeight({ ...budget, budget: 20 }, { ...fakeDeps(), catalog: fakeCatalog({ ok: true, value: [] }) }));
    expect(out.products).toEqual([]);
    expect(out.warnings).toContainEqual({
      code: "no_pieces_in_range",
      message: "The catalog has no plain 22K gold ring from 0.12 to 0.16 g. The lightest one it has is 0.50 g.",
    });
  });

  it("leaves out a piece with no gold weight", async () => {
    const catalog = fakeCatalog({ ok: true, value: [{ ...piece, weightG: "" }, piece] });
    const out = value(await searchByWeight(budget, { ...fakeDeps(), catalog }));
    expect(out.products).toHaveLength(1);
  });

  it.each([
    ["no range", { karat: "22K", country: "IN" }, "missing_range"],
    ["a budget and grams", { karat: "22K", budget: 5000, max_grams: 5, country: "IN" }, "range_and_budget"],
    ["a silver mark", { karat: "925", budget: 5000, country: "IN" }, "unknown_karat"],
    ["only the least weight", { karat: "22K", min_grams: 5, country: "IN" }, "missing_range"],
    ["the least above the most", { karat: "22K", min_grams: 9, max_grams: 5, country: "IN" }, "invalid_range"],
    ["a budget of zero", { karat: "22K", budget: 0, country: "IN", currency: "INR" }, "invalid_budget"],
  ])("refuses %s", async (_name, input, expected) => {
    expect(code(await searchByWeight(input as SearchByWeightInput, { ...fakeDeps(), catalog: fakeCatalog() }))).toBe(expected);
  });

  it("answers catalog_unavailable with no binding, a thrown call, or an answer of the wrong shape", async () => {
    const thrower: Catalog = { find: () => Promise.reject(new Error("down")), lightest: () => Promise.resolve(null) };
    for (const catalog of [undefined, thrower, fakeCatalog({ products: [] })]) {
      const deps = catalog === undefined ? fakeDeps() : { ...fakeDeps(), catalog };
      expect(code(await searchByWeight(budget, deps))).toBe("catalog_unavailable");
    }
  });

  it("summarizes the range, how the budget became grams, each piece, and the no-price note", async () => {
    const out = value(await searchByWeight(budget, { ...fakeDeps(), catalog: fakeCatalog() }));
    const text = summarizeSearchByWeight(out);
    expect(text).toContain("A budget of 1000 USD buys 6.36 to 8.48 g of 22K gold at 117.89 USD per gram");
    expect(text).toContain("1. Rope Chain. PC Jeweller, 22K yellow gold, 9.13 g. Buy: https://www.pcjeweller.com/p1");
    expect(text).toContain("The catalog holds no prices.");
  });
});

describe("findSimilar", () => {
  it("searches by a photo link when given, else by the description", async () => {
    const catalog = fakeCatalog();
    const photo = value(
      await findSimilar({ image_url: "https://x.example/a.jpg", description: "ignored", karat: "22 kt" }, { ...fakeDeps(), catalog }),
    );
    expect(photo.searched_by).toBe("photo");
    expect(catalog.queries[0]).toEqual({ imageUrl: "https://x.example/a.jpg", karat: "22K", limit: 6 });
    const words = value(
      await findSimilar({ description: "floral jhumka", type: "earring", min_grams: 2, max_grams: 4 }, { ...fakeDeps(), catalog }),
    );
    expect(words.searched_by).toBe("description");
    expect(catalog.queries[1]).toEqual({ text: "floral jhumka", type: "earring", minMg: 2000, maxMg: 4000, limit: 6 });
    expect(summarizeFindSimilar(words)).toContain("1. Rope Chain.");
  });

  it("passes on the catalog's refusal of an image with a fix that offers words instead", async () => {
    const catalog = fakeCatalog({ ok: false, code: "not_an_image", message: "not an image at example.com" });
    const result = await findSimilar({ image_url: "https://example.com/" }, { ...fakeDeps(), catalog });
    expect(result).toMatchObject({ ok: false, error: { code: "not_an_image" } });
    if (!result.ok) expect(result.error.fix).toContain("description");
  });

  it.each([
    ["nothing to search by", { description: "  " }, "missing_query"],
    ["a silver mark", { description: "chain", karat: "925" }, "unknown_karat"],
    ["the least above the most", { description: "chain", min_grams: 5, max_grams: 2 }, "invalid_range"],
  ])("refuses %s", async (_name, input, expected) => {
    expect(code(await findSimilar(input, { ...fakeDeps(), catalog: fakeCatalog() }))).toBe(expected);
  });

  it("refuses a search once the caller's allowance is spent, before the catalog sees it", async () => {
    const catalog = fakeCatalog();
    const spent = { ...fakeDeps(), catalog, admitSearch: async () => false };
    const error = await findSimilar({ description: "rope chain" }, spent);
    expect(error).toMatchObject({ ok: false, error: { code: "search_limited" } });
    expect(code(await searchByWeight({ karat: "22K", min_grams: 8, max_grams: 10, country: "IN" }, spent))).toBe("search_limited");
    expect(catalog.queries).toEqual([]);
  });

  it("spends one search per call that reaches the catalog, and none on a refused input", async () => {
    let spent = 0;
    const deps = { ...fakeDeps(), catalog: fakeCatalog(), admitSearch: async () => (spent += 1) <= 1 };
    expect(code(await findSimilar({}, deps))).toBe("missing_query");
    expect((await findSimilar({ description: "rope chain" }, deps)).ok).toBe(true);
    expect(code(await findSimilar({ description: "rope chain" }, deps))).toBe("search_limited");
    expect(spent).toBe(2);
  });

  it("refuses a photo link to a private or own host before the catalog sees it", async () => {
    for (const link of [
      "https://user:pass@cdn.shopify.com/a.jpg",
      "https://localhost/a.jpg",
      "https://127.0.0.1/a.jpg",
      "https://[::1]/a.jpg",
      "https://169.254.169.254/latest",
      "https://intranet/a.jpg",
      "https://jewellery-catalog.example.workers.dev/search",
      "https://mcp.meltvalue.dev/mcp",
    ]) {
      const catalog = fakeCatalog();
      expect(code(await findSimilar({ image_url: link }, { ...fakeDeps(), catalog })), link).toBe("not_an_image");
      expect(catalog.queries, link).toEqual([]);
    }
    expect(publicImageLink("https://cdn.shopify.com/s/files/a.jpg")).toBe(true);
  });
});
