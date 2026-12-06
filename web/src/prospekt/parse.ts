/**
 * Offers of a retailer's weekly leaflet, read from the text of its PDF. Pure: the caller supplies
 * the text fragments of every page with their position, size and font.
 *
 * A leaflet prints an offer as a column of small text (name, description, pack size, base price)
 * and a large price next to or below it. Nothing in the PDF ties the two together, so they are
 * paired by distance:
 *
 * 1. Prices are found by their look: the euros in large type ("3.") and the cents in smaller
 *    type right of them ("49"), or a whole price in large type ("2.99").
 * 2. Small numbers close to a price that are higher than it are the former price.
 * 3. The remaining small text is joined to lines (fragments that follow each other on one
 *    baseline) and the lines to blocks (same left edge, one below the other).
 * 4. Blocks and prices are paired one to one, nearest pair first, up to a maximum distance.
 *
 * What cannot be paired or has no name is not guessed at: it is returned as `unparsed`.
 */

import type { IsoDate } from "../data";

export interface Fragment {
  /** Left end of the baseline, in PDF points from the page's bottom left corner. */
  x: number;
  y: number;
  /** Font size in points. */
  size: number;
  /** Font name without the subset prefix, e.g. "UnitRoundedOT-Black". */
  font: string;
  text: string;
  width: number;
}

export interface LeafletPage {
  /** 1-based. */
  page: number;
  items: Fragment[];
}

export const RETAILERS = ["rewe", "netto"] as const;
export type Retailer = (typeof RETAILERS)[number];

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LeafletOffer {
  retailer: Retailer;
  page: number;
  name: string;
  description?: string;
  /** Pack size as printed, e.g. "je 500-g-Pckg." or "6 x 0,33 Liter". */
  unit?: string;
  /** As printed, e.g. "(1 kg = 2.22)" or "(4.98 / kg)". */
  basePrice?: string;
  /** "1.49" */
  price: string;
  oldPrice?: string;
  /** The leaflet's own heading of the page, e.g. "Fleisch & Wurst". */
  section?: string;
  validFrom?: IsoDate;
  validTo?: IsoDate;
  /** Text and price together, in page coordinates. */
  box: Box;
}

export interface Unparsed {
  page: number;
  /** A price without text, or text with a base price but without a price. */
  kind: "price" | "text";
  text: string;
}

export interface LeafletResult {
  retailer: Retailer;
  pages: number;
  offers: LeafletOffer[];
  unparsed: Unparsed[];
}

// --- the retailers ---

interface Profile {
  /** Fonts only this retailer's leaflet uses. */
  fonts: RegExp;
  /** Words that tell the leaflet apart when the fonts do not. */
  words: RegExp;
  /** Whether a line of a text block belongs to the product's name. */
  isName: (line: Line) => boolean;
  /** Stickers in the name's font that are not a product. */
  labels: RegExp;
  unit: RegExp;
  section?: RegExp;
  /** Validity printed in the leaflet: the whole leaflet (`first`) or page by page. */
  validity: (text: string) => { from: IsoDate; to: IsoDate } | undefined;
  validityPerPage: boolean;
}

const QUANTITY =
  "(?:\\d+ x )*(?:ca\\. )?\\d[\\d.,]*(?: ?– ?\\d[\\d.,]*)? ?(?:g|kg|ml|cl|l|Liter|Stück|St\\.|m|Blatt|Rollen|Tabs|WL)\\b";

const PROFILES: Record<Retailer, Profile> = {
  rewe: {
    fonts: /REWE(?:Preisschrift|Mato)/,
    words: /\brewe\.de\b/i,
    isName: (line) => /Black|Bold/.test(line.font),
    labels: /^(?:Aktion|Knaller|Neu|Vegan|Tiefpreis)$/i,
    unit: /\bje (?:[^,()]|(?<=\d),(?=\d))+/,
    validity: (text) => {
      const m = /Gültig ab (\d\d)\.(\d\d)\.(\d{4})/.exec(text);
      if (!m) return undefined;
      const from = `${m[3]}-${m[2]}-${m[1]}`;
      // The offer week ends on Saturday.
      const weekday = new Date(`${from}T12:00:00Z`).getUTCDay();
      return { from, to: shift(from, (6 - weekday + 7) % 7) };
    },
    validityPerPage: false,
  },
  netto: {
    fonts: /FrankfurterEF/,
    words: /\bnetto-online\.de\b|Netto Marken-Discount/i,
    isName: (line) => line.font.includes("Frankfurter"),
    labels:
      /^(?:SPAREN|Dauertiefpreis|auch online|ab|Aktion|PROTEIN|unverpackt|pro 100 ?g|bis zu)$/i,
    unit: new RegExp(`(?:^| )(${QUANTITY}[^()]*)`),
    section: /<<page-section>>(.+?)<<\/>>/,
    validity: (text) => {
      const m = /(\d\d)\.(\d\d)\. ?– ?\p{L}+ (\d\d)\.(\d\d)\.(\d\d)\b/u.exec(text);
      if (!m) return undefined;
      const year = 2000 + Number(m[5]);
      const to = `${year}-${m[4]}-${m[3]}`;
      const from = `${year}-${m[2]}-${m[1]}`;
      // A week over New Year starts in the year before.
      return { from: from > to ? `${year - 1}-${m[2]}-${m[1]}` : from, to };
    },
    validityPerPage: true,
  },
};

