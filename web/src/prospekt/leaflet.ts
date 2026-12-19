/**
 * An imported leaflet: what was read from the file, as it is kept in the browser. Pure apart
 * from `LeafletStore`, whose storage is passed in.
 */

import type { IsoDate } from "../data";
import { isBonus } from "../offers";
import { isPicture } from "./pictures";
import {
  chainsOf,
  RETAILERS,
  type LeafletOffer,
  type LeafletResult,
  type Retailer,
  type Unparsed,
} from "./parse";

export const RETAILER_NAMES: Record<Retailer, string> = {
  rewe: "REWE",
  netto: "Netto",
  edeka: "EDEKA",
};

export interface ImportedLeaflet {
  version: 1;
  retailer: Retailer;
  /** The day of the import (Europe/Berlin). */
  importedOn: IsoDate;
  /** The store the file's name names, where it names one (REWE: "840183"). */
  market?: string;
  /** The chain of the retailer's group whose leaflet this is: "CAP-Markt". */
  chain?: string;
  /** The days the leaflet's weekly offers apply, from the offers' own dates. */
  validFrom?: IsoDate;
  validTo?: IsoDate;
  pages: number;
  offers: LeafletOffer[];
  unparsed: Unparsed[];
  skippedPages: number[];
  /** Absent in leaflets imported before these pages were left out. */
  regularPages: number[];
  onlineOnly: number;
}

/** "rewe_2026_wk50_840183.pdf": REWE names its files after year, week and store. */
export function marketOf(retailer: Retailer, fileName: string): string | undefined {
  if (retailer !== "rewe") return undefined;
  return /rewe_\d{4}_wk\d{1,2}_(\d{4,8})\.pdf$/i.exec(fileName)?.[1];
}

export function toLeaflet(
  result: LeafletResult,
  fileName: string,
  today: IsoDate,
): ImportedLeaflet {
  // Offers of the regular assortment and of single days do not bound the leaflet's week.
  const dated = result.offers.filter((offer) => offer.validFrom && offer.validTo);
  const from = dated.map((offer) => offer.validFrom ?? "").sort()[0];
  const to = dated
    .map((offer) => offer.validTo ?? "")
    .sort()
    .at(-1);
  const leaflet: ImportedLeaflet = {
    version: 1,
    retailer: result.retailer,
    importedOn: today,
    pages: result.pages,
    offers: result.offers,
    unparsed: result.unparsed,
    skippedPages: result.skippedPages,
    regularPages: result.regularPages,
    onlineOnly: result.onlineOnly,
  };
  const market = marketOf(result.retailer, fileName);
  if (market) leaflet.market = market;
  if (result.chain) leaflet.chain = result.chain;
  if (from) leaflet.validFrom = from;
  if (to) leaflet.validTo = to;
  return leaflet;
}

/** A leaflet without dates is kept for this many days after its import. */
export const UNDATED_DAYS = 7;

