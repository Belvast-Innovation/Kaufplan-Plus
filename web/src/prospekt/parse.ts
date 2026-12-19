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

export const RETAILERS = ["rewe", "netto", "edeka"] as const;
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
  /**
   * Whether pack size times base price gives the price: "confirmed", "contradicted", or absent
   * when the leaflet does not print both. A contradicted price may belong to another offer.
   */
  priceCheck?: "confirmed" | "contradicted";
  oldPrice?: string;
  /** The lower price for users of the retailer's app, where the leaflet prints one. */
  appPrice?: string;
  /** The lower price for holders of the PAYBACK card, where the leaflet prints one. */
  paybackPrice?: string;
  /** Lower prices from a number of pieces on ("ab 2 Kisten je 11.99"), fewest first. */
  tiers?: Tier[];
  /**
   * What buying the offer adds to the account of the retailer's bonus programme, as printed:
   * "0,10 €" or "10 %" of credit, or "20 Punkte" of PAYBACK. Not a lower price: it is paid
   * with on a later purchase.
   */
  bonus?: string;
  /** The leaflet's own heading of the page, e.g. "Fleisch & Wurst". */
  section?: string;
  validFrom?: IsoDate;
  /** Absent where the leaflet only says from when ("ab Samstag"). */
  validTo?: IsoDate;
  /**
   * On a page of the regular assortment ("Dauerhaft im Sortiment"): not a weekly offer. Such
   * pages are left out now; leaflets imported before may still hold offers with this mark.
   */
  permanent?: true;
  /** Text and price together, in page coordinates. */
  box: Box;
  /** The product's picture from the leaflet, small, as a JPEG data URL. Added by the import. */
  picture?: string;
}

/** The price of one piece when at least `from` are bought. */
export interface Tier {
  from: number;
  /** What is counted, as printed: "Kisten", "Dosen". */
  unit: string;
  price: string;
  appPrice?: string;
}

export interface Unparsed {
  page: number;
  /** A price without text, or text with a base price but without a price. */
  kind: "price" | "text";
  text: string;
}

export interface LeafletResult {
  retailer: Retailer;
  /** The chain of the retailer's group whose leaflet this is, where it has a layout of its own. */
  chain?: string;
  /** By how much the pages are larger than printed ones, where they are: see `Profile.scale`. */
  scale?: number;
  pages: number;
  offers: LeafletOffer[];
  unparsed: Unparsed[];
  /** Pages left out because they advertise the retailer's online shop or travel agency. */
  skippedPages: number[];
  /**
   * Pages left out because they show no offers of the week: the regular assortment and the
   * shelves the leaflet shows without a date.
   */
  regularPages: number[];
  /** Offers on other pages left out: sold online only, or trips of the travel agency. */
  onlineOnly: number;
}

// --- the retailers ---

/** The days a page's offers apply, or "permanent" for a page of the regular assortment. */
type Validity = { from: IsoDate; to?: IsoDate } | "permanent";

interface Profile {
  /** Fonts only this retailer's leaflet uses. */
  fonts: RegExp;
  /**
   * The font of the prices, where the leaflet has one of its own. Large numbers in another
   * font are then not prices: REWE prints the former price of some offers nearly as large.
   */
  priceFont?: RegExp;
  /**
   * Prices of at least this size head a tile of their own, with the text below them. Every
   * other price stands at the foot of its text: one above a text belongs to the offer above.
   */
  heroSize?: number;
  /**
   * Merchants of the group print these fonts on a few pages of leaflets of their own design:
   * the leaflet is this profile's only where the fonts set most of its text.
   */
  prevailing?: boolean;
  /**
   * Words that tell the leaflet apart when the fonts do not. A chain's layout (see `CHAINS`)
   * needs both: its fonts are not its own.
   */
  words: RegExp;
  /** The chain's name, for a layout of a chain of the retailer's group. */
  chain?: string;
  /** Names are set larger than this leaflet's other text: text may be this large. */
  maxText?: number;
  /** Prices are printed with a comma: "5,99". */
  priceComma?: boolean;
  /** A base price printed as a line of its own without brackets: "1 kg = 3,14 €". */
  bareBase?: RegExp;
  /** Whether a line of a text block belongs to the product's name. */
  isName: (line: Line) => boolean;
  /**
   * Where a line holds the name and what follows it ("Riesenorangen aus Spanien,", the name in
   * bold): whether a piece of a line, by its font, belongs to the name.
   */
  namePart?: (font: string) => boolean;
  /**
   * The leaflet is made for a phone's screen, with a page many times the size of a printed one:
   * every measure is divided by this before the offers are looked for.
   */
  scale?: number;
  /** The fonts of the offers' text, where stickers are set in the size of text. */
  textFont?: RegExp;
  /**
   * The lines of a text stand flush left, flush right or centred, depending on where the price
   * is; without this, every text is flush left.
   */
  anyAlignment?: boolean;
  /** The sticker over the price for app users, where the regular price stands under that one. */
  appAbove?: RegExp;
  /**
   * The sticker says what is saved and stands over regular prices too: only a price with the
   * regular price right under it is the one for app users.
   */
  appStacked?: boolean;
  /** A text may be a single line: the name and what follows it. */
  oneLine?: boolean;
  /**
   * Stickers that name the day an offer starts ("AB DONNERSTAG") or its only day ("NUR AM" over
   * "DONNERSTAG"). Set large, the sticker speaks for the whole page.
   */
  days?: { from: RegExp; only: RegExp; weekday: RegExp };
  /** Words of an advert around the name of what it sells: "Da gibt es … für nur". */
  nameTrim?: RegExp;
  /** The font's space is narrow: a gap of this share of the text's size parts two words. */
  wordGap?: number;
  /** Former prices are set smaller than elsewhere: down to this size. */
  minOldPrice?: number;
  /** Text in the name's font that is smaller than this is a sticker, not a name. */
  stickerSize?: number;
  /**
   * A price for several pieces: the `label` over it counts them ("3 STÜCK", "6ER-KARTON"), and
   * the small price under `each` repeats what one piece then costs.
   */
  pack?: { label: RegExp; each: RegExp };
  /** A sticker over a price that is no offer of the week: what the loyalty scheme sells. */
  notAnOffer?: RegExp;
  /**
   * The footnote that names the regular price of an offer whose tile prints the app price
   * only: "Preis ohne App: Nutella: 3,99".
   */
  appNote?: RegExp;
  /** Lines of text may be this wide, and names this long, where the defaults are too tight. */
  maxLine?: number;
  maxName?: number;
  /** The leaflet prints no price for holders of the PAYBACK card: "mit" is a word of a name. */
  noPaybackPrice?: boolean;
  /**
   * What the leaflet's template left in the file without showing it: such text, every second
   * copy of a text on one spot, and a price of zero under another price.
   */
  placeholders?: RegExp;
  /** Stickers in the name's font that are not a product. */
  labels: RegExp;
  unit: RegExp;
  section?: RegExp;
  /**
   * What is not sold in the stores: a page with `page` as a headline or `section` as its
   * heading is left out, and so is the offer next to a `sticker` on any other page. A price
   * with `travel` words near it is a trip of the travel agency, on whatever page.
   */
  online?: { page: RegExp; section: RegExp; sticker: RegExp; travel: RegExp };
  /**
   * The sticker of the bonus programme: the `label` under the `amount`. With `sign`, a sign
   * right of the amount ("€", "%") belongs to it; without, `unit` names what is counted. The
   * sticker sits in the top left "corner" of its tile, or "above" its offer's price. `banner`:
   * words of the round banner that carries the sticker beside a large tile's price instead.
   */
  bonus?: {
    label: RegExp;
    amount: RegExp;
    sign?: RegExp;
    unit?: string;
    place: "corner" | "above";
    banner?: RegExp;
  };
  /** Validity printed in the leaflet: the whole leaflet (`first`) or page by page. */
  validity: (text: string) => Validity | undefined;
  validityPerPage: boolean;
}

const QUANTITY =
  "(?:\\d+ x )*(?:ca\\. )?\\d[\\d.,]*(?: ?– ?\\d[\\d.,]*)? ?(?:g|kg|ml|cl|l|Liter|Stück|St\\.|m|Blatt|Rollen|Tabs|WL)\\b";

/**
 * Headers of Netto's pages that show no offers of the week: the regular assortment ("Dauerhaft
 * im Sortiment", "Dauerhaft im Dezember"), and the shelves that change weekly or stand at the
 * checkout, which the leaflet shows without a date. A header is a line of its own; "dauerhaft
 * gesenkt" in a slogan is not one.
 */
const REGULAR_PAGE = /^(?:Dauerhaft\b|Jede Woche neu entdecken|im Kassenbereich entdecken)/m;

// "160-175 g": ranges with a hyphen too
const EDEKA_UNIT = new RegExp(`(?<![\\d.-]|\\d,)${QUANTITY.replace("– ?", "[–-] ?")}`, "i");

