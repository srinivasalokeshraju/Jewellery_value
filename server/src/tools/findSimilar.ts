import { z } from "zod";
import { D } from "../domain/decimal";
import { at, type CardTemplate } from "./card";
import { catalogKarat, findPieces, JEWELLERY_TYPES, milligrams, pieceLines, PRICE_NOTE, productSchema } from "./catalog";
import { done, failed, warningSchema, type ToolDeps, type ToolResult } from "./rates";

export const findSimilarInput = z.object({
  description: z
    .string()
    .max(300)
    .optional()
    .describe('The piece in words, such as "thin rope chain" or "floral jhumka". For a photo shared in chat, describe what you see.'),
  image_url: z
    .string()
    .max(2000)
    .regex(/^https:\/\//, "The image link must start with https://")
    .optional()
    .describe("A direct https link to a photo of the piece. Used only for this search, never stored."),
  karat: z.string().max(16).optional().describe("Gold karat to keep to: 9K, 14K, 18K, 22K, or 24K."),
  type: z.enum(JEWELLERY_TYPES).optional().describe("The kind of piece to keep to."),
  min_grams: z.number().min(0).optional(),
  max_grams: z.number().positive().optional(),
  limit: z.number().int().min(1).max(10).optional().describe("Pieces to return, 1 to 10. 6 when left out."),
});

export const findSimilarOutput = z.object({
  searched_by: z.enum(["photo", "description"]),
  products: z.array(productSchema),
  note: z.string(),
  warnings: z.array(warningSchema),
  inputs: findSimilarInput,
});

export type FindSimilarInput = z.infer<typeof findSimilarInput>;
export type FindSimilarOutput = z.infer<typeof findSimilarOutput>;

/**
 * True for an https link to a named public host. Refuses a user name or password in the link, localhost, raw IP
 * addresses, single-label names, and our own Workers and domain. The catalog checks every redirect the same way.
 */
export function publicImageLink(link: string): boolean {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") return false;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".workers.dev")) return false;
  if (host === "meltvalue.dev" || host.endsWith(".meltvalue.dev")) return false;
  if (/^[\d.]+$/.test(host) || host.includes(":") || host.startsWith("[")) return false;
  return host.includes(".");
}

export async function findSimilar(input: FindSimilarInput, deps: ToolDeps): Promise<ToolResult<FindSimilarOutput>> {
  const description = input.description?.trim() ?? "";
  if (input.image_url === undefined && description === "") {
    return failed({
      code: "missing_query",
      message: "No photo link and no description were given.",
      fix: "Describe the piece in words and pass description, or pass a direct https image link as image_url.",
    });
  }
  if (input.image_url !== undefined && !publicImageLink(input.image_url)) {
    return failed({
      code: "not_an_image",
      message: "The image link must be a plain https link to a public website.",
      fix: "Ask the person for a direct https link to the image on a public website, or describe the piece in words and pass description.",
    });
  }
  let karat: string | undefined;
  if (input.karat !== undefined) {
    karat = catalogKarat(input.karat);
    if (karat === undefined) {
      return failed({
        code: "unknown_karat",
        message: `"${input.karat}" is not a gold karat in the catalog.`,
        fix: "Pass one of 9K, 14K, 18K, 22K, or 24K, or leave karat out.",
      });
    }
  }
  if (input.min_grams !== undefined && input.max_grams !== undefined && new D(input.min_grams).gt(input.max_grams)) {
    return failed({
      code: "invalid_range",
      message: `min_grams ${input.min_grams} is above max_grams ${input.max_grams}.`,
      fix: "Pass the smaller weight as min_grams.",
    });
  }
  const found = await findPieces(deps.catalog, {
    ...(input.image_url === undefined ? { text: description } : { imageUrl: input.image_url }),
    ...(karat === undefined ? {} : { karat }),
    ...(input.type === undefined ? {} : { type: input.type }),
    ...(input.min_grams === undefined ? {} : { minMg: milligrams(input.min_grams) }),
    ...(input.max_grams === undefined ? {} : { maxMg: milligrams(input.max_grams) }),
    limit: input.limit ?? 6,
  });
  if (!found.ok) return failed(found.error);
  return done({
    searched_by: input.image_url === undefined ? "description" : "photo",
    products: found.value,
    note: PRICE_NOTE,
    warnings: [],
    inputs: input,
  });
}

export function summarizeFindSimilar(output: FindSimilarOutput): string {
  const lead =
    output.products.length === 0
      ? "The catalog has no piece that matches."
      : `The closest pieces, most similar first, found by ${output.searched_by}:`;
  return [lead, ...pieceLines(output.products), output.note].join("\n");
}

export const findSimilarCard: CardTemplate<FindSimilarOutput> = {
  title: "Similar jewellery",
  blocks: [
    {
      kind: "table",
      each: "products",
      columns: [
        { label: "Piece", at: "title" },
        { label: "Store", at: "store" },
        { label: "Karat", at: "karat" },
        { label: "Gold (g)", at: "weight_g" },
        { label: "Buy at", at: "url" },
      ],
    },
    { kind: "note", text: [at("note")] },
  ],
};
