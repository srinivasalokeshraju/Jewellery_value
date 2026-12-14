// The jewellery catalog, reached through the CATALOG service binding to the private catalog Worker's Shop entry point.
// Its answers are checked here, at the boundary, so the tools trust their shape. The catalog holds no price, and the
// shopping tools return none.
import { z } from "zod";
import { D, parseDecimal } from "../domain/decimal";
import type { ToolDeps, ToolError } from "./rates";

export const JEWELLERY_TYPES = ["ring", "chain", "bangle", "bracelet", "earring", "pendant", "necklace"] as const;

/** What the Shop entry point accepts. Weights are whole milligrams. */
export interface ShopQuery {
  text?: string;
  imageUrl?: string;
  karat?: string;
  type?: string;
  minMg?: number;
  maxMg?: number;
  plain?: boolean;
  limit?: number;
}

/** The two methods the tools call on the binding. Their answers are unknown until checked. */
export interface Catalog {
  find(query: ShopQuery): Promise<unknown>;
  lightest(query: { karat: string; type?: string }): Promise<unknown>;
}

const shopProduct = z.object({
  store: z.string(),
  title: z.string(),
  type: z.string(),
  karat: z.string(),
  colour: z.string(),
  weightG: z.string(),
  url: z.string(),
  imageUrl: z.string(),
});

const findAnswer = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), value: z.array(shopProduct) }),
  z.object({ ok: z.literal(false), code: z.enum(["bad_query", "not_an_image"]), message: z.string() }),
]);

export const productSchema = z.object({
  title: z.string(),
  store: z.string(),
  type: z.string(),
  karat: z.string(),
  colour: z.string(),
  weight_g: z.string().describe("The store's own gold weight for this karat, rounded to 0.01 g."),
  image_url: z.string(),
  url: z.string().describe("The store's product page. The person buys there."),
});

export type Product = z.infer<typeof productSchema>;

/**
 * The hosts that serve the catalog's photos, one per store. A shopping card may load images from these and from nothing else.
 * A store whose photos move to a new host shows an empty frame until its host is added here.
 */
export const PHOTO_HOSTS = [
  "https://*.bluestone.com",
  "https://www.candere.com",
  "https://cdn.shopify.com",
  "https://pcj-assets.blr1.cdn.digitaloceanspaces.com",
  "https://sencowebfiles.s3.ap-south-1.amazonaws.com",
] as const;

const UNAVAILABLE: ToolError = {
  code: "catalog_unavailable",
  message: "The jewellery catalog did not answer.",
  fix: "Do not suggest pieces from memory. Tell the person the catalog is unavailable and try again in a few minutes.",
};

/** Karat marks the catalog holds. Anything else is not in it. */
export function catalogKarat(text: string): string | undefined {
  const match = /^\s*(9|14|18|22|24)\s*(k|kt|karat)\s*$/i.exec(text);
  return match ? `${match[1]}K` : undefined;
}

/** Grams as the person or the budget gave them, to whole milligrams for the catalog's filter. */
export function milligrams(grams: string | number): number {
  return new D(grams).times(1000).toDecimalPlaces(0, D.ROUND_HALF_UP).toNumber();
}

const LIMITED: ToolError = {
  code: "search_limited",
  message: "Too many jewellery searches came from this connection in the last minute.",
  fix: "Do not suggest pieces from memory. Tell the person to wait a minute and search again. The rate and melt value tools still answer.",
};

/**
 * Pieces from the catalog, or the reason there are none. Each call that reaches the catalog spends one search
 * from the caller's allowance, because each one costs an embedding and a vector query.
 */
export async function findPieces(
  deps: Pick<ToolDeps, "catalog" | "admitSearch">,
  query: ShopQuery,
): Promise<{ ok: true; value: Product[] } | { ok: false; error: ToolError }> {
  const { catalog } = deps;
  if (catalog === undefined) return { ok: false, error: UNAVAILABLE };
  if (deps.admitSearch !== undefined && !(await deps.admitSearch())) return { ok: false, error: LIMITED };
  let answer: unknown;
  try {
    answer = await catalog.find(query);
  } catch {
    return { ok: false, error: UNAVAILABLE };
  }
  const parsed = findAnswer.safeParse(answer);
  if (!parsed.success) return { ok: false, error: UNAVAILABLE };
  const result = parsed.data;
  if (!result.ok) {
    if (result.code === "not_an_image") {
      return {
        ok: false,
        error: {
          code: "not_an_image",
          message:
            "The link did not give a usable image: it did not answer, or it was not a JPEG, PNG, GIF, or WebP image of at most 8 MB.",
          fix: "Ask the person for a direct https link to a JPEG, PNG, GIF, or WebP image, or describe the piece in words and pass description.",
        },
      };
    }
    return {
      ok: false,
      error: {
        code: "bad_query",
        message: `The catalog refused the search: ${result.message}`,
        fix: "Correct the input named in the message and call again.",
      },
    };
  }
  // A piece with no gold weight cannot be shown by weight, so it is left out rather than shown with a guess.
  const weighed = result.value.filter((p) => parseDecimal(p.weightG)?.gt(0) === true);
  return {
    ok: true,
    value: weighed.map((p) => ({
      title: p.title,
      store: p.store,
      type: p.type,
      karat: p.karat,
      colour: p.colour,
      weight_g: new D(p.weightG).toFixed(2, D.ROUND_HALF_UP),
      image_url: p.imageUrl,
      url: p.url,
    })),
  };
}

/** The lightest plain piece of a karat and type in the catalog, in grams, or undefined when unknown. */
export async function lightestPiece(catalog: Catalog | undefined, karat: string, type: string | undefined): Promise<string | undefined> {
  try {
    const grams = await catalog?.lightest(type === undefined ? { karat } : { karat, type });
    return typeof grams === "string" && /^\d+(\.\d+)?$/.test(grams) ? new D(grams).toFixed(2, D.ROUND_HALF_UP) : undefined;
  } catch {
    return undefined;
  }
}

/** One line per piece, for the text result. Figures and links are copied from the catalog. */
export function pieceLines(products: readonly Product[]): string[] {
  return products.map(
    (p, i) =>
      `${i + 1}. ${p.title}. ${p.store}, ${p.karat} ${p.colour.toLowerCase()} gold, ${p.weight_g} g. Buy: ${p.url} Image: ${p.image_url}`,
  );
}

export const PRICE_NOTE = "The catalog holds no prices. Each store's page has the price.";

export const priceNote = { kind: "note", text: [PRICE_NOTE] } as const;