/** "Gültig KW51 • 14.12.–19.12.2026", "gültig vom 14.12. bis 19.12.2026": the leaflet's week. */
function week(text: string): Validity | undefined {
  const m =
    /gültig (?:KW ?\d+ • |vom )(\d\d?)\.(\d\d?)\.\s*(?:–|bis)\s*(\d\d?)\.(\d\d?)\.(\d{4})/i.exec(
      text,
    );
  if (!m) return undefined;
  const [, d1 = "", m1 = "", d2 = "", m2 = "", year = ""] = m;
  const iso = (day: string, month: string, y: string): IsoDate =>
    `${y}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  const to = iso(d2, m2, year);
  const from = iso(d1, m1, year);
  // A week over New Year starts in the year before.
  return { from: from > to ? iso(d1, m1, String(Number(year) - 1)) : from, to };
}

const PROFILES: Record<Retailer, Profile> = {
  rewe: {
    fonts: /REWE(?:Preisschrift|Mato)/,
    priceFont: /Preisschrift/,
    heroSize: 50,
    words: /\brewe\.de\b/i,
    isName: (line) => /Black|Bold/.test(line.font),
    labels: /^(?:Aktion|Knaller|Neu|Vegan|Tiefpreis)$/i,
    unit: /\bje (?:[^,()]|(?<=\d),(?=\d))+/,
    bonus: {
      label: /^Bonus$/,
      amount: /^\d{1,3}(?:,\d\d)?$/,
      sign: /^[€%]$/,
      place: "corner",
      banner: /^(?:sammeln|REWE App)$/,
    },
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
    // Captions and notes are set in the name's font, but smaller.
    isName: (line) => line.font.includes("Frankfurter") && line.size >= 8.5,
    labels:
      /^(?:SPAREN|Dauertiefpreis|(?:auch|nur) online|auch|nur|online|ab|je|Aktion|PROTEIN|unverpackt|pro (?:100 ?g|kg)|bis zu|mit|ohne PAYBACK|max\. Abgabemenge.*|UVP)$/i,
    unit: new RegExp(`(?:^| )(${QUANTITY}[^()]*)`),
    section: /<<page-section>>(.+?)<<\/>>/,
    // "20" over "Extra°Punkte"; coupons ("44FACH °P auf …") are for whole groups of goods.
    bonus: {
      label: /^Extra°Punkte$/,
      amount: /^(?:\d{1,4}|\d{1,3}\.\d{3})$/,
      unit: "Punkte",
      place: "above",
    },
    online: {
      page: /^netto-(?:online|reisen)\.de$/,
      section: /^(?:Online|Reise)$/,
      // "Online-Kracher", in one line or two; "auch online" marks what the stores sell too.
      sticker: /^online-(?:kracher)?$/i,
      travel: /\bReisecode\b|netto-reisen\.de|Hotelgutschein|^Gesamtpreis für$/,
    },
    validity: (text) => {
      if (REGULAR_PAGE.test(text)) return "permanent";
      const iso = (day: string, month: string, year: string): IsoDate =>
        `${year.length === 2 ? `20${year}` : year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
      // "Montag 07.12. – Samstag 12.12.26"
      const range = /(\d\d?)\.(\d\d?)\. ?– ?\p{L}+,? (\d\d?)\.(\d\d?)\.(\d{4}|\d\d)\b/u.exec(text);
      if (range) {
        const [, d1 = "", m1 = "", d2 = "", m2 = "", year = ""] = range;
        const to = iso(d2, m2, year);
        const from = iso(d1, m1, year);
        // A week over New Year starts in the year before.
        return { from: from > to ? iso(d1, m1, String(Number(to.slice(0, 4)) - 1)) : from, to };
      }
      // "Dienstag, 08.12.2026", "Freitag 11.12.26", "ab Samstag, 05.12.26"
      const day =
        /(ab )?(?:Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag),? (\d\d?)\.(\d\d?)\.(\d{4}|\d\d)\b/.exec(
          text,
        );
      if (!day) return undefined;
      const from = iso(day[2] ?? "", day[3] ?? "", day[4] ?? "");
      return day[1] ? { from } : { from, to: from };
    },
    validityPerPage: true,
  },
  edeka: {
    fonts: /EDEKA(?:Head|Text)/,
    priceFont: /EDEKAHead/,
    prevailing: true,
    words: /\bedeka\.de\b/i,
    isName: (line) => line.parts.some((part) => part.font.includes("Bold")),
    namePart: (font) => font.includes("Bold"),
    scale: 3,
    textFont: /EDEKAText/,
    anyAlignment: true,
    appAbove: /^APP-PREIS$/,
    noPaybackPrice: true,
    pack: { label: /^(\d{1,2})(?: STÜCK|ER-KARTON)/, each: /^EINZELPREIS$/ },
    notAnOffer: /^Mit \d+ Treuepunkten$/,
    appNote: /Preis ohne App: (.+)$/,
    maxLine: 340,
    maxName: 120,
    placeholders: /^(?:0\.00|-xx%\*?|\(1 kg\/L = xxx\))$/,
    labels: /^(?:Aktion|Tipp|XXL|Bio|Neu|UVP)$/i,
    unit: EDEKA_UNIT,
    validity: week,
    validityPerPage: false,
  },
};

/**
 * Chains of a retailer's group with a leaflet of their own design. Each is read with a profile
 * of its own and kept as a leaflet of the retailer.
 */
const CHAINS: Partial<Record<Retailer, Profile[]>> = {
  edeka: [
    {
      chain: "Scheck-in Center",
      fonts: /AmericanTypewriter/,
      priceFont: /AmericanTypewriter.*BdCnd/,
      words: /\bscheck-in-center\.de\b/i,
      isName: (line) => line.parts.some((part) => part.font.endsWith("-Bold")),
      namePart: (font) => font.endsWith("-Bold"),
      scale: 3,
      textFont: /AmericanTypewriter/,
      anyAlignment: true,
      // The sticker's own words ("APP-PREIS") are mostly drawn, not set.
      appAbove: /^(?:APP ?- ?PREIS|\d+[.,](?:\d\d|[–-]) € sparen|(?:MIND\. ?)?-\d+ ?%)$/,
      appStacked: true,
      oneLine: true,
      stickerSize: 7.5,
      minOldPrice: 4.5,
      wordGap: 0.05,
      days: {
        from: /^AB (MONTAG|DIENSTAG|MITTWOCH|DONNERSTAG|FREITAG|SAMSTAG)$/,
        only: /^NUR AM$/,
        weekday: /^(MONTAG|DIENSTAG|MITTWOCH|DONNERSTAG|FREITAG|SAMSTAG)$/,
      },
      nameTrim: /^Da gibt es (?:in unserem Backshop )?| für nur$/g,
      pack: { label: /^(\d{1,2})(?: STÜCK|ER-KARTON)/, each: /^EINZELPREIS$/ },
      noPaybackPrice: true,
      maxLine: 340,
      maxName: 120,
      appNote: /Preis ohne App: (.+)$/,
      placeholders: /^(?:Oberzeile|Unterzeile|Grundpreis|UnterzeileGrundpreis)$/,
      labels: /^(?:Aktion|Tipp|Neu|UVP|(?:MIND\. ?)?-\d+ ?%)$/i,
      unit: EDEKA_UNIT,
      validity: week,
      validityPerPage: false,
    },
    {
      chain: "CAP-Markt",
      fonts: /Interstate/,
      priceFont: /Interstate-Bold/,
      words: /\bcap-markt\.de\b/i,
      // The stores' addresses are set in bold too, but small.
      isName: (line) => line.font.includes("Bold") && line.size >= 12,
      maxText: 14.5,
      priceComma: true,
      bareBase: /^1 ?(kg|l|WL|Stück) = (\d+,\d\d(?: ?[–-] ?\d+,\d\d)?) ?€$/i,
      noPaybackPrice: true,
      labels: /^(?:Aktion|Tipp|Neu|UVP)$/i,
      // "500g Packung", "24-56 Stück Packung"
      unit: new RegExp(`${EDEKA_UNIT.source}(?: (?!oder\\b)\\p{L}+)?`, "iu"),
      validity: week,
      validityPerPage: false,
    },
  ],
};

