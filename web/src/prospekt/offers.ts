/** A leaflet's offers in the form of the site's own offers, so that both are shown alike. */

import { DEPARTMENTS, guessLeafletDepartment } from "../classify";
import type { IsoDate } from "../data";
import type { LeafletSource, Offer } from "../offers";
import { UNDATED_DAYS, type ImportedLeaflet } from "./leaflet";
import type { LeafletOffer, Tier } from "./parse";

/**
 * Netto's "(4.98 / kg)" and "(3.98 – 5.98 / kg)" in the form the site shows base prices from:
 * "(1 kg = 4.98)". REWE prints that form itself.
 */
export function basePriceText(basePrice: string): string {
  return basePrice.replace(
    /\((\d+\.(?:\d\d|[–-]))(?: ?[–-] ?(\d+\.(?:\d\d|[–-])))? ?\/ ?([^()]+)\)/g,
    (_all, low: string, high: string | undefined, per: string) => {
      const amount = (text: string) => text.replace(/[–-]$/, "00");
      const quantity = /^\d/.test(per.trim()) ? per.trim() : `1 ${per.trim()}`;
      return `(${quantity} = ${amount(low)}${high ? ` - ${amount(high)}` : ""})`;
    },
  );
}

/**
 * The prices for several pieces in one line, as the offer's note:
 * "ab 2 Kisten je 11.99 € (mit App 10.99 €); ab 3 Kisten je 10.99 €".
 */
export function tiersText(tiers: readonly Tier[]): string {
  return tiers
    .map(
      ({ from, unit, price, appPrice }) =>
        `ab ${String(from)} ${unit} je ${price} €${appPrice ? ` (mit App ${appPrice} €)` : ""}`,
    )
    .join("; ");
}

/** Netto heads its pages with the kind of goods: a category for what the texts do not place. */
const SECTIONS: [RegExp, string][] = [
  [/obst|gemüse|pflanzen|blumen/i, DEPARTMENTS.produce],
  [/fleisch|wurst/i, DEPARTMENTS.meat],
  [/getränke/i, DEPARTMENTS.drinks],
  [/drogerie/i, DEPARTMENTS.drugstore],
  [/süßwaren|knabber/i, DEPARTMENTS.sweets],
  [/^karten$|geschenkkarten|gutscheine/i, DEPARTMENTS.vouchers],
];

/** What Netto bakes in the store is bread, whatever it is filled with: "Käse-Laugen Breze". */
const BAKERY = /bake-off/i;

function sectionDepartment(section: string | undefined): string | undefined {
  return section === undefined ? undefined : SECTIONS.find(([words]) => words.test(section))?.[1];
}

function addDays(day: IsoDate, days: number): IsoDate {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The same offer of the same leaflet gets the same key again, so the list can find it. */
function keyOf(offer: LeafletOffer): string {
  return [offer.retailer, offer.name, offer.unit ?? "", offer.price, offer.validFrom ?? ""]
    .join("|")
    .toLowerCase();
}

export function leafletOffers(leaflet: ImportedLeaflet): Offer[] {
  // An offer without days of its own (regular assortment, "ab Samstag") applies with the leaflet.
  const from = leaflet.validFrom ?? leaflet.importedOn;
  const to = leaflet.validTo ?? addDays(leaflet.importedOn, UNDATED_DAYS);
  const seen = new Set<string>();
  const offers: Offer[] = [];
  for (const read of leaflet.offers) {
    const key = keyOf(read);
    if (seen.has(key)) continue;
    seen.add(key);
    const source: LeafletSource = { retailer: read.retailer, page: read.page };
    if (read.appPrice) source.appPrice = read.appPrice;
    if (read.paybackPrice) source.paybackPrice = read.paybackPrice;
    if (read.bonus) source.bonus = read.bonus;
    if (read.permanent) source.permanent = true;
    if (read.priceCheck === "contradicted") source.doubtful = true;
    const salesFrom = read.validFrom ?? from;
    const salesTo = read.validTo ?? (salesFrom > to ? salesFrom : to);
    const offer: Offer = {
      key,
      klNr: "",
      // Leaflets print brand and product as one name.
      title: "",
      subtitle: read.name,
      price: read.price,
      multiBuy: [],
      salesFrom,
      salesTo,
      sections: [],
      leaflet: source,
    };
    if (read.tiers?.length) offer.multiBuy = [tiersText(read.tiers)];
    if (read.description) offer.description = read.description;
    if (read.oldPrice) offer.oldPrice = read.oldPrice;
    if (read.unit) offer.unit = read.unit;
    if (read.picture) offer.thumbnail = read.picture;
    if (read.basePrice) offer.basePrice = basePriceText(read.basePrice);
    const department =
      read.section !== undefined && BAKERY.test(read.section)
        ? DEPARTMENTS.staples
        : (guessLeafletDepartment(read) ?? sectionDepartment(read.section));
    if (department) offer.department = department;
    offers.push(offer);
  }
  return offers;
}