function shift(iso: IsoDate, days: number): IsoDate {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Whose leaflet this is; undefined when it looks like neither. */
export function detectRetailer(pages: readonly LeafletPage[]): Retailer | undefined {
  const score = (test: (item: Fragment, profile: Profile) => boolean): Retailer | undefined => {
    const counts = RETAILERS.map((retailer) => ({
      retailer,
      count: pages.reduce(
        (sum, page) => sum + page.items.filter((i) => test(i, PROFILES[retailer])).length,
        0,
      ),
    })).sort((a, b) => b.count - a.count);
    const [best, next] = counts;
    return best && best.count > 0 && best.count > (next?.count ?? 0) ? best.retailer : undefined;
  };
  return (
    score((item, profile) => profile.fonts.test(item.font)) ??
    score((item, profile) => profile.words.test(item.text))
  );
}

// --- prices ---

const MIN_PRICE_SIZE = 20;
const MAX_PRICE = 1000;

interface Price {
  text: string;
  x: number;
  y: number;
  right: number;
  size: number;
  old?: string;
}

function findPrices(items: readonly Fragment[], used: Set<Fragment>): Price[] {
  const prices: Price[] = [];
  for (const euros of items) {
    if (euros.size < MIN_PRICE_SIZE) continue;
    if (/^\d{1,3}\.\d\d$/.test(euros.text)) {
      used.add(euros);
      prices.push({ ...euros, right: euros.x + euros.width });
      continue;
    }
    if (!/^\d{1,3}\.$/.test(euros.text)) continue;
    // The cents: smaller, right after the euros, on the same or a raised baseline.
    const cents = items
      .filter(
        (c) =>
          /^\d\d$/.test(c.text) &&
          c.size >= euros.size * 0.5 &&
          c.size <= euros.size * 0.8 &&
          c.x > euros.x &&
          c.x - (euros.x + euros.width) <= euros.size * 0.4 &&
          c.y - euros.y >= -1 &&
          c.y - euros.y <= euros.size * 0.5,
      )
      .sort((a, b) => a.x - b.x)[0];
    if (!cents) continue;
    used.add(euros).add(cents);
    prices.push({
      text: euros.text + cents.text,
      x: euros.x,
      y: euros.y,
      right: cents.x + cents.width,
      size: euros.size,
    });
  }
  return prices;
}

/** A former price: a smaller number near the price that is higher than it. */
function findOldPrices(prices: Price[], items: readonly Fragment[], used: Set<Fragment>): void {
  const candidates = items.flatMap((item) => {
    const m = /^(?:statt |UVP )?(\d{1,3}\.\d\d)$/.exec(item.text);
    return m?.[1] && !used.has(item) && item.size >= 6 ? [{ item, value: m[1] }] : [];
  });
  const pairs = prices.flatMap((price) =>
    candidates
      .filter(
        ({ item, value }) =>
          item.size <= price.size * 0.5 &&
          Number(value) > Number(price.text) &&
          item.x >= price.x - price.size * 0.4 &&
          item.x <= price.right + price.size * 0.8 &&
          item.y >= price.y - price.size * 0.5 &&
          item.y <= price.y + price.size * 1.3,
      )
      .map((candidate) => ({
        price,
        ...candidate,
        distance: Math.hypot(candidate.item.x - price.x, candidate.item.y - price.y),
      })),
  );
  for (const { price, item, value } of pairs.sort((a, b) => a.distance - b.distance)) {
    if (price.old !== undefined || used.has(item)) continue;
    price.old = value;
    used.add(item);
  }
}

// --- text ---

const MIN_TEXT_SIZE = 5.5;
const MAX_TEXT_SIZE = 10;
const MAX_LINE_WIDTH = 250; // longer lines are footnotes and legal text

interface Line {
  x: number;
  y: number;
  right: number;
  size: number;
  font: string;
  text: string;
}

interface Block {
  x: number;
  right: number;
  top: number;
  bottom: number;
  lines: Line[];
}

function toLines(items: readonly Fragment[]): Line[] {
  const lines: Line[] = [];
  const sorted = [...items].sort((a, b) => Math.round(b.y) - Math.round(a.y) || a.x - b.x);
  for (const item of sorted) {
    const last = lines.at(-1);
    const gap = last ? item.x - last.right : 0;
    if (
      last &&
      Math.abs(last.y - item.y) < 1.5 &&
      Math.abs(last.size - item.size) < 1.6 &&
      gap > -1 &&
      gap < item.size * 0.9
    ) {
      last.text += (gap > item.size * 0.2 ? " " : "") + item.text;
      last.right = item.x + item.width;
    } else {
      lines.push({ ...item, right: item.x + item.width });
    }
  }
  return lines;
}

function toBlocks(lines: readonly Line[]): Block[] {
  const blocks: Block[] = [];
  const sorted = [...lines].sort((a, b) => Math.round(a.x / 3) - Math.round(b.x / 3) || b.y - a.y);
  for (const line of sorted) {
    const block = blocks.at(-1);
    const gap = block ? block.bottom - line.y : 0;
    if (block && Math.abs(block.x - line.x) < 3 && gap > 0 && gap <= line.size * 1.6) {
      block.lines.push(line);
      block.bottom = line.y;
      block.right = Math.max(block.right, line.right);
    } else {
      blocks.push({
        x: line.x,
        right: line.right,
        top: line.y + line.size,
        bottom: line.y,
        lines: [line],
      });
    }
  }
  return blocks;
}

const BASE_PRICE = /\((?!App)[^()]*\d[^()]*(?:=|\/)[^()]*\)|\([^()]*(?:=|\/)[^()]*\d[^()]*\)/;
const FOOTNOTE = /^(?:[*¹²³⁴-⁹°]|\d\))/;

