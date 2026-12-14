import { WORDS, type Filled, type FilledBlock, type Link, type Piece, type Printed } from "./fill";

/** Opens a store's page. The host decides how: in the card, an iframe may not navigate on its own. */
export type OpenLink = (url: Link) => void;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: Printed): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function drawPiece(piece: Piece, linkLabel: Printed, open: OpenLink | undefined): HTMLElement {
  const tile = el("li", "piece");
  const photo = el("img");
  photo.alt = piece.name;
  photo.loading = "lazy";
  photo.decoding = "async";
  // No referrer, so a store's image server learns nothing about the page the card sits in.
  photo.referrerPolicy = "no-referrer";
  // A photo the content policy or the store refused leaves an empty frame, not a broken-image icon.
  const frame = el("div", "piece-photo");
  photo.addEventListener("error", () => photo.remove());
  photo.src = piece.image;
  frame.append(photo);
  const page = el("a", "piece-link", linkLabel);
  page.href = piece.link;
  page.target = "_blank";
  page.rel = "noopener noreferrer";
  if (open !== undefined) {
    page.addEventListener("click", (event) => {
      event.preventDefault();
      open(piece.link);
    });
  }
  tile.append(frame, el("p", "piece-name", piece.name), el("p", "piece-details", piece.details), page);
  return tile;
}

function drawBlock(block: FilledBlock, open: OpenLink | undefined): HTMLElement {
  switch (block.kind) {
    case "headline": {
      const box = el("div", "headline");
      const top = el("div", "headline-top");
      if (block.metal !== undefined) {
        const tag = el("span", "metal", block.metal.name);
        tag.dataset["tone"] = block.metal.tone;
        top.append(tag);
      }
      top.append(el("span", "headline-label", block.label));
      box.append(top, el("div", "headline-value", block.text));
      return box;
    }
    case "row": {
      const row = el("div", "row");
      row.append(el("dt", undefined, block.label), el("dd", undefined, block.text));
      return row;
    }
    case "note":
      return el("p", "note", block.text);
    case "chips": {
      const box = el("section", "chips");
      box.append(el("h2", undefined, block.label));
      if (block.items.length === 0) {
        box.append(el("p", "note", WORDS.none));
        return box;
      }
      const list = el("ul");
      list.setAttribute("role", "list");
      for (const item of block.items) list.append(el("li", undefined, item));
      box.append(list);
      return box;
    }
    case "table": {
      const wrap = el("div", "table-wrap");
      const table = el("table");
      const head = el("tr");
      for (const label of block.head) head.append(el("th", undefined, label));
      const body = el("tbody");
      for (const cells of block.rows) {
        const row = el("tr");
        for (const cell of cells) row.append(el("td", undefined, cell));
        body.append(row);
      }
      const thead = el("thead");
      thead.append(head);
      table.append(thead, body);
      wrap.append(table);
      return wrap;
    }
    case "pieces": {
      if (block.items.length === 0) return el("p", "note", WORDS.none);
      const list = el("ul", "pieces");
      list.setAttribute("role", "list");
      for (const piece of block.items) list.append(drawPiece(piece, block.linkLabel, open));
      return list;
    }
  }
}

const GROUPS = { row: ["dl", "rows"], note: ["div", "notes"] } as const;

/** Consecutive rows share one <dl> and consecutive notes one footer, so each run reads as a unit. */
function drawBlocks(blocks: readonly FilledBlock[], open: OpenLink | undefined): HTMLElement[] {
  const out: HTMLElement[] = [];
  let group: { kind: FilledBlock["kind"]; box: HTMLElement } | undefined;
  for (const block of blocks) {
    if (block.kind !== "row" && block.kind !== "note") {
      group = undefined;
      out.push(drawBlock(block, open));
      continue;
    }
    if (group?.kind !== block.kind) {
      const [tag, className] = GROUPS[block.kind];
      group = { kind: block.kind, box: el(tag, className) };
      out.push(group.box);
    }
    group.box.append(drawBlock(block, open));
  }
  return out;
}

function drawWarnings(warnings: readonly Printed[]): HTMLElement {
  const list = el("ul", "warnings");
  list.setAttribute("role", "list");
  list.setAttribute("aria-label", WORDS.warning);
  for (const message of warnings) list.append(el("li", undefined, message));
  return list;
}

/**
 * Replaces the children of `root` with the card. createElement and textContent only, and only `Printed` text.
 * `open` opens a store's page through the host; without it a link opens as a plain link.
 */
export function mount(root: HTMLElement, filled: Filled, open?: OpenLink): void {
  const nodes: HTMLElement[] = [];
  switch (filled.kind) {
    case "waiting":
      nodes.push(el("h1", undefined, filled.title), el("p", "status", WORDS.waiting));
      break;
    case "card": {
      // The headline is the answer and the warnings qualify it, so they sit directly under it.
      // Its label already names the card, so the title shows only on a card with no headline.
      const lead = filled.blocks[0]?.kind === "headline" ? 1 : 0;
      if (lead === 0) nodes.push(el("h1", undefined, filled.title));
      nodes.push(...drawBlocks(filled.blocks.slice(0, lead), open));
      if (filled.warnings.length > 0) nodes.push(drawWarnings(filled.warnings));
      nodes.push(...drawBlocks(filled.blocks.slice(lead), open));
      break;
    }
    case "error": {
      const box = el("div", "error");
      box.setAttribute("role", "alert");
      const facts = el("dl", "rows");
      const row = el("div", "row");
      row.append(el("dt", undefined, WORDS.code), el("dd", undefined, filled.code));
      facts.append(row);
      box.append(el("h1", undefined, WORDS.errorTitle), el("p", "error-message", filled.message), facts);
      nodes.push(box);
      break;
    }
    case "text":
      nodes.push(el("p", "plain", filled.text));
      break;
  }
  root.replaceChildren(...nodes);
}