function shift(iso: IsoDate, days: number): IsoDate {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The chains of the retailer's group whose leaflets are read too, by name. */
export function chainsOf(retailer: Retailer): string[] {
  return (CHAINS[retailer] ?? []).flatMap((profile) => profile.chain ?? []);
}

/** How much of the leaflet's text each layout of a retailer could have set. */
function layouts(
  pages: readonly LeafletPage[],
  retailer: Retailer,
): { profile: Profile; count: number }[] {
  const items = pages.flatMap((page) => page.items);
  const count = (fonts: RegExp): number => items.filter((item) => fonts.test(item.font)).length;
  const main = PROFILES[retailer];
  const own = count(main.fonts);
  return [
    { profile: main, count: main.prevailing && own * 2 < items.length ? 0 : own },
    ...(CHAINS[retailer] ?? []).map((profile) => ({
      profile,
      count: items.some((item) => profile.words.test(item.text)) ? count(profile.fonts) : 0,
    })),
  ];
}

/** The layout the leaflet is read with: the retailer's own, or that of one of its chains. */
function profileOf(pages: readonly LeafletPage[], retailer: Retailer): Profile {
  const best = layouts(pages, retailer).sort((a, b) => b.count - a.count)[0];
  return best && best.count > 0 ? best.profile : PROFILES[retailer];
}

/** Whose leaflet this is; undefined when it looks like none of them. */
export function detectRetailer(pages: readonly LeafletPage[]): Retailer | undefined {
  const score = (count: (retailer: Retailer) => number): Retailer | undefined => {
    const counts = RETAILERS.map((retailer) => ({ retailer, count: count(retailer) })).sort(
      (a, b) => b.count - a.count,
    );
    const [best, next] = counts;
    return best && best.count > 0 && best.count > (next?.count ?? 0) ? best.retailer : undefined;
  };
  const byFonts = score((retailer) =>
    Math.max(...layouts(pages, retailer).map((layout) => layout.count)),
  );
  if (byFonts) return byFonts;
  // A leaflet of another design that prints the retailer's fonts is none of this retailer's.
  const printed = (fonts: RegExp): boolean =>
    pages.some((page) => page.items.some((item) => fonts.test(item.font)));
  if (RETAILERS.some((r) => PROFILES[r].prevailing && printed(PROFILES[r].fonts))) return undefined;
  return score((retailer) =>
    pages.reduce(
      (sum, page) => sum + page.items.filter((i) => PROFILES[retailer].words.test(i.text)).length,
      0,
    ),
  );
}

// --- prices ---

const MAX_TEXT_SIZE = 10;
const MIN_PRICE_SIZE = 18;
// A price set in one piece is rare; former prices on posters are set in one piece and large.
const MIN_WHOLE_PRICE_SIZE = 20;
const MAX_PRICE = 10000;
const HEADER_SIZE = 12;
const HEADLINE_SIZE = 15; // the shop's address as a page's headline; stickers print it smaller
const TRAVEL_REACH = 250; // how far from a trip's price its booking code may stand
const ONLINE_REACH = 300; // an "online only" banner may stand this far above its offer's text
const BONUS_LABEL_SIZE = 15; // the sticker's word is small; the programme's adverts print it large
const BONUS_DROP = 300; // how far under its sticker the text of a tall tile may end up
const BONUS_LEFT = 45; // the sticker sits in the tile's corner, a little right of the text's edge,
const BONUS_RIGHT = 130; // … or left of a text that stands beside the picture
const BONUS_BANNER_REACH = 260; // how far right of a banner its tile's text and price may start
const BONUS_OVER_PRICE = 100; // how far over text and price a sticker above the price may sit
const BONUS_SLACK = 15; // … and how far beside them

const EUROS = /^(?:\d{1,4}|\d{1,3}\.\d{3})\.$/; // "3.", "1299.", "1.499."

interface Price {
  text: string;
  x: number;
  y: number;
  right: number;
  size: number;
  old?: string;
  /** The price for app users printed next to this one. */
  app?: string;
  /** The price for holders of the PAYBACK card printed next to this one. */
  payback?: string;
  /** The price for app users of a tile without a regular price: that one is in a footnote. */
  appOnly?: boolean;
  /**
   * Leaflets print two prices on the same spot where only one shows (one for each of two
   * versions of the page). Every reading is kept until the base price tells which is right.
   */
  choices?: string[];
}

const SAVING = /^sparen$/i;

/**
 * Whether a number set like a price says how much is saved: "2.50" over "SPAREN" on a sticker,
 * or "12.– sparen" in a headline.
 */
function isSaving(
  items: readonly Fragment[],
  at: { x: number; y: number; right: number; size: number },
): boolean {
  return items.some(
    (item) =>
      SAVING.test(item.text) &&
      // right after the number on its line …
      ((item.x >= at.right - 2 &&
        item.x - at.right <= at.size * 1.5 &&
        Math.abs(item.y - at.y) <= at.size * 0.5) ||
        // … or right under it
        (item.y < at.y &&
          at.y - item.y <= at.size * 1.2 &&
          item.x < at.right &&
          item.x + item.width > at.x)),
  );
}

function findPrices(
  items: readonly Fragment[],
  used: Set<Fragment>,
  font: RegExp | undefined,
  comma = false,
): Price[] {
  const prices: Price[] = [];
  const large = items.filter(
    (item) => item.size >= MIN_PRICE_SIZE && (!font || font.test(item.font)),
  );
  for (const euros of large) {
    if (used.has(euros)) continue;
    const printed = comma ? /^\d{1,3},\d\d$/ : /^\d{1,3}\.\d\d$/;
    // Where every price is set in one piece, the size of a price is that of the leaflet's.
    if (printed.test(euros.text) && (comma || euros.size >= MIN_WHOLE_PRICE_SIZE)) {
      used.add(euros);
      const whole = { ...euros, text: euros.text.replace(",", "."), right: euros.x + euros.width };
      if (!isSaving(items, whole)) prices.push(whole);
      continue;
    }
    if (!EUROS.test(euros.text)) continue;
    // A whole number of euros has a dash for cents ("1.–"), set over the end of the euros.
    const dash = items.find(
      (c) =>
        !used.has(c) &&
        /^[–-]$/.test(c.text) &&
        c.size >= euros.size * 0.5 &&
        c.x > euros.x &&
        c.x - (euros.x + euros.width) <= euros.size * 0.4 &&
        Math.abs(c.y - euros.y) <= euros.size * 0.5,
    );
    if (dash) {
      used.add(euros).add(dash);
      const whole = {
        text: `${euros.text.replace(/\./g, "")}.00`,
        x: euros.x,
        y: euros.y,
        right: Math.max(euros.x + euros.width, dash.x + dash.width),
        size: euros.size,
      };
      if (!isSaving(items, whole)) prices.push(whole);
      continue;
    }
    if (!/^\d{1,3}\.$/.test(euros.text)) continue;
    // The cents: smaller, right after the euros, on the same or a raised baseline.
    const cents = items
      .filter(
        (c) =>
          !used.has(c) &&
          /^\d\d$/.test(c.text) &&
          c.size >= euros.size * 0.5 &&
          c.size <= euros.size * 0.8 &&
          c.x > euros.x &&
          c.x - (euros.x + euros.width) <= euros.size * 0.4 &&
          c.y - euros.y >= -1 &&
          c.y - euros.y <= euros.size * 0.5,
      )
      .sort((a, b) => a.x - b.x);
    const first = cents[0];
    if (!first) continue;
    // Other euros on the same spot, and the cents on the spot of the first cents.
    const twins = large.filter(
      (other) =>
        !used.has(other) &&
        /^\d{1,3}\.$/.test(other.text) &&
        other.size === euros.size &&
        Math.abs(other.x - euros.x) < 4 &&
        Math.abs(other.y - euros.y) < 2,
    );
    const twinCents = cents.filter(
      (c) => Math.abs(c.x - first.x) < 4 && Math.abs(c.y - first.y) < 2,
    );
    for (const item of [...twins, ...twinCents]) used.add(item);
    const price: Price = {
      text: euros.text + first.text,
      x: euros.x,
      y: euros.y,
      right: first.x + first.width,
      size: euros.size,
    };
    if (twins.length > 1 || twinCents.length > 1) {
      price.choices = [...new Set(twins.flatMap((e) => twinCents.map((c) => e.text + c.text)))];
    }
    prices.push(price);
  }
  return prices;
}

/** A former price: a smaller number near the price that is higher than it. */
function findOldPrices(
  prices: Price[],
  items: readonly Fragment[],
  used: Set<Fragment>,
  minSize = 6,
): void {
  const candidates = items.flatMap((item) => {
    const m = /^(?:statt |UVP )?(\d{1,3}\.\d\d)$/.exec(item.text);
    return m?.[1] && !used.has(item) && item.size >= minSize ? [{ item, value: m[1] }] : [];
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

const APP_LABEL = /^\+ ?APP$/i;
const WITH_PAYBACK = /^mit(?: PAYBACK)?$/;
const WITHOUT_PAYBACK = /^ohne PAYBACK$/;
const WITHOUT_APP = /^Preis ohne App:? ?(\d{1,3}\.\d\d)$/;

/** Whether a sticker with this text stands right above the price. */
function hasSticker(price: Price, items: readonly Fragment[], text: RegExp): boolean {
  return items.some(
    (item) =>
      text.test(item.text) &&
      Math.abs(item.x - price.x) < price.size * 1.5 &&
      item.y > price.y &&
      item.y - price.y < price.size * 2,
  );
}

const TIER_FROM = /^ab (\d{1,2})$/; // "ab 2" over "Dosen je"
const TIER_EACH = /^(\p{L}+) je$/u;
const SINGLE_PRICE = /^(?:Einzelpreis|Preis bei Einzelkauf):? ?(\d{1,3}[.,]\d\d)\b/;

/**
 * Whether the price applies from a number of pieces on ("ab 2 Dosen je 0.69"): the offer's
 * price is the one for a single piece.
 */
function isTier(price: Price, items: readonly Fragment[], pack?: RegExp): boolean {
  return (
    (hasSticker(price, items, TIER_FROM) && hasSticker(price, items, TIER_EACH)) ||
    (pack !== undefined && hasSticker(price, items, pack))
  );
}

/** What the sticker over a price for several pieces says. */
function tierOf(price: Price, items: readonly Fragment[], pack?: RegExp): Tier | undefined {
  const over = (text: RegExp): string | undefined =>
    items
      .filter(
        (item) =>
          text.test(item.text) &&
          Math.abs(item.x - price.x) < price.size * 1.5 &&
          item.y > price.y &&
          item.y - price.y < price.size * 2,
      )
      .map((item) => text.exec(item.text)?.[1])
      .find((found) => found !== undefined);
  // A price for a pack of several: each piece costs its share.
  const pieces = pack ? Number(over(pack)) : NaN;
  if (pieces >= 2 && !price.choices) {
    return { from: pieces, unit: "Stück", price: (Number(price.text) / pieces).toFixed(2) };
  }
  const from = Number(over(TIER_FROM));
  const unit = over(TIER_EACH);
  if (!(from >= 2) || !unit || price.choices) return undefined;
  const tier: Tier = { from, unit, price: price.text };
  if (price.app && Number(price.app) < Number(price.text)) tier.appPrice = price.app;
  return tier;
}

const PER_AMOUNT = /\bpro (100 ?g|kg)\b/;

/**
 * The amount a price is for where a sticker over it says so: "pro kg", "pro 100 g". The pack
 * sizes in the text are then examples ("z. B. 4 kg"), not what the price buys.
 */
function perAmount(price: Price, items: readonly Fragment[]): string | undefined {
  const sticker = items
    .filter(
      (item) =>
        item.size > MAX_TEXT_SIZE &&
        item.size < price.size * 0.5 &&
        Math.abs(item.x - price.x) < price.size * 1.5 &&
        item.y > price.y &&
        item.y - price.y < price.size * 2,
    )
    .sort((a, b) => Math.round(b.y) - Math.round(a.y) || a.x - b.x)
    .map((item) => item.text)
    .join(" ");
  const amount = PER_AMOUNT.exec(sticker)?.[1];
  return amount === undefined ? undefined : amount === "kg" ? "kg" : "100 g";
}

/**
 * Takes the second prices of offers out of `prices` and notes each at the regular price of its
 * offer: the price under an "+APP" sticker at the regular price left of it, the price "mit
 * PAYBACK" at the price "ohne PAYBACK" next to it. A second price whose regular price is not
 * found is returned in `orphans`: it must not pass for the price of the offer.
 */
function takeSecondPrices(
  prices: Price[],
  items: readonly Fragment[],
  appAbove?: RegExp,
  payback = true,
  stacked = false,
  pack?: RegExp,
): { regular: Price[]; orphans: Price[] } {
  const reach = stacked ? 1.6 : 2.5;
  const under = (price: Price, app: Price): boolean =>
    price !== app &&
    price.y < app.y &&
    app.y - price.y < app.size * reach &&
    Math.abs(price.x - app.x) < app.size;
  const isApp = (price: Price): boolean =>
    hasSticker(price, items, APP_LABEL) ||
    (appAbove !== undefined &&
      hasSticker(price, items, appAbove) &&
      // A price for several pieces carries the sticker too, and is none for app users.
      !(pack !== undefined && hasSticker(price, items, pack)) &&
      (!stacked || prices.some((other) => under(other, price))));
  const isPayback = (price: Price): boolean =>
    payback &&
    !isApp(price) &&
    hasSticker(price, items, WITH_PAYBACK) &&
    !hasSticker(price, items, WITHOUT_PAYBACK);
  const regular = prices.filter((price) => !isApp(price) && !isPayback(price));
  const orphans: Price[] = [];
  for (const app of prices.filter(isApp)) {
    const owner = regular
      .filter(
        (price) =>
          price.app === undefined &&
          (appAbove
            ? // the regular price stands right under the app price
              under(price, app)
            : price.x < app.x &&
              app.x - price.right < app.size * 2 &&
              Math.abs(app.y - price.y) < app.size * 1.5),
      )
      .sort((a, b) => (appAbove ? b.y - a.y : b.x - a.x))[0];
    if (owner && !app.choices) owner.app = app.text;
    else orphans.push(app);
  }
  for (const payback of prices.filter(isPayback)) {
    const owner = regular
      .filter(
        (price) =>
          price.payback === undefined &&
          hasSticker(price, items, WITHOUT_PAYBACK) &&
          Math.hypot(price.x - payback.x, price.y - payback.y) < payback.size * 4,
      )
      .sort(
        (a, b) =>
          Math.hypot(a.x - payback.x, a.y - payback.y) -
          Math.hypot(b.x - payback.x, b.y - payback.y),
      )[0];
    if (owner && !payback.choices) {
      owner.payback = payback.text;
      // The two prices fill the tile's price corner together, the regular one often on top:
      // the offer's text is found from the corner, not from the smaller price alone.
      owner.right = Math.max(owner.right, payback.right);
      owner.x = Math.min(owner.x, payback.x);
      owner.y = Math.min(owner.y, payback.y);
      owner.size = Math.max(owner.size, payback.size);
    } else {
      orphans.push(payback);
    }
  }
  return { regular, orphans };
}

/**
 * A former price set like a price: smaller and higher than the price, right before it on the
 * same baseline or right over it (REWE crosses it out with a stroke that is not text). It
 * becomes the former price of that price.
 */
function takeFormerPrices(prices: Price[]): Price[] {
  const former = new Set<Price>();
  for (const price of prices) {
    const before = prices.find(
      (other) =>
        other !== price &&
        !other.choices &&
        other.size <= price.size * 0.75 &&
        Number(other.text) > Number(price.text) &&
        ((other.x < price.x &&
          price.x - other.right > -2 &&
          price.x - other.right <= price.size * 1.2 &&
          Math.abs(other.y - price.y) < price.size * 0.3) ||
          // over the price: its baseline above the price's top, the two in one column
          (other.y >= price.y + price.size * 0.9 &&
            other.y - price.y <= price.size * 1.8 &&
            other.x < price.right &&
            other.right > price.x)),
    );
    if (!before || price.old !== undefined) continue;
    price.old = before.text;
    former.add(before);
  }
  return prices.filter((price) => !former.has(price));
}

// --- text ---

const MIN_TEXT_SIZE = 5.5;
const MAX_LINE_WIDTH = 250; // longer lines are footnotes and legal text
const ALIGNED = 2; // lines of one text start, end or centre within this of each other

interface Line {
  x: number;
  y: number;
  right: number;
  size: number;
  font: string;
  text: string;
  /** The pieces the line was joined from, each with the space before it. */
  parts: { font: string; text: string }[];
}

interface Block {
  x: number;
  right: number;
  top: number;
  bottom: number;
  lines: Line[];
}

function toLines(items: readonly Fragment[], wordGap = 0.2): Line[] {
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
      const text = (gap > item.size * wordGap ? " " : "") + item.text;
      last.text += text;
      last.right = item.x + item.width;
      last.parts.push({ font: item.font, text });
    } else {
      lines.push({
        ...item,
        right: item.x + item.width,
        parts: [{ font: item.font, text: item.text }],
      });
    }
  }
  return lines;
}

/**
 * Blocks of lines that stand flush left, flush right or centred: a line joins the block above
 * it when it keeps the alignment the block's lines have shown so far.
 */
function toAlignedBlocks(lines: readonly Line[]): Block[] {
  type Alignment = "left" | "right" | "centre";
  // A reference mark before the first word hangs left of the text's edge.
  const at = (line: Line, alignment: Alignment): number =>
    alignment === "left"
      ? line.x + (HANGING_MARK.test(line.text) ? line.size * 0.25 : 0)
      : alignment === "right"
        ? line.right
        : (line.x + line.right) / 2;
  const blocks: (Block & { alignments: Alignment[] })[] = [];
  for (const line of [...lines].sort((a, b) => b.y - a.y || a.x - b.x)) {
    let joined = false;
    for (const block of blocks) {
      const last = block.lines.at(-1);
      const gap = block.bottom - line.y;
      if (!last || gap <= 0 || gap > line.size * 1.6) continue;
      const kept = block.alignments.filter(
        (alignment) => Math.abs(at(last, alignment) - at(line, alignment)) < ALIGNED,
      );
      if (kept.length === 0) continue;
      block.alignments = kept;
      block.lines.push(line);
      block.bottom = line.y;
      block.x = Math.min(block.x, line.x);
      block.right = Math.max(block.right, line.right);
      joined = true;
      break;
    }
    if (!joined) {
      blocks.push({
        x: line.x,
        right: line.right,
        top: line.y + line.size,
        bottom: line.y,
        lines: [line],
        alignments: ["left", "right", "centre"],
      });
    }
  }
  return blocks;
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
const MARKS = /[¹²³⁴-⁹]/g; // reference marks at a name
const HANGING_MARK = /^[¹²³⁴-⁹]/;
const LINK = /^(?:oder|und|auch|mit|ohne|in|&)$/;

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
    .replace(/ ,/g, ",")
    .replace(/,+/g, ",");
  return clean || undefined;
}

// --- price check ---

const AMOUNT = /((?:\d+ x )*)(\d+(?:[.,]\d+)?)[ -]?(kg|g|ml|cl|l|Liter)\b/gi;
const PER = /\(1 (kg|l) = (\d+[.,]\d\d)\)|\((\d+\.(?:\d\d|-|–)) \/ (kg|l)\)/gi;
const IN_BASE_UNITS: Record<string, [factor: number, of: "kg" | "l"]> = {
  kg: [1, "kg"],
  g: [0.001, "kg"],
  l: [1, "l"],
  liter: [1, "l"],
  ml: [0.001, "l"],
  cl: [0.01, "l"],
};

/**
 * Whether one of the pack sizes in `text` times one of its base prices gives `price`. Undefined
 * when the text does not have both for the same measure.
 */
export function checkPrice(price: string, text: string): boolean | undefined {
  const bases: { per: "kg" | "l"; value: number }[] = [];
  for (const m of text.matchAll(PER)) {
    const per = (m[1] ?? m[4] ?? "").toLowerCase() as "kg" | "l";
    bases.push({
      per,
      value: Number((m[2] ?? m[3] ?? "").replace(/[-–]/, "00").replace(",", ".")),
    });
  }
  // Base prices contain amounts themselves ("1 kg = …"): only the text around them counts.
  let comparable = false;
  for (const m of text.replace(PER, " ").matchAll(AMOUNT)) {
    const [factor, of] = IN_BASE_UNITS[(m[3] ?? "").toLowerCase()] ?? [0, "kg"];
    const packs = [...(m[1] ?? "").matchAll(/(\d+) x/g)].reduce((n, k) => n * Number(k[1]), 1);
    const amount = packs * Number((m[2] ?? "").replace(",", ".")) * factor;
    for (const base of bases) {
      if (base.per !== of || !(amount > 0)) continue;
      comparable = true;
      const expected = amount * base.value;
      // The base price is rounded to the cent: half a cent for every kilogram or litre.
      const slack = Math.max(0.02, expected * 0.012, amount * 0.005 + 0.011);
      if (Math.abs(expected - Number(price)) <= slack) return true;
    }
  }
  return comparable ? false : undefined;
}

// --- pairing ---

const MAX_DISTANCE = 75;
const ORDINARY_PRICE = 40; // the size of the price of an ordinary tile
const POSTER_PRICE_SIZE = 60;
const POSTER_TEXT_SIZE = 20;
const POSTER_LINE_WIDTH = 330;
const MAX_NAME = 90; // longer bold text is a notice, not a product

const COLUMN_WIDTH = 100; // a price belongs to the text left of it, however short its lines are
const OVERHANG = 15; // a price below its text may start a little left of it
const HERO_GAP = 0.5;
const HERO_REACH = 20;
const ABOVE_PENALTY = 2.5;
const BELOW = 0.6;
const UNDERHANG = 45;
const CORNER_DROP = 60; // how far under its text a price in the picture's corner may stand
const CORNER_REACH = 70; // … and how far left of it
const TALL_DROP = 260; // how far under its text the price of a tall tile may stand,
const TALL_REACH = 150; // … and how far right of it
const SIDEWAYS = 0.35; // tiles are wide: a gap to the right counts less than one downwards

/**
 * How far a price is from a text block; Infinity where it cannot be the block's price. The
 * price stands right of its text or below it, never left of it or above it: the text of the
 * next offer is often nearer than the price's own.
 */
function distance(price: Price, block: Block, heroSize = Infinity): number {
  const hero = price.size >= heroSize;
  // Prices are set flush right, so a price of many digits reaches left of the text above it:
  // its middle tells better than its left edge whether it stands under the text or left of it.
  // Only a price that is clearly below the text may stand further left: a second price takes
  // the place on the right.
  const under = price.y + price.size < block.bottom;
  if (hero && price.y > block.top) {
    // The text under a hero price may start anywhere below it, but not right of it.
    if (block.x > price.right + HERO_REACH) return Infinity;
  } else if ((price.x + price.right) / 2 < block.x - (under ? UNDERHANG : 0)) {
    return Infinity;
  }
  const dx = Math.max(price.x - Math.max(block.right, block.x + COLUMN_WIDTH), 0);
  // The picture of a tall tile stands between the text and the price below it.
  const below = Math.max(block.bottom - (price.y + price.size * 0.7), 0) * BELOW;
  // A hero price stands above the picture and the picture above the text. Any other price
  // above a text is most likely the price of the offer above: only right over the text may it
  // be the text's own.
  const above = Math.max(price.y - block.top, 0) * (hero ? HERO_GAP : ABOVE_PENALTY);
  return Math.hypot(dx * SIDEWAYS, below + above);
}

/** The gap between two boxes; 0 when they touch or overlap. */
function boxGap(a: Box, b: Box): number {
  const dx = Math.max(a.x - (b.x + b.width), b.x - (a.x + a.width), 0);
  const dy = Math.max(a.y - (b.y + b.height), b.y - (a.y + a.height), 0);
  return Math.hypot(dx, dy);
}

/** Whether the text of another offer stands between a text block and a price right of it. */
function separated(price: Price, block: Block, blocks: readonly Block[]): boolean {
  return blocks.some(
    (other) =>
      other !== block &&
      other.x > block.x + OVERHANG &&
      other.x < price.x - OVERHANG &&
      other.bottom < price.y + price.size &&
      other.top > price.y,
  );
}

/**
 * Pairs rows and columns one to one: as many pairs as possible with a cost of `limit` at most,
 * and among those the pairs with the lowest total cost (Hungarian algorithm). Taking the nearest
 * pair first leaves offers over: a price that is nearest to its neighbour's text takes it away.
 */
export function assign(
  costs: readonly (readonly number[])[],
  limit: number,
): { p: number; b: number }[] {
  const rows = costs.length;
  const cols = costs[0]?.length ?? 0;
  const n = Math.max(rows, cols);
  if (rows === 0 || cols === 0) return [];
  const FORBIDDEN = (limit + 1) * (n + 1); // dearer than any set of allowed pairs
  const cost = (i: number, j: number): number => {
    const value = costs[i]?.[j];
    return value !== undefined && value <= limit ? value : FORBIDDEN;
  };
  // Potentials `u`, `v` and the row matched to each column; index 0 is a sentinel.
  const u = new Array<number>(n + 1).fill(0);
  const v = new Array<number>(n + 1).fill(0);
  const rowOf = new Array<number>(n + 1).fill(0);
  const way = new Array<number>(n + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    rowOf[0] = i;
    let j0 = 0;
    const min = new Array<number>(n + 1).fill(Infinity);
    const done = new Array<boolean>(n + 1).fill(false);
    do {
      done[j0] = true;
      const i0 = rowOf[j0] ?? 0;
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= n; j++) {
        if (done[j]) continue;
        const reduced = cost(i0 - 1, j - 1) - (u[i0] ?? 0) - (v[j] ?? 0);
        if (reduced < (min[j] ?? Infinity)) {
          min[j] = reduced;
          way[j] = j0;
        }
        if ((min[j] ?? Infinity) < delta) {
          delta = min[j] ?? Infinity;
          j1 = j;
        }
      }
      for (let j = 0; j <= n; j++) {
        if (done[j]) {
          u[rowOf[j] ?? 0] = (u[rowOf[j] ?? 0] ?? 0) + delta;
          v[j] = (v[j] ?? 0) - delta;
        } else {
          min[j] = (min[j] ?? Infinity) - delta;
        }
      }
      j0 = j1;
    } while (rowOf[j0] !== 0);
    do {
      const j1 = way[j0] ?? 0;
      rowOf[j0] = rowOf[j1] ?? 0;
      j0 = j1;
    } while (j0 !== 0);
  }
  const pairs: { p: number; b: number }[] = [];
  for (let j = 1; j <= n; j++) {
    const i = (rowOf[j] ?? 0) - 1;
    const value = costs[i]?.[j - 1];
    if (value !== undefined && value <= limit) pairs.push({ p: i, b: j - 1 });
  }
  return pairs.sort((a, b) => a.p - b.p);
}

// --- tables ---

const TABLE_TEXT_SIZE = 10; // tables are set smaller than this
const COLUMN_SLACK = 9; // a cell starts this close to the start of its column's heading
const TABLE_REACH = 110; // how far left of its heading a centred cell may start
const TABLE_ROW_GAP = 3.5; // rows follow the header and each other within so many text sizes
const GROUP_PRICE = /^je (\d{1,3})\.$/; // "je 3." of the heading "Alles für je 3.–"
const AMOUNT_CELL = /^(\d{1,4}\.\d\d|\d{1,4}\.[–-])$/;

interface TableRow {
  /** The article, lines joined. */
  text: string;
  price: string;
  old?: string;
  box: Box;
  /** Whether the table lists the articles of a tile ("Artikel | Preis") or stands alone. */
  variant: boolean;
}

/**
 * The rows of the tables on a page; their fragments are added to `used`. Three kinds occur:
 * "Nr. | Artikel | Rabatt | UVP | Preis" with a price in every row, "Nr. | Artikel" under a
 * heading that names one price for all rows ("Alles für je 3.–"), and "Artikel | Preis" with
 * the sizes of one tile's product.
 */
function tableRows(items: readonly Fragment[], used: Set<Fragment>, labels: RegExp): TableRow[] {
  const rows: TableRow[] = [];
  const cell = (item: Fragment, header: Fragment): boolean =>
    item.font === header.font && Math.abs(item.size - header.size) < 0.4;
  const inColumn = (item: Fragment, head: Fragment | undefined): boolean =>
    head !== undefined && Math.abs(item.x - head.x) < COLUMN_SLACK;
  const euros = (text: string): string => text.replace(/\.[–-]$/, ".00");

  for (const header of items) {
    if (header.text !== "Artikel" || header.size > TABLE_TEXT_SIZE || used.has(header)) continue;
    // Tables stand side by side: the headings on this line are split where a new table starts.
    const line = items
      .filter((item) => cell(item, header) && Math.abs(item.y - header.y) < 1.5 && !used.has(item))
      .sort((p1, p2) => p1.x - p2.x);
    const tables: Fragment[][] = [];
    for (const item of line) {
      const current = tables.at(-1);
      const starts =
        item.text === "Nr." ||
        (item.text === "Artikel" && current?.some((h) => h.text === "Artikel") === true);
      if (!current || starts) tables.push([item]);
      else current.push(item);
    }
    const at = tables.findIndex((table) => table.includes(header));
    const heads = tables[at] ?? [];
    const head = (text: string): Fragment | undefined => heads.find((h) => h.text === text);
    const [number, priceHead, oldHead, discount] = [
      head("Nr."),
      head("Preis"),
      head("UVP"),
      head("Rabatt"),
    ];
    if (!number && !priceHead) continue;
    // A numbered table starts at its numbers; the cells of a plain one are centred.
    const first = heads[0]?.x ?? header.x;
    const left = first - (number ? COLUMN_SLACK : TABLE_REACH);
    const next = tables[at + 1]?.[0]?.x;
    const right = next === undefined ? header.x + TABLE_REACH * 2 : next - COLUMN_SLACK;
    const below = items
      .filter(
        (item) =>
          cell(item, header) &&
          item.y < header.y - 1 &&
          item.x > left &&
          item.x < right &&
          !used.has(item) &&
          !labels.test(item.text),
      )
      .sort((a, b) => b.y - a.y);
    // One anchor a row: its price, or its number where the heading names the price.
    const isAnchor = (item: Fragment): boolean =>
      priceHead
        ? AMOUNT_CELL.test(item.text) && inColumn(item, priceHead)
        : /^\d{1,2}$/.test(item.text) && inColumn(item, number);
    const anchors: Fragment[] = [];
    for (const item of below.filter(isAnchor)) {
      const last = anchors.at(-1)?.y ?? header.y;
      if (last - item.y > header.size * TABLE_ROW_GAP) break;
      anchors.push(item);
    }
    const group = priceHead
      ? undefined
      : items
          .filter((item) => GROUP_PRICE.test(item.text) && item.y > header.y && item.x < header.x)
          .sort((a, b) => a.y - b.y || b.x - a.x)[0];
    const groupPrice = GROUP_PRICE.exec(group?.text ?? "")?.[1];
    if (anchors.length === 0 || (!priceHead && !groupPrice)) continue;
    for (const h of heads) used.add(h);

    const end = (anchors.at(-1)?.y ?? header.y) - header.size;
    for (const anchor of anchors) {
      const cells = below.filter(
        (item) => Math.abs(item.y - anchor.y) <= header.size * 0.8 && item.y > end - 1,
      );
      for (const item of cells) used.add(item);
      const old = cells.find((item) => AMOUNT_CELL.test(item.text) && inColumn(item, oldHead));
      const words = cells
        .filter(
          (item) =>
            item !== anchor &&
            item !== old &&
            !(number && /^\d{1,2}$/.test(item.text) && inColumn(item, number)) &&
            !(discount && /^\d{1,2} ?%$/.test(item.text)) &&
            !AMOUNT_CELL.test(item.text),
        )
        .sort((a, b) => b.y - a.y || a.x - b.x);
      const x = Math.min(...cells.map((item) => item.x));
      const y = Math.min(...cells.map((item) => item.y));
      const row: TableRow = {
        text: joinLines(words.map((item) => item.text)),
        price: priceHead ? euros(anchor.text) : `${groupPrice ?? ""}.00`,
        variant: !number,
        box: {
          x,
          y,
          width: Math.max(...cells.map((item) => item.x + item.width)) - x,
          height: Math.max(...cells.map((item) => item.y + item.size)) - y,
        },
      };
      if (old) row.old = euros(old.text);
      rows.push(row);
    }
  }
  return rows;
}

interface BonusSticker {
  /** "0,10 €", "10 %" or "20 Punkte" */
  text: string;
  x: number;
  y: number;
  place: "corner" | "above" | "banner";
}

/** The stickers of the bonus programme: an amount right over the programme's word. */
function bonusStickers(
  items: readonly Fragment[],
  mark: NonNullable<Profile["bonus"]>,
): BonusSticker[] {
  const stickers: BonusSticker[] = [];
  for (const label of items) {
    if (label.size >= BONUS_LABEL_SIZE || !mark.label.test(label.text.trim())) continue;
    const over = (item: Fragment): boolean =>
      item.y > label.y + label.size * 0.5 && item.y < label.y + label.size * 1.6;
    const amount = items.find(
      (item) =>
        over(item) &&
        item.x > label.x - label.size &&
        item.x < label.x + label.size * 2 &&
        mark.amount.test(item.text.trim()),
    );
    if (!amount) continue;
    const { sign, banner } = mark;
    const signed = sign
      ? items.find(
          (item) =>
            over(item) &&
            item.x > amount.x &&
            item.x < amount.x + label.size * 4 &&
            sign.test(item.text.trim()),
        )
      : undefined;
    if (sign && !signed) continue;
    const inBanner =
      banner !== undefined &&
      items.some(
        (item) =>
          banner.test(item.text.trim()) &&
          item.y < label.y &&
          label.y - item.y < label.size * 5 &&
          Math.abs(item.x - label.x) < label.size * 3,
      );
    stickers.push({
      text: `${amount.text.trim()} ${signed?.text.trim() ?? mark.unit ?? ""}`.trim(),
      // the middle of the word, which is centred under the amount
      x: mark.place === "above" ? label.x + label.width / 2 : label.x,
      y: label.y,
      place: inBanner ? "banner" : mark.place,
    });
  }
  return stickers;
}

/**
 * The offer a bonus sticker marks. In the top left corner of a tile: the nearest offer whose
 * text and price lie under it, starting at the tile's left edge or beside the picture. In a
 * banner: the offer right of it, at its height. Above a price: the offer whose text and price
 * reach under the sticker, or stand beside it in a narrow tile.
 */
function bonusOwner(
  sticker: BonusSticker,
  offers: readonly LeafletOffer[],
): LeafletOffer | undefined {
  if (sticker.place === "banner") {
    return offers
      .filter(
        ({ box }) =>
          box.x > sticker.x &&
          box.x - sticker.x <= BONUS_BANNER_REACH &&
          box.y < sticker.y &&
          box.y + box.height > sticker.y,
      )
      .sort((a, b) => a.box.x - b.box.x)[0];
  }
  if (sticker.place === "above") {
    return offers
      .map((offer) => ({ offer, drop: sticker.y - (offer.box.y + offer.box.height) }))
      .filter(
        ({ offer: { box }, drop }) =>
          box.x - BONUS_SLACK <= sticker.x &&
          sticker.x <= box.x + box.width + BONUS_SLACK &&
          drop <= BONUS_OVER_PRICE &&
          sticker.y > box.y,
      )
      .sort((a, b) => Math.abs(a.drop) - Math.abs(b.drop))[0]?.offer;
  }
  return offers
    .map((offer) => ({
      offer,
      drop: sticker.y - (offer.box.y + offer.box.height),
      aside: offer.box.x - sticker.x,
    }))
    .filter(
      ({ drop, aside }) =>
        drop >= -25 && drop <= BONUS_DROP && aside >= -BONUS_LEFT && aside <= BONUS_RIGHT,
    )
    .sort(
      (a, b) => a.drop + SIDEWAYS * Math.abs(a.aside) - (b.drop + SIDEWAYS * Math.abs(b.aside)),
    )[0]?.offer;
}

const WEEKDAYS = ["SONNTAG", "MONTAG", "DIENSTAG", "MITTWOCH", "DONNERSTAG", "FREITAG", "SAMSTAG"];
const DAY_BANNER = 10; // a day sticker of this size speaks for its page
const DAY_REACH = 100; // how far over its offer's text a day sticker may stand, or beside it
const DAY_SLACK = 10;

/** The day stickers of a page (see `Profile.days`), each with its day in the leaflet's week. */
function daySticker(
  items: readonly Fragment[],
  days: NonNullable<Profile["days"]>,
  from: IsoDate,
  to: IsoDate,
): { x: number; y: number; day: IsoDate; only: boolean; wide: boolean }[] {
  const dayOf = (weekday: string): IsoDate | undefined => {
    for (let day = from; day <= to; day = shift(day, 1)) {
      if (WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()] === weekday) return day;
    }
    return undefined;
  };
  return items.flatMap((item) => {
    const text = item.text.trim();
    const starts = days.from.exec(text)?.[1];
    // "NUR AM" stands over the day.
    const below = days.only.test(text)
      ? items.find(
          (other) =>
            days.weekday.test(other.text.trim()) &&
            other.y < item.y &&
            item.y - other.y <= item.size * 1.6 &&
            Math.abs(other.x - item.x) <= item.size * 3,
        )
      : undefined;
    const day = dayOf(starts ?? below?.text.trim() ?? "");
    if (!day) return [];
    const wide = item.size >= DAY_BANNER;
    return [{ x: item.x + item.width / 2, y: item.y, day, only: below !== undefined, wide }];
  });
}