/** Lines that end in a hyphen continue in the next: "Puten-" + "brustfilet". */
function joinLines(lines: readonly string[]): string {
  let text = "";
  for (const line of lines) {
    if (text.endsWith("-") && /^\p{Ll}/u.test(line) && !/^(?:oder|und)\b/.test(line)) {
      text = text.slice(0, -1) + line;
    } else {
      text += (text ? " " : "") + line;
    }
  }
  return text;
}

function tidy(text: string): string | undefined {
  const clean = text
    .replace(/\s+/g, " ")
    .replace(/^[\s,;]+|[\s,;]+$/g, "")
    .replace(/ ,/g, ",");
  return clean || undefined;
}

// --- pairing ---

const MAX_DISTANCE = 75;
const MAX_NAME = 90; // longer bold text is a notice, not a product

const COLUMN_WIDTH = 100; // a price belongs to the text left of it, however short its lines are
const OVERHANG = 15; // a price below its text may start a little left of it

/**
 * How far a price is from a text block. The price stands right of its text or below it, never
 * left of it: the text of the next offer to the right is often nearer than the price's own.
 */
function distance(price: Price, block: Block): number {
  const dx = Math.max(
    price.x < block.x - OVERHANG ? block.x - price.x : 0,
    price.x - Math.max(block.right, block.x + COLUMN_WIDTH),
    0,
  );
  const dy = Math.max(block.bottom - (price.y + price.size * 0.7), price.y - block.top, 0);
  return Math.hypot(dx, dy);
}

