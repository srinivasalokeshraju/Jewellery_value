// Writes .preview/index.html: every card scenario, fed by the real tools on the fake rates in test/tools/fakes.ts.
// No deploy, no host, no network. Open the printed path in a browser. Add ?theme=dark or ?width=375 to the URL.
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { getToolUiResourceUri } from "@modelcontextprotocol/ext-apps/app-bridge";
import { build } from "esbuild";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { MemoryCache } from "../src/rates/cache";
import { buildServer } from "../src/server";
import { DOWN, fakeCatalog, fakeDeps, minutesBefore, SATURDAY_NOON, SHOP_PIECE, spotProvider, WEDNESDAY_NOON } from "../test/tools/fakes";

const SERVER = fileURLToPath(new URL("..", import.meta.url));
const OUT = `${SERVER}.preview/`;

interface Scenario {
  label: string;
  tool: "get_metal_rate" | "convert_weight" | "calc_melt_value" | "list_supported" | "search_by_weight" | "find_similar";
  arguments: Record<string, unknown>;
  fakes?: Parameters<typeof fakeDeps>[0];
  /** The catalog the shopping tools read. Every scenario gets one. */
  catalog?: ReturnType<typeof fakeCatalog>;
}

const bothDown = { primary: spotProvider("gold-api.com", () => DOWN), fallback: spotProvider("xaus.com", () => DOWN) };

function oldSpot(minutes: number): MemoryCache {
  const cache = new MemoryCache();
  const asOf = minutesBefore(WEDNESDAY_NOON, minutes);
  cache.records.set("spot:gold", { quote: { metal: "gold", usdPerTroyOz: "4000", asOf, source: "gold-api.com" }, fetchedAt: asOf });
  return cache;
}

const ring = { metal: "gold", weight: 10, unit: "g", purity: "22K", country: "IN", currency: "INR", non_metal_weight: 0.5 };

// Real catalog pieces, so the preview loads each store's real photo host. The last one's photo is refused, to show the empty frame.
const pieces = {
  ok: true,
  value: [
    {
      ...SHOP_PIECE,
      store: "Senco Gold & Diamonds",
      title: "22K Yellow Gold Ring_GLR-SAD0002216",
      weightG: "3.85",
      url: "https://sencogoldanddiamonds.com/jewellery/22k-yellow-gold-ring_glr-sad0002216",
      imageUrl: "https://sencowebfiles.s3.ap-south-1.amazonaws.com/product-images/58767510-b072-4738-b7b4-f10bd60d5050.jpg",
    },
    {
      ...SHOP_PIECE,
      title: "The Lashet Gold Ring 22 KT",
      weightG: "4.36",
      url: "https://www.pcjeweller.com/products/zgr00082_the-lashet-gold-ring-22-kt",
      imageUrl: "https://pcj-assets.blr1.cdn.digitaloceanspaces.com/images/1776853692654-pcj-74.octet-stream",
    },
    {
      ...SHOP_PIECE,
      store: "BlueStone",
      title: "The Ismaily Gold Chain",
      weightG: "8.25",
      url: "https://www.bluestone.com/chains/the-ismaily-gold-chain~124934.html",
      imageUrl:
        "https://kinclimg3.bluestone.com/f_jpg,c_scale,w_828,q_80,b_rgb:f0f0f0/giproduct/BVEM0663C68_YAA18XXXXXXXXXXXX_ABCD00-PICS-00003-1024-89595.png",
    },
    {
      ...SHOP_PIECE,
      store: "Candere",
      title: "Flowers Of Paradise Gold Dangle Earrings",
      weightG: "2.05",
      url: "https://www.candere.com/flowers-of-paradise-gold-dangle-earrings.html",
      imageUrl: "https://www.candere.com/media/catalog/product/K/C/KC04794RG_1_5.jpeg",
    },
    {
      ...SHOP_PIECE,
      title: "Artistic Rope Gold Chain With A Long Name That Wraps Onto A Third Line",
      imageUrl: "https://img.invalid/p1.webp",
    },
  ],
};