function pageOffers(
  page: LeafletPage,
  retailer: Retailer,
  profile: Profile,
  validity: Validity | undefined,
): { offers: LeafletOffer[]; unparsed: Unparsed[]; onlineOnly: number } {
  const used = new Set<Fragment>();
  const rows = tableRows(page.items, used, profile.labels);
  const second = takeSecondPrices(
    // The template's prices of zero are no prices.
    findPrices(page.items, used, profile.priceFont, profile.priceComma).filter(
      (price) => !profile.placeholders || Number(price.text) > 0 || price.choices !== undefined,
    ),
    page.items,
    profile.appAbove,
    !profile.noPaybackPrice,
    profile.appStacked,
    profile.appStacked ? profile.pack?.label : undefined,
  );
  const orphans = second.orphans;
  // The prices for several pieces go, with the app prices that belong to them.
  const pack = profile.pack;
  const listed = second.regular.filter(
    (price) =>
      // what one piece of a pack costs, repeated small beside the pack's price
      !(pack && price.size < ORDINARY_PRICE * 0.75 && hasSticker(price, page.items, pack.each)) &&
      !(profile.notAnOffer && hasSticker(price, page.items, profile.notAnOffer)),
  );
  const single = listed.filter((price) => !isTier(price, page.items, pack?.label));
  const tierPrices = listed.filter((price) => isTier(price, page.items, pack?.label));
  const tiered = tierPrices.length > 0;
  const prices = takeFormerPrices(single);
  // A tile may print only the second price large and the regular one in the text ("Preis ohne
  // App: 3.49"): the second price then stands in for the price, with the regular one as text.
  const stillOrphans: Price[] = [];
  for (const orphan of orphans) {
    const note = page.items
      .map((item) => ({ item, m: WITHOUT_APP.exec(item.text) }))
      .filter(
        ({ item, m }) =>
          m !== null &&
          item.x < orphan.x &&
          Math.hypot(item.x + item.width - orphan.x, item.y - orphan.y) < orphan.size * 4,
      )
      .sort((a, b) => b.item.x - a.item.x)[0];
    const regular = note?.m?.[1];
    if (regular && Number(regular) > Number(orphan.text) && !orphan.choices) {
      prices.push({ ...orphan, text: regular, app: orphan.text });
    } else if (profile.appNote && !orphan.choices) {
      prices.push({ ...orphan, appOnly: true });
    } else {
      stillOrphans.push(orphan);
    }
  }
  findOldPrices(prices, page.items, used, profile.minOldPrice);

  let section: string | undefined;
  const body = page.items.filter((item) => {
    const heading = profile.section?.exec(item.text);
    if (heading) section ??= heading[1]?.trim();
    return (
      !heading &&
      !used.has(item) &&
      item.size >= MIN_TEXT_SIZE &&
      item.size <= (profile.maxText ?? MAX_TEXT_SIZE) &&
      item.width <= (profile.maxLine ?? MAX_LINE_WIDTH) &&
      (profile.textFont ? profile.textFont.test(item.font) : !FOOTNOTE.test(item.text)) &&
      !(
        profile.stickerSize !== undefined &&
        item.size < profile.stickerSize &&
        profile.namePart?.(item.font) === true
      ) &&
      item.text !== "UVP"
    );
  });
  const lines = toLines(body, profile.wordGap).filter((line) => !profile.labels.test(line.text));
  const { bareBase } = profile;
  if (bareBase) {
    for (const line of lines) {
      const m = bareBase.exec(line.text);
      if (m) line.text = `(1 ${m[1] ?? ""} = ${m[2] ?? ""})`;
    }
  }
  // What of each line of a text is the product's name, and what is not.
  const split = (block: Block): { name: string; rest: string }[] => {
    const { namePart } = profile;
    if (!namePart) {
      return block.lines.map((line) =>
        profile.isName(line) ? { name: line.text, rest: "" } : { name: "", rest: line.text },
      );
    }
    const parts = block.lines.flatMap((line, row) => line.parts.map((part) => ({ ...part, row })));
    const bold = parts.map(
      // The price of a single piece is set like a name and is none.
      (part) => namePart(part.font) && !SINGLE_PRICE.test(part.text.trim()),
    );
    // "hell oder dunkel": a word that links two pieces of the name belongs to it.
    const named = parts.map(
      (part, at) =>
        bold[at] === true ||
        (LINK.test(part.text.trim()) && bold[at - 1] === true && bold[at + 1] === true),
    );
    return block.lines.map((_, row) => {
      const of = (wanted: boolean): string =>
        parts
          .filter((part, at) => part.row === row && named[at] === wanted)
          .map((part) => part.text)
          .join("")
          .replace(MARKS, "")
          .trim();
      return { name: of(true), rest: of(false) };
    });
  };
  // A product has a name and at least one more line; a lone line is a sticker or a heading.
  const blocks = (profile.anyAlignment ? toAlignedBlocks(lines) : toBlocks(lines)).filter(
    (block) =>
      (block.lines.length > 1 ||
        (profile.oneLine === true &&
          block.lines.some((line) => {
            const named = line.parts.filter((part) => profile.namePart?.(part.font));
            return named.length > 0 && named.length < line.parts.length;
          }))) &&
      block.lines.some((line) => profile.isName(line) || BASE_PRICE.test(line.text)),
  );

  const stamp = (offer: LeafletOffer): LeafletOffer => {
    if (section) offer.section = section;
    if (validity === "permanent") {
      offer.permanent = true;
    } else if (validity) {
      offer.validFrom = validity.from;
      if (validity.to) offer.validTo = validity.to;
    }
    return offer;
  };

  // A larger price belongs to a larger tile: distances count in proportion.
  const pairs = assign(
    prices.map((price) =>
      blocks.map((block) =>
        separated(price, block, blocks)
          ? Infinity
          : distance(price, block, profile.heroSize) / Math.max(1, price.size / ORDINARY_PRICE),
      ),
    ),
    MAX_DISTANCE,
  );

  // Posters: a page or half a page for one product, its name in large type at the left edge
  // and a very large price at the right edge, on the same height.
  const paired = new Set(pairs.map((pair) => pair.p));
  const posters = toBlocks(
    toLines(
      page.items.filter(
        (item) =>
          !used.has(item) &&
          item.size >= MIN_TEXT_SIZE &&
          item.size <= POSTER_TEXT_SIZE &&
          item.width <= POSTER_LINE_WIDTH &&
          !FOOTNOTE.test(item.text),
      ),
    ).filter((line) => !profile.labels.test(line.text)),
  ).filter(
    (block) =>
      block.lines.length > 1 &&
      block.lines.some((line) => profile.isName(line) && line.size > MAX_TEXT_SIZE),
  );
  prices.forEach((price, p) => {
    if (paired.has(p) || price.size < POSTER_PRICE_SIZE) return;
    const middle = price.y + price.size / 2;
    const poster = posters
      .filter(
        (block) =>
          !blocks.includes(block) &&
          block.x < price.x &&
          block.bottom < price.y + price.size * 1.2 &&
          block.top > price.y - price.size * 0.5,
      )
      .sort(
        (a, b) =>
          Math.abs((a.top + a.bottom) / 2 - middle) - Math.abs((b.top + b.bottom) / 2 - middle),
      )[0];
    if (!poster) return;
    blocks.push(poster);
    pairs.push({ p, b: blocks.length - 1 });
  });

  // Rows: a tile as wide as the page has its text at the left edge and its price at the right
  // edge. What the passes above left over is paired where a price and one text stand on the
  // same height with nothing between them.
  const pricesLeft = (): number[] =>
    prices.map((_, p) => p).filter((p) => !pairs.some((q) => q.p === p));
  const blocksLeft = (): number[] =>
    blocks.map((_, b) => b).filter((b) => !pairs.some((q) => q.b === b));
  for (const p of pricesLeft()) {
    const price = prices[p];
    if (!price) continue;
    const level = (block: Block): boolean =>
      block.bottom <= price.y + price.size && block.top >= price.y;
    const row = blocksLeft().filter((b) => {
      const block = blocks[b];
      return (
        block !== undefined &&
        level(block) &&
        block.right < price.x &&
        !blocks.some((o) => o !== block && level(o) && o.x > block.x + OVERHANG && o.x < price.x) &&
        !prices.some(
          (o) =>
            o !== price && o.x > block.x && o.x < price.x && Math.abs(o.y - price.y) < price.size,
        )
      );
    });
    const [only, ...more] = row;
    if (only !== undefined && more.length === 0) pairs.push({ p, b: only });
  }
  // Two layouts the passes above do not reach, both with the picture between text and price.
  // Only what is still left over is paired this way, and only where one price and one text can
  // be meant; the text must have a base price, which a note beside a price has not.
  const product = (block: Block): boolean => block.lines.some((line) => BASE_PRICE.test(line.text));
  // A narrow text column right of the picture, the price under the picture: the price stands
  // left of its text and below it.
  const corner = (price: Price, block: Block): boolean =>
    price.y + price.size < block.bottom &&
    block.bottom - (price.y + price.size) <= CORNER_DROP &&
    price.right <= block.x + OVERHANG &&
    block.x - price.right <= CORNER_REACH;
  // A tall tile: the text at its top, the picture under the text, the price at its foot, to
  // the right.
  const foot = (price: Price, block: Block): boolean =>
    price.y + price.size < block.bottom &&
    block.bottom - (price.y + price.size) <= TALL_DROP &&
    price.right > block.right &&
    price.x - block.right <= TALL_REACH;
  for (const fits of [corner, foot]) {
    const meant = (price: Price, block: Block): boolean => product(block) && fits(price, block);
    for (const p of pricesLeft()) {
      const price = prices[p];
      if (!price) continue;
      const [only, ...more] = blocksLeft().filter((b) => {
        const block = blocks[b];
        return block !== undefined && meant(price, block);
      });
      const block = only === undefined ? undefined : blocks[only];
      if (only === undefined || !block || more.length > 0) continue;
      const rivals = pricesLeft().filter((q) => {
        const other = prices[q];
        return other !== undefined && meant(other, block);
      });
      if (rivals.length === 1) pairs.push({ p, b: only });
    }
  }
  // Where the tile prints only prices for several pieces, the price of one is in the text.
  if (tiered) {
    for (const b of blocksLeft()) {
      const block = blocks[b];
      const line = block?.lines.find((l) => SINGLE_PRICE.test(l.text));
      const amount = SINGLE_PRICE.exec(line?.text ?? "")?.[1];
      if (!block || !line || !amount) continue;
      prices.push({
        text: amount.replace(",", "."),
        x: line.x,
        y: line.y,
        right: line.right,
        size: line.size,
      });
      pairs.push({ p: prices.length - 1, b });
    }
  }
  const offers: LeafletOffer[] = [];
  const unparsed: Unparsed[] = [];
  // "Preis ohne App: Nutella: 3,99 (1 kg = 8,87)"
  const regularPrices = page.items.flatMap((item) => {
    const note = profile.appNote?.exec(item.text)?.[1] ?? "";
    return [...note.matchAll(/(\p{L}[^:;]*): (\d{1,3}),(\d\d)/gu)].map((m) => ({
      product: (m[1] ?? "").trim(),
      price: `${m[2] ?? ""}.${m[3] ?? ""}`,
    }));
  });
  // A trip of the travel agency on a page of the stores is left out like the agency's pages:
  // told by the words of its text, or of what stands near its price.
  let trips = 0;
  const travel = profile.online?.travel;
  const pricesDone = new Set<number>();
  const blocksDone = new Set<number>();
  for (const { p, b } of pairs) {
    const price = prices[p];
    const block = blocks[b];
    if (!price || !block || pricesDone.has(p) || blocksDone.has(b)) continue;
    pricesDone.add(p);
    blocksDone.add(b);
    if (travel && block.lines.some((line) => travel.test(line.text))) {
      trips++;
      continue;
    }
    const texts = split(block);
    const named = joinLines(texts.map((text) => text.name).filter((text) => text !== ""));
    const name = tidy(profile.nameTrim ? named.replace(profile.nameTrim, "") : named);
    const details = texts.map((text) => text.rest).filter((text) => text !== "");
    // Of two prices on one spot, only the base price can tell which one shows.
    let amount = price.choices
      ? price.choices.find((choice) => checkPrice(choice, details.join(" ")) === true)
      : price.text;
    if (price.appOnly) {
      // The footnote names the product by a word of its name.
      const regular = name ? regularPrices.find((note) => name.includes(note.product)) : undefined;
      amount = regular && Number(regular.price) > Number(price.text) ? regular.price : undefined;
      if (amount) price.app = price.text;
    }
    // A tile whose sticker is drawn, not set: only the footnote tells that its price is the
    // one for app users.
    if (profile.appStacked && amount && name && !price.app && !price.choices) {
      const regular = regularPrices.find((note) => name.includes(note.product));
      if (regular && Number(regular.price) > Number(amount)) {
        price.app = amount;
        price.appOnly = true;
        amount = regular.price;
      }
    }
    // The base price in such a tile is the one of the app price.
    const checkable = price.appOnly ? price.text : amount;
    const value = Number(amount);
    const maxName = profile.maxName ?? MAX_NAME;
    if (!amount || !name || name.length > maxName || !(value > 0) || value >= MAX_PRICE) {
      const text = block.lines.map((line) => line.text).join(" | ");
      const shown = (price.choices ?? [price.text]).join(" / ");
      unparsed.push({ page: page.page, kind: "price", text: `${shown}: ${text}` });
      continue;
    }
    // A price per kilogram or per 100 g is checked against that amount, not against the
    // pack sizes the text names as examples.
    const per = perAmount(price, page.items);
    const checked = per
      ? [per === "kg" ? "1 kg" : per, ...details.filter((line) => BASE_PRICE.test(line))]
      : details;
    const check = checkPrice(checkable ?? amount, checked.join(" "));
    // An offer of several products names a pack size and a base price for each: the first
    // of them is kept as the offer's, the others stay in the description.
    let basePrice: string | undefined;
    let unit: string | undefined;
    const rest = details
      .map((detail) => {
        let text = detail;
        const base = BASE_PRICE.exec(text)?.[0];
        if (base && basePrice === undefined) {
          basePrice = base;
          text = text.replace(base, " ");
        }
        const size = per ? undefined : profile.unit.exec(text)?.[0];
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
      price: amount,
      box: {
        x: left,
        y: bottom,
        width: Math.max(block.right, price.right) - left,
        height: Math.max(block.top, price.y + price.size) - bottom,
      },
    };
    const description = tidy(joinLines(rest));
    if (description) offer.description = description;
    if (per) offer.unit = `pro ${per}`;
    else if (unit) offer.unit = unit;
    if (basePrice) offer.basePrice = basePrice;
    if (price.old && Number(price.old) > value) offer.oldPrice = price.old;
    if (price.app && Number(price.app) < value) offer.appPrice = price.app;
    if (price.payback && Number(price.payback) < value) offer.paybackPrice = price.payback;
    if (check !== undefined) offer.priceCheck = check ? "confirmed" : "contradicted";
    offers.push(stamp(offer));
  }

  const tiles = [...offers];
  // The prices for several pieces stand in a row right of their offer's text and price.
  for (const price of tierPrices) {
    const tier = tierOf(price, page.items, pack?.label);
    // A pack's price stands in the row of its offer; the sticker of a tier reaches further.
    const reach = pack && hasSticker(price, page.items, pack.label) ? 0 : 1;
    const owner = tiles
      .filter(
        (o) =>
          o.box.x < price.x &&
          o.box.y < price.y + price.size * (1 + reach) &&
          o.box.y + o.box.height > price.y - price.size * reach,
      )
      .sort((a, b) => b.box.x + b.box.width - (a.box.x + a.box.width))[0];
    if (!tier || !owner || Number(tier.price) >= Number(owner.price)) continue;
    owner.tiers = [...(owner.tiers ?? []), tier].sort((a, b) => a.from - b.from);
  }
  for (const row of rows) {
    // The article cell holds name, pack size and base price in one: "Briketts 10 kg (0.45 / kg)".
    const basePrice = BASE_PRICE.exec(row.text)?.[0];
    const text = basePrice ? row.text.replace(basePrice, " ") : row.text;
    const size = profile.unit.exec(text);
    const name = tidy(size ? text.slice(0, size.index) : text);
    const value = Number(row.price);
    if (!name || !(value > 0)) {
      unparsed.push({ page: page.page, kind: "price", text: `${row.price}: ${row.text}` });
      continue;
    }
    // The sizes of a tile's product are named after the product of the nearest tile.
    const parent = row.variant
      ? tiles
          .map((o) => ({ o, gap: boxGap(o.box, row.box) }))
          .filter(({ gap }) => gap < MAX_DISTANCE * 2)
          .sort((a, b) => a.gap - b.gap)[0]?.o
      : undefined;
    const offer: LeafletOffer = {
      retailer,
      page: page.page,
      name: parent ? `${parent.name}: ${name}` : name,
      price: row.price,
      box: row.box,
    };
    const unit = tidy(size?.[0] ?? "");
    const description = tidy(size ? text.slice(size.index + size[0].length) : "");
    if (description) offer.description = description;
    if (unit) offer.unit = unit;
    if (basePrice) offer.basePrice = basePrice;
    if (row.old && Number(row.old) > value) offer.oldPrice = row.old;
    const check = checkPrice(row.price, row.text);
    if (check !== undefined) offer.priceCheck = check ? "confirmed" : "contradicted";
    offers.push(stamp(offer));
  }
  const trip = (price: Price): boolean =>
    travel !== undefined &&
    page.items.some(
      (item) =>
        travel.test(item.text) && Math.hypot(item.x - price.x, item.y - price.y) <= TRAVEL_REACH,
    );
  prices.forEach((price, p) => {
    if (pricesDone.has(p)) return;
    if (trip(price)) {
      trips++;
      return;
    }
    const shown = (price.choices ?? [price.text]).join(" / ");
    const kind = price.appOnly ? " (App/PAYBACK)" : "";
    unparsed.push({ page: page.page, kind: "price", text: shown + kind });
  });
  for (const orphan of stillOrphans) {
    unparsed.push({ page: page.page, kind: "price", text: `${orphan.text} (App/PAYBACK)` });
  }
  blocks.forEach((block, b) => {
    if (blocksDone.has(b) || !block.lines.some((line) => BASE_PRICE.test(line.text))) return;
    const text = block.lines.map((line) => line.text).join(" | ");
    unparsed.push({ page: page.page, kind: "text", text });
  });

  // An "online only" sticker marks the offer of its column, or else the nearest one.
  const online = new Set<LeafletOffer>();
  for (const sticker of page.items) {
    if (!profile.online?.sticker.test(sticker.text)) continue;
    const box = { x: sticker.x, y: sticker.y, width: sticker.width, height: sticker.size };
    const near = offers
      .map((offer) => ({
        offer,
        gap: boxGap(offer.box, box),
        column: offer.box.x < box.x + box.width && box.x < offer.box.x + offer.box.width,
      }))
      .filter(({ gap }) => gap <= ONLINE_REACH)
      .sort((a, b) => Number(b.column) - Number(a.column) || a.gap - b.gap)[0];
    if (near) online.add(near.offer);
  }
  if (profile.days && validity && validity !== "permanent" && validity.to) {
    for (const sticker of daySticker(page.items, profile.days, validity.from, validity.to)) {
      const owners = sticker.wide
        ? offers
        : offers
            .map((offer) => {
              const { box } = offer;
              const dx = Math.max(box.x - sticker.x, sticker.x - (box.x + box.width), 0);
              const dy = sticker.y - (box.y + box.height);
              return { offer, dx, dy };
            })
            // the sticker stands over its offer's text
            .filter(({ dx, dy }) => dy >= -DAY_SLACK && dy <= DAY_REACH && dx <= DAY_REACH)
            .sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy))
            .slice(0, 1)
            .map(({ offer }) => offer);
      for (const offer of owners) {
        offer.validFrom = sticker.day;
        if (sticker.only) offer.validTo = sticker.day;
      }
    }
  }
  if (profile.bonus) {
    for (const sticker of bonusStickers(page.items, profile.bonus)) {
      const owner = bonusOwner(sticker, offers);
      if (owner && owner.bonus === undefined) owner.bonus = sticker.text;
    }
  }
  return {
    offers: offers.filter((offer) => !online.has(offer)),
    unparsed,
    onlineOnly: online.size + trips,
  };
}