function pageOffers(
  page: LeafletPage,
  retailer: Retailer,
  validity: { from: IsoDate; to: IsoDate } | undefined,
): { offers: LeafletOffer[]; unparsed: Unparsed[] } {
  const profile = PROFILES[retailer];
  const used = new Set<Fragment>();
  const prices = findPrices(page.items, used);
  findOldPrices(prices, page.items, used);

  let section: string | undefined;
  const body = page.items.filter((item) => {
    const heading = profile.section?.exec(item.text);
    if (heading) section ??= heading[1]?.trim();
    return (
      !heading &&
      !used.has(item) &&
      item.size >= MIN_TEXT_SIZE &&
      item.size <= MAX_TEXT_SIZE &&
      item.width <= MAX_LINE_WIDTH &&
      !FOOTNOTE.test(item.text) &&
      item.text !== "UVP"
    );
  });
  const lines = toLines(body).filter((line) => !profile.labels.test(line.text));
  // A product has a name and at least one more line; a lone line is a sticker or a heading.
  const blocks = toBlocks(lines).filter(
    (block) =>
      block.lines.length > 1 &&
      block.lines.some((line) => profile.isName(line) || BASE_PRICE.test(line.text)),
  );

  const pairs = prices
    .flatMap((price, p) => blocks.map((block, b) => ({ p, b, gap: distance(price, block) })))
    .filter((pair) => pair.gap <= MAX_DISTANCE)
    .sort((a, b) => a.gap - b.gap);
  const offers: LeafletOffer[] = [];
  const unparsed: Unparsed[] = [];
  const pricesDone = new Set<number>();
  const blocksDone = new Set<number>();
  for (const { p, b } of pairs) {
    const price = prices[p];
    const block = blocks[b];
    if (!price || !block || pricesDone.has(p) || blocksDone.has(b)) continue;
    pricesDone.add(p);
    blocksDone.add(b);
    const name = tidy(joinLines(block.lines.filter(profile.isName).map((line) => line.text)));
    const value = Number(price.text);
    if (!name || name.length > MAX_NAME || !(value > 0) || value >= MAX_PRICE) {
      const text = block.lines.map((line) => line.text).join(" | ");
      unparsed.push({ page: page.page, kind: "price", text: `${price.text}: ${text}` });
      continue;
    }
    // An offer of several products names a pack size and a base price for each: the first
    // of them is kept as the offer's, the others stay in the description.
    let basePrice: string | undefined;
    let unit: string | undefined;
    const rest = block.lines
      .filter((line) => !profile.isName(line))
      .map((line) => {
        let text = line.text;
        const base = BASE_PRICE.exec(text)?.[0];
        if (base && basePrice === undefined) {
          basePrice = base;
          text = text.replace(base, " ");
        }
        const size = profile.unit.exec(text)?.[0];
        if (size && unit === undefined) {
          unit = tidy(size);
          text = text.replace(size, " ");
        }
        return text.trim();
      })
      .filter((text) => text !== "");
    const left = Math.min(block.x, price.x);
    const bottom = Math.min(block.bottom, price.y);
    const offer: LeafletOffer = {
      retailer,
      page: page.page,
      name,
      price: price.text,
      box: {
        x: left,
        y: bottom,
        width: Math.max(block.right, price.right) - left,
        height: Math.max(block.top, price.y + price.size) - bottom,
      },
    };
    const description = tidy(joinLines(rest));
    if (description) offer.description = description;
    if (unit) offer.unit = unit;
    if (basePrice) offer.basePrice = basePrice;
    if (price.old) offer.oldPrice = price.old;
    if (section) offer.section = section;
    if (validity) {
      offer.validFrom = validity.from;
      offer.validTo = validity.to;
    }
    offers.push(offer);
  }
  prices.forEach((price, p) => {
    if (!pricesDone.has(p)) unparsed.push({ page: page.page, kind: "price", text: price.text });
  });
  blocks.forEach((block, b) => {
    if (blocksDone.has(b) || !block.lines.some((line) => BASE_PRICE.test(line.text))) return;
    const text = block.lines.map((line) => line.text).join(" | ");
    unparsed.push({ page: page.page, kind: "text", text });
  });
  return { offers, unparsed };
}

/**
 * Every offer of the leaflet. An offer printed on several pages (front page and inside) is
 * returned once, from the first page that has it.
 */
export function parseLeaflet(pages: readonly LeafletPage[], retailer: Retailer): LeafletResult {
  const profile = PROFILES[retailer];
  const textOf = (page: LeafletPage): string => page.items.map((item) => item.text).join("\n");
  let validity = profile.validityPerPage
    ? undefined
    : pages.map((page) => profile.validity(textOf(page))).find((v) => v !== undefined);
  const offers: LeafletOffer[] = [];
  const unparsed: Unparsed[] = [];
  const seen = new Set<string>();
  for (const page of pages) {
    if (profile.validityPerPage) validity = profile.validity(textOf(page)) ?? validity;
    const found = pageOffers(page, retailer, validity);
    for (const offer of found.offers) {
      const key = [offer.name, offer.unit ?? "", offer.price].join("|").toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      offers.push(offer);
    }
    unparsed.push(...found.unparsed);
  }
  return { retailer, pages: pages.length, offers, unparsed };
}