const SCENARIOS: Scenario[] = [
  { label: "Melt value, rupees, with a currency conversion", tool: "calc_melt_value", arguments: ring },
  {
    label: "Melt value, no stone weight and over 5 kg",
    tool: "calc_melt_value",
    arguments: { metal: "silver", weight: 6000, unit: "g", purity: "sterling", country: "US", currency: "USD" },
  },
  {
    label: "Melt value on a stale spot price",
    tool: "calc_melt_value",
    arguments: { ...ring, currency: "USD" },
    fakes: { cache: oldSpot(30), ...bothDown },
  },
  {
    label: "Melt value with the market closed",
    tool: "calc_melt_value",
    arguments: { ...ring, currency: "USD" },
    fakes: { now: SATURDAY_NOON },
  },
  {
    label: "Melt value with no currency given",
    tool: "calc_melt_value",
    arguments: { metal: "gold", weight: 1, unit: "tola", purity: "916", country: "ZZ" },
  },
  {
    label: "Melt value, ambiguous unit (tool error)",
    tool: "calc_melt_value",
    arguments: { metal: "gold", weight: 1, unit: "oz", purity: "22K", country: "US" },
  },
  { label: "Melt value, rate unavailable (tool error)", tool: "calc_melt_value", arguments: ring, fakes: bothDown },
  { label: "Metal rate, silver in rupees", tool: "get_metal_rate", arguments: { metal: "silver", country: "IN", currency: "INR" } },
  { label: "Convert weight, tola to grams", tool: "convert_weight", arguments: { value: 12.5, from_unit: "tola", to_unit: "g" } },
  {
    label: "Convert weight, over-long unit (schema rejection, plain text)",
    tool: "convert_weight",
    arguments: { value: 1, from_unit: "q".repeat(65), to_unit: "g" },
  },
  { label: "Supported units and marks", tool: "list_supported", arguments: {} },
  {
    label: "Search by weight, a budget in rupees",
    tool: "search_by_weight",
    arguments: { karat: "22K", type: "chain", budget: 100000, country: "IN", currency: "INR" },
    catalog: fakeCatalog(pieces),
  },
  {
    label: "Search by weight, nothing in the range",
    tool: "search_by_weight",
    arguments: { karat: "22K", type: "bangle", budget: 2000, country: "IN", currency: "INR" },
    catalog: fakeCatalog({ ok: true, value: [] }),
  },
  {
    label: "Find similar, by a description",
    tool: "find_similar",
    arguments: { description: "thin rope chain" },
    catalog: fakeCatalog(pieces),
  },
  {
    label: "Find similar, not an image (tool error)",
    tool: "find_similar",
    arguments: { image_url: "https://example.com/" },
    catalog: fakeCatalog({ ok: false, code: "not_an_image", message: "not an image of at most 8 MB (text/html) at example.com" }),
  },
];

async function run(scenario: Scenario) {
  const server = buildServer({ ...fakeDeps(scenario.fakes), catalog: scenario.catalog ?? fakeCatalog(), logUsage: () => {} });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "preview", version: "0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  const { tools } = await client.listTools();
  const uri = getToolUiResourceUri(tools.find((tool) => tool.name === scenario.tool) ?? {});
  if (uri === undefined) throw new Error(`${scenario.tool} has no card.`);
  const [content] = (await client.readResource({ uri })).contents as {
    text: string;
    _meta?: { ui?: { csp?: { resourceDomains?: string[] } } };
  }[];
  const result = await client.callTool({ name: scenario.tool, arguments: scenario.arguments });
  await client.close();
  return {
    label: scenario.label,
    html: withPolicy(content!.text, content!["_meta"]?.ui?.csp?.resourceDomains),
    arguments: scenario.arguments,
    result,
  };
}

/**
 * Applies the card's content policy the way a host does, so the preview loads only what the card declares.
 * No declared domains: no image loads at all.
 */
function withPolicy(html: string, domains: readonly string[] | undefined): string {
  const images = domains === undefined || domains.length === 0 ? "'none'" : domains.join(" ");
  const policy = `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src ${images}`;
  if (!html.includes("<head>")) throw new Error("The card document has no <head> for the preview's content policy.");
  return html.replace("<head>", `<head><meta http-equiv="Content-Security-Policy" content="${policy}">`);
}

const scenarios = [];
for (const scenario of SCENARIOS) scenarios.push(await run(scenario));

const host = await build({
  absWorkingDir: SERVER,
  entryPoints: ["scripts/preview-host.ts"],
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  minify: true,
  legalComments: "none",
  write: false,
  logLevel: "silent",
});
const script = host.outputFiles[0]!.text;
if (/<\/script/i.test(script)) throw new Error("The preview host bundle holds </script.");

const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Melt value cards</title>
<style>
body { margin: 0; padding: 16px; font: 14px system-ui, sans-serif; background: #eef0f3; color: #1f2328; }
body[data-theme="dark"] { background: #0b0d10; color: #e6edf3; }
header { display: flex; gap: 8px; align-items: center; margin-bottom: 16px; flex-wrap: wrap; }
.grid { display: flex; flex-direction: column; gap: 20px; }
figure { margin: 0; }
figcaption { margin-bottom: 6px; font-weight: 600; }
iframe { display: block; border: 1px solid #c8ccd1; border-radius: 10px; width: var(--card-width, 560px); max-width: 100%; height: 120px; background: transparent; }
body[data-theme="dark"] iframe { border-color: #30363d; }
</style>
</head>
<body>
<header><strong>Melt value cards</strong><button id="theme" type="button">Switch theme</button><button id="width" type="button">Switch width</button></header>
<div class="grid" id="cards"></div>
<script type="application/json" id="scenarios">${JSON.stringify(scenarios).replaceAll("<", "\\u003c")}</script>
<script type="module">${script}</script>
</body>
</html>
`;

await mkdir(OUT, { recursive: true });
await writeFile(`${OUT}index.html`, page);
console.log(`${OUT}index.html (${scenarios.length} scenarios)`);
