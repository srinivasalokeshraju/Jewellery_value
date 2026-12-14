# Find similar

A person shows a piece they like, as a photo link or in words, and can add a karat, a type, and a gram range. The server returns the most similar pieces across every store in the jewellery catalog, with the same fields as [Search by weight](./search-by-weight.md) and no price. A photo is used only for that search. The server never stores or logs it.

## Sub-features

- `similar-words` finds pieces from a description, such as "thin rope chain".
- `similar-photo` finds pieces from an https image link.
- `similar-filters` keeps results to a karat, type, and gram range when given.
- `similar-refuse` refuses a call with neither a photo nor words, a link that is not https, and a link that is not an image.

## How to get to it (user POV)

- A person shares a photo in Claude. Claude describes it in words and calls `find_similar` with `description`. If the person gives an image link, Claude passes it as `image_url`.
- The plugin's `shop-jewellery` skill, when the person asks for "something like this".

## Driving it with verify.sh

Preconditions:

- `$V doctor` passes and lists six tools.

- **Words.** Run `$V call find_similar '{"description":"thin rope chain","karat":"22K"}' similar-words-rope`. `isError` is false, and `check-shop.mjs <evidence file> --karat 22K --type chain` passes.
- **Catalog photos, measured.** From the private `jewellery-catalog` repo, run `node worker/scripts/eval.ts collector/out/bluestone.jsonl collector/out/candere.jsonl collector/out/giva.jsonl --base <catalog url> --per-type 15`. Photo precision@5 is at least 0.90 over at least 100 queries. Keep the printed report.
- **Photo link through the server.** Take one image URL from the catalog evidence of the words case. Run `$V call find_similar '{"image_url":"<that url>"}' similar-photo`. The source piece appears in the top 5, found by its image URL or title. Every product in the top 5 has the same type. On 2026-12-13 BlueStone's "The Ismaily Gold Chain" came back fifth, behind four BlueStone chains shot in the same studio style.
- **Phone photos.** The owner gives about 10 phone photos of real jewellery. For each one, run the plugin headless with the photo (see [Plugin](./plugin.md)), and keep the transcript and the `find_similar` call. It passes when at least 7 of the 10 top-5 lists hold the photo's type. Record each photo's type, as the owner names it, next to the result.
- **Filters.** Run `$V call find_similar '{"description":"floral","type":"earring","karat":"18K","min_grams":2,"max_grams":4}' similar-filters`, then `check-shop.mjs <evidence file> --karat 18K --type earring --min 2 --max 4`.
- **Refusals.** Each returns `isError` true with `code`, `message`, and `fix`:
  - `{}` returns `missing_query`.
  - `{"image_url":"http://example.com/a.jpg"}` fails input validation, because the link must be https.
  - `{"image_url":"https://example.com/"}` returns `not_an_image`.
- **Privacy.** Run `$V logs 50` after the photo case. No line contains the image URL or any part of its path. The `usage` line has `tool` `find_similar` and no other input.

## Gotchas

- Photos from the catalog itself score higher than phone photos, because they were embedded the same way. Report catalog and phone precision separately, and never use one as proof of the other.
- A photo search with no type filter keeps to the type most of its 10 nearest products share, only when that type holds more than half of their vote. Without a majority, results can mix types. That is expected, not a failure.
- Claude cannot pass the bytes of a photo shared in chat. The server only sees what Claude passes, which is a description or a link. Test the path a real person uses.
