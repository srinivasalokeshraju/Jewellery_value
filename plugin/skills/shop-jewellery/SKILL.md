---
name: shop-jewellery
description: Find gold jewellery to buy from Indian stores by gold weight, budget, style, or a photo, with a buy link for each piece. Use when someone wants to buy or browse gold jewellery, asks what their budget buys in gold, or wants something like a piece they show.
---

# Shop for gold jewellery

The melt-value server holds a catalog of plain and studded gold jewellery from Indian stores, searched by gold weight, karat, type, and look. It holds no prices. Every figure and link comes from its tools. Never state, guess, or compare a price for a piece.

## By budget or weight

1. Ask for what is missing, one question at a time:
   - The karat, such as 22K or 18K.
   - A budget with its currency, or a gold weight range in grams.
   - The kind of piece: ring, chain, bangle, bracelet, earring, pendant, or necklace. "Any" is fine.
   - Style words, such as rope, temple, or minimal. Optional.
   - When the person describes weight in words, such as thin, light, delicate, heavy, or chunky, ask for a gold weight range in grams. The search matches looks, not weight, so these words alone do not narrow it. Do not choose the range for them. If they cannot say, search without one, and say the pieces may be lighter or heavier than they want.
2. Call `search_by_weight` with `karat`, `country`, and either `budget` with `currency`, or `min_grams` and `max_grams`. Add `type` and `style` when given. Never pass both a budget and grams.
3. Answer in this shape:
   - The range searched, from `grams`. When `basis` is present, say the budget buys that much gold at `basis.rate_per_gram` per gram, from `basis.source` at `basis.as_of_text`, and repeat `basis.note` in full.
   - Each piece on its own line: title, store, karat, gold weight in grams, and the buy link.
   - The tool's `note`: the catalog holds no prices, and each store's page has the price.
   - Every warning, word for word. On `no_pieces_in_range`, offer a larger budget or a wider range.

## Something like this

1. If the person shares a photo in chat, describe the piece in a few words: its type, shape, pattern, and colour. Do not guess its weight or karat from the photo.
2. If the person describes weight in words, such as thin, light, heavy, or chunky, ask for a gold weight range in grams before you search, as above. Do not choose the range for them.
3. Call `find_similar` with `description`. If the person gives a direct https link to an image, pass it as `image_url` instead. Add `karat`, `type`, or a gram range when the person gave one.
4. List each piece as above, most similar first, then the tool's `note`.

## Rules

- Copy every figure and link exactly as the tool wrote it. Do not round, convert, or total anything.
- Never add a making charge, tax, or price. If asked what a piece costs, say the store's page has the price.
- On an error, follow its `fix`. On `catalog_unavailable`, say the catalog is unavailable, and suggest no pieces from memory.
- The photo is used only for the search. Say so if the person asks.