/** The fragments without what the leaflet's template left behind (see `Profile.placeholders`). */
function shown(items: readonly Fragment[], placeholders: RegExp | undefined): readonly Fragment[] {
  if (!placeholders) return items;
  // The template's numbers are set flush right: they overlap what is shown, on its baseline.
  const spot = (a: Fragment, b: Fragment, slack: number): boolean =>
    a.font === b.font &&
    Math.abs(a.size - b.size) < a.size * 0.02 &&
    Math.abs(a.y - b.y) < a.size * 0.05 &&
    Math.abs(a.x - b.x) < a.size * slack;
  const zero = /^(?:0\.|00)$/;
  return items.filter(
    (item, index) =>
      !placeholders.test(item.text) &&
      !items.some(
        (other, at) =>
          other !== item &&
          // the second of two copies, the euros without their point under the euros with it,
          // or the zero under a number
          (other.text === item.text
            ? at < index && spot(item, other, 0.05)
            : (other.text === `${item.text}.` && spot(item, other, 0.05)) ||
              (zero.test(item.text) &&
                `${other.text}.` !== item.text &&
                /^\d{1,3}\.?$/.test(other.text) &&
                spot(item, other, 0.25))),
      ),
  );
}

/**
 * Every offer of the leaflet. An offer printed on several pages (front page and inside) is
 * returned once, from the first page that has it.
 */
