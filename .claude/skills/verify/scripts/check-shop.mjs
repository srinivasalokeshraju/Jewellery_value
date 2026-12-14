#!/usr/bin/env node
// Check the products in one shopping evidence file (from `verify.sh call search_by_weight|find_similar`).
//
//   check-shop.mjs <evidence.json> [--karat 22K] [--type ring] [--min 8] [--max 10] [--links N]
//
// Without --min/--max, the range is the result's own `grams`, when present.
// --links N requests the first N buy links, one a second, and reports each status.
// Exits non-zero on the first broken rule, after printing every problem it found.
import { readFileSync } from "node:fs";

const [file, ...rest] = process.argv.slice(2);
if (!file) {
  console.error("usage: check-shop.mjs <evidence.json> [--karat K] [--type T] [--min G] [--max G] [--links N]");
  process.exit(2);
}
const flags = {};
for (let i = 0; i < rest.length; i += 2) flags[rest[i].replace(/^--/, "")] = rest[i + 1];

const evidence = JSON.parse(readFileSync(file, "utf8"));
const problems = [];
if (evidence.isError) problems.push(`the call failed: ${JSON.stringify(evidence.content)}`);
const result = evidence.structuredContent ?? {};
const products = result.products ?? [];

if (JSON.stringify(result).includes('"price"')) problems.push("the result has a price field");

const min = Number(flags.min ?? result.grams?.min ?? "0");
const max = Number(flags.max ?? result.grams?.max ?? "Infinity");
for (const [i, p] of products.entries()) {
  const where = `product ${i + 1} (${p.title ?? "no title"})`;
  for (const key of ["title", "store", "type", "karat", "weight_g", "image_url", "url"]) {
    if (typeof p[key] !== "string" || p[key] === "") problems.push(`${where}: missing ${key}`);
  }
  if (p.url && !p.url.startsWith("https://")) problems.push(`${where}: buy link is not https`);
  if (p.image_url && !p.image_url.startsWith("https://")) problems.push(`${where}: image is not https`);
  if (flags.karat && p.karat !== flags.karat) problems.push(`${where}: karat ${p.karat}, expected ${flags.karat}`);
  if (flags.type && p.type !== flags.type) problems.push(`${where}: type ${p.type}, expected ${flags.type}`);
  const weight = Number(p.weight_g);
  if (!(weight >= min && weight <= max)) problems.push(`${where}: ${p.weight_g} g is outside ${min} to ${max} g`);
}

const links = Number(flags.links ?? 0);
for (const p of products.slice(0, links)) {
  const response = await fetch(p.url, { redirect: "follow" }).catch((error) => ({ status: String(error) }));
  const moved = response.url && response.url !== p.url ? ` -> ${response.url}` : "";
  console.log(`${response.status} ${p.url}${moved}`);
  if (response.status !== 200) problems.push(`buy link ${p.url} answered ${response.status}`);
  await new Promise((resolve) => setTimeout(resolve, 1000));
}

console.log(`${products.length} products checked${result.grams ? `, range ${result.grams.min} to ${result.grams.max} g` : ""}`);
for (const problem of problems) console.log(`FAIL ${problem}`);
if (products.length === 0 && !flags.empty) console.log("note: no products to check");
process.exit(problems.length === 0 ? 0 : 1);