function addDays(day: IsoDate, days: number): IsoDate {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** After its last day a leaflet is of no use: it is removed, not kept "for a while". */
export function isExpired(leaflet: ImportedLeaflet, today: IsoDate): boolean {
  return today > (leaflet.validTo ?? addDays(leaflet.importedOn, UNDATED_DAYS));
}

/** Offers whose pack size and base price do not give the price: to be compared by the user. */
export function doubtful(leaflet: ImportedLeaflet): LeafletOffer[] {
  return leaflet.offers.filter((offer) => offer.priceCheck === "contradicted");
}

// --- storage ---

/** One record per retailer. The browser's IndexedDB in the app, a map in tests. */
export interface Records {
  all(): Promise<unknown[]>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isDay = (value: unknown): value is IsoDate =>
  typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value);
const isPrice = (value: unknown): boolean =>
  typeof value === "string" && /^\d{1,5}\.\d\d$/.test(value);

function isTier(value: unknown): boolean {
  return (
    isRecord(value) &&
    Number.isInteger(value.from) &&
    Number(value.from) >= 2 &&
    Number(value.from) <= 99 &&
    typeof value.unit === "string" &&
    /^\p{L}{1,30}$/u.test(value.unit) &&
    isPrice(value.price) &&
    (value.appPrice === undefined || isPrice(value.appPrice))
  );
}

function isOffer(value: unknown, retailer: Retailer): value is LeafletOffer {
  if (!isRecord(value) || !isRecord(value.box)) return false;
  const { box } = value;
  return (
    value.retailer === retailer &&
    typeof value.name === "string" &&
    value.name !== "" &&
    isPrice(value.price) &&
    Number.isInteger(value.page) &&
    [box.x, box.y, box.width, box.height].every((n) => typeof n === "number" && isFinite(n)) &&
    ["description", "unit", "basePrice", "section"].every(
      (key) => value[key] === undefined || typeof value[key] === "string",
    ) &&
    ["oldPrice", "appPrice", "paybackPrice"].every(
      (key) => value[key] === undefined || isPrice(value[key]),
    ) &&
    ["validFrom", "validTo"].every((key) => value[key] === undefined || isDay(value[key])) &&
    (value.bonus === undefined || isBonus(value.bonus)) &&
    (value.tiers === undefined || (Array.isArray(value.tiers) && value.tiers.every(isTier))) &&
    (value.picture === undefined || isPicture(value.picture))
  );
}

/** What was stored is read back like any outside data: checked, never trusted. */
export function parseStored(value: unknown): ImportedLeaflet | undefined {
  if (!isRecord(value) || value.version !== 1) return undefined;
  const retailer = RETAILERS.find((r) => r === value.retailer);
  if (!retailer || !isDay(value.importedOn) || !Array.isArray(value.offers)) return undefined;
  if (!value.offers.every((offer) => isOffer(offer, retailer))) return undefined;
  const unparsed = Array.isArray(value.unparsed)
    ? value.unparsed.filter(
        (u): u is Unparsed =>
          isRecord(u) &&
          Number.isInteger(u.page) &&
          (u.kind === "price" || u.kind === "text") &&
          typeof u.text === "string",
      )
    : [];
  const leaflet: ImportedLeaflet = {
    version: 1,
    retailer,
    importedOn: value.importedOn,
    pages: typeof value.pages === "number" ? value.pages : 0,
    offers: value.offers,
    unparsed,
    skippedPages: Array.isArray(value.skippedPages)
      ? value.skippedPages.filter((n): n is number => Number.isInteger(n))
      : [],
    regularPages: Array.isArray(value.regularPages)
      ? value.regularPages.filter((n): n is number => Number.isInteger(n))
      : [],
    onlineOnly: typeof value.onlineOnly === "number" ? value.onlineOnly : 0,
  };
  if (typeof value.market === "string" && /^\d{4,8}$/.test(value.market)) {
    leaflet.market = value.market;
  }
  const chain = chainsOf(retailer).find((name) => name === value.chain);
  if (chain) leaflet.chain = chain;
  if (isDay(value.validFrom)) leaflet.validFrom = value.validFrom;
  if (isDay(value.validTo)) leaflet.validTo = value.validTo;
  return leaflet;
}

/** The leaflets kept on this device; expired and unreadable records are deleted on reading. */
export async function loadLeaflets(
  records: Records,
  today: IsoDate,
): Promise<Map<Retailer, ImportedLeaflet>> {
  const kept = new Map<Retailer, ImportedLeaflet>();
  for (const value of await records.all()) {
    const leaflet = parseStored(value);
    if (leaflet && !isExpired(leaflet, today)) {
      kept.set(leaflet.retailer, leaflet);
    } else {
      const key = isRecord(value) && typeof value.retailer === "string" ? value.retailer : "";
      if (key) await records.delete(key);
    }
  }
  return kept;
}

export function saveLeaflet(records: Records, leaflet: ImportedLeaflet): Promise<void> {
  return records.put(leaflet.retailer, leaflet);
}

export function removeLeaflet(records: Records, retailer: Retailer): Promise<void> {
  return records.delete(retailer);
}