export function parseLeaflet(sheets: readonly LeafletPage[], retailer: Retailer): LeafletResult {
  const profile = profileOf(sheets, retailer);
  const scale = profile.scale ?? 1;
  const pages =
    scale === 1 && !profile.placeholders
      ? sheets
      : sheets.map((sheet) => ({
          page: sheet.page,
          items: shown(sheet.items, profile.placeholders).map((item) => ({
            ...item,
            x: item.x / scale,
            y: item.y / scale,
            size: item.size / scale,
            width: item.width / scale,
          })),
        }));
  // Headers are set large; dates in small print belong to coupons and competitions.
  const headerOf = (page: LeafletPage): string =>
    page.items
      .filter((item) => item.size >= HEADER_SIZE)
      .map((item) => item.text)
      .join("\n");
  const textOf = (page: LeafletPage): string => page.items.map((item) => item.text).join("\n");
  const whole = profile.validityPerPage
    ? undefined
    : pages.map((page) => profile.validity(textOf(page))).find((v) => v !== undefined);
  const offers: LeafletOffer[] = [];
  const unparsed: Unparsed[] = [];
  const seen = new Set<string>();
  const skippedPages: number[] = [];
  const regularPages: number[] = [];
  let onlineOnly = 0;
  const online = profile.online;
  for (const page of pages) {
    if (
      online &&
      page.items.some(
        (item) =>
          (item.size >= HEADLINE_SIZE && online.page.test(item.text)) ||
          online.section.test(profile.section?.exec(item.text)?.[1]?.trim() ?? ""),
      )
    ) {
      skippedPages.push(page.page);
      continue;
    }
    // A page without a header says nothing: the validity of the page before is not its own.
    const validity = profile.validityPerPage ? profile.validity(headerOf(page)) : whole;
    // What the store always has, at its usual price.
    if (validity === "permanent") {
      regularPages.push(page.page);
      continue;
    }
    const found = pageOffers(page, retailer, profile, validity);
    for (const offer of found.offers) {
      const key = [offer.name, offer.unit ?? "", offer.price].join("|").toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const { box } = offer;
      offer.box = {
        x: box.x * scale,
        y: box.y * scale,
        width: box.width * scale,
        height: box.height * scale,
      };
      offers.push(offer);
    }
    unparsed.push(...found.unparsed);
    onlineOnly += found.onlineOnly;
  }
  return {
    retailer,
    ...(profile.chain !== undefined && { chain: profile.chain }),
    ...(scale !== 1 && { scale }),
    pages: pages.length,
    offers,
    unparsed,
    skippedPages,
    regularPages,
    onlineOnly,
  };
}
