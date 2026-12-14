# Search by weight

A person names a gold karat and either a budget or a gram range, and can add a type and style words. The server turns a budget into grams, using only the gold rate: the most is the budget ÷ today's rate per gram for that karat, and the least is 75 percent of that. It then returns plain gold pieces from the jewellery catalog inside that range, in style order. Each piece has a title, store, type, karat, weight, image, and buy link, and no price. Input it cannot use comes back as an error with `code`, `message`, and `fix`.

## Sub-features

- `weight-budget` turns a budget in a currency into a gram range, then searches.
- `weight-grams` searches a gram range the person gives.
- `weight-style` ranks by style words, such as "rope" or "temple".
- `weight-empty` says when the range holds no piece, with the lightest catalog weight for that karat and type.
- `weight-refuse` refuses a missing range, both a budget and grams, a non-gold or unknown karat, and an unknown type.

## How to get to it (user POV)

- A host calls `search_by_weight` over `/mcp`, after the plugin's `shop-jewellery` skill has asked for the karat and the budget or grams.
- The `/shop-jewellery` plugin command, which ends in the same call.

## Driving it with verify.sh

Preconditions:

- `$V doctor` passes for the current run and lists six tools.
- The Worker reaches the deployed catalog through the `CATALOG` service binding. Without it, every call returns `catalog_unavailable`.

- **Budget in rupees.** Run `$V call search_by_weight '{"karat":"22K","type":"ring","budget":50000,"country":"IN","currency":"INR"}' weight-budget-ring`. `isError` is false. `grams.max` equals the budget ÷ `basis.rate_per_gram`, rounded down to 0.01 g, and `grams.min` is 75 percent of `grams.max`, rounded up to 0.01 g. Prove the gram range independently: run `$V call calc_melt_value` with `weight` set to `grams.max`, unit `g`, purity `22K`, currency `INR`, and `non_metal_weight` 0. Its `spot_melt.value` is at most the budget, and within one rupee per 0.01 g of it. Then run `node .claude/skills/verify/scripts/check-shop.mjs <evidence file> --karat 22K --type ring`. It passes when every product is a plain 22K ring inside the range, with a title, store, image URL, buy URL, and weight, and no `price` field anywhere in the result.
- **Gram range.** Run `$V call search_by_weight '{"karat":"18K","type":"chain","min_grams":8,"max_grams":10,"country":"IN","currency":"INR"}' weight-grams-chain`. `basis` is absent, and `check-shop.mjs --karat 18K --type chain` passes.
- **Style words.** Run `$V call search_by_weight '{"karat":"22K","type":"chain","min_grams":10,"max_grams":20,"style":"rope","country":"IN"}' weight-style-rope`. The first title contains "rope". The catalog held only two plain 22K rope chains from 10 to 20 g on 2026-12-13, so do not ask for more rope titles than the catalog has. Count them first with the D1 query in Gotchas.
- **Too small.** Run `$V call search_by_weight '{"karat":"22K","type":"bangle","budget":2000,"country":"IN","currency":"INR"}' weight-empty`. `isError` is false, `products` is empty, and `warnings` holds `no_pieces_in_range`, whose message names the lightest 22K bangle weight in the catalog.
- **Refusals.** Each returns `isError` true and JSON text with `code`, `message`, and `fix`:
  - `{"karat":"22K","country":"IN"}` returns `missing_range`.
  - `{"karat":"22K","budget":50000,"max_grams":5,"country":"IN"}` returns `range_and_budget`.
  - `{"karat":"925","budget":5000,"country":"IN"}` returns `unknown_karat`.
  - `{"karat":"22K","type":"tiara","budget":5000,"country":"IN"}` fails input validation, and the error lists the allowed types.
- **Buy links.** Run `node .claude/skills/verify/scripts/check-shop.mjs <evidence file> --links 10`. It requests each of the first 10 product URLs, one a second, and passes when each answers 200 after redirects. Run it once per change, not in a loop: it reaches the retailers' sites.
- **Side effects.** Run `$V logs 30`. A `usage` line appears for each call, with `tool`, `country`, and `error_code`. No line holds a weight, a budget, or a product URL.

## Gotchas

- The rate moves, so `grams.max` changes between runs. Assert it against `basis.rate_per_gram` and the budget from the same result, never as a fixed number.
- The gram range uses the gold rate alone. A shop's price for a piece at `grams.max` is higher, because of making charges and tax. The result says so in `basis.note`. Do not add a making charge to make the numbers "match" a shop.
- The catalog holds only what the weekly crawl saw. A piece can sell out after the crawl, so a buy link can redirect to a listing page. `check-shop.mjs --links` reports those as redirects to check by hand, not as passes.
- PC Jeweller and Senco hold most of the plain 22K stock, so results lean toward them.
- Style words rank best on their own. The tool sends only the style words as text, because the filter already holds the karat and type.
- Some light pieces are real. Senco's sankha and pola bangles are shell or lac with a thin gold edging, from 0.5 g. The `no_pieces_in_range` message quotes them as the lightest bangle.
- To count pieces behind a check, run from the private repo's `worker/`: `npx wrangler d1 execute jewellery-catalog --remote --command "SELECT COUNT(*) FROM variants v JOIN products p ON p.retailer = v.retailer AND p.product_id = v.product_id WHERE v.karat = '22K' AND p.type = 'chain' AND p.plain = 1 AND lower(p.title) LIKE '%rope%' AND CAST(v.metal_weight_g AS REAL) BETWEEN 10 AND 20"`.
