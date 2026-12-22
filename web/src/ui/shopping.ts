/**
 * Elements of the shopping list tab: offer tiles to pick from, the editable list, and the sheet
 * that is printed. Rendering only; the state lives in `shopping-tab.ts`.
 */

import type { IsoDate } from "../data";
import { formatDay, isoWeek, weekdayShort } from "../dates";
import { discountPercent } from "../deals";
import { h, type Child } from "../dom";
import { icon, type IconName } from "../icons";
import { itemCost, formatCents, measureOf } from "../estimate";
import { isMultiBuy, NO_DEPARTMENT, splitDeposit, type LeafletSource, type Offer } from "../offers";
import { RETAILER_NAMES } from "../prospekt/leaflet";
import {
  MAX_NOTE,
  MAX_QUANTITY,
  MAX_WEIGHT,
  OWN_ENTRIES,
  type ItemStatus,
  type ListItem,
  type Trip,
} from "../shopping";
import { formatPrice } from "./cards";
import { sectionIcon } from "./deals";
import {
  comparisonPrice,
  lateStart,
  packText,
  pictureElement,
  salesText,
  tilePicture,
} from "./tile";

export { comparisonPrice, lateStart, packText, salesText, splitDeposit };

/** A lower price for holders of a card or users of an app, and whose it is. */
export interface SecondPrice {
  price: string;
  /** "Kaufland Card", as in "mit Kaufland Card" */
  holder: string;
  /** "Karte", where there is little room */
  short: string;
  icon: IconName;
}

export function secondPrice(offer: Offer): SecondPrice | undefined {
  if (offer.cardPrice !== undefined) {
    return { price: offer.cardPrice, holder: "Kaufland Card", short: "Karte", icon: "credit_card" };
  }
  const { leaflet } = offer;
  if (leaflet?.paybackPrice) {
    return {
      price: leaflet.paybackPrice,
      holder: "PAYBACK",
      short: "PAYBACK",
      icon: "credit_card",
    };
  }
  if (leaflet?.appPrice) {
    return {
      price: leaflet.appPrice,
      holder: `${RETAILER_NAMES[leaflet.retailer]}-App`,
      short: "App",
      icon: "devices",
    };
  }
  return undefined;
}

/** The days the price applies; a leaflet's regular assortment has none. */
export function whenText(offer: Offer): string {
  return offer.leaflet?.permanent ? "Dauerhaft im Sortiment" : salesText(offer);
}

/** "Prospekt S. 12" */
export function pageText(leaflet: LeafletSource): string {
  return `Prospekt S.\u00a0${String(leaflet.page)}`;
}

export const DOUBT_TEXT = "Preis bitte mit dem Prospekt vergleichen";

/** Brand line and product name; Kaufland leaves some titles empty. */
export function offerNames(offer: Offer): { brand: string; name: string } {
  return { brand: offer.subtitle ? offer.title : "", name: offer.subtitle || offer.title };
}

/** "KW 47 · Alles gültig Do, 19.11. – Sa, 21.11.": the days on which a trip gets every price. */
export function tripText(trip: Pick<Trip, "from" | "to" | "items">): string {
  const days = salesText({ salesFrom: trip.from, salesTo: trip.to });
  const lead = trip.items.length > 1 ? "Alles gültig" : "Gültig";
  return `KW\u00a0${String(isoWeek(trip.from))} · ${lead} ${days}`;
}

/** Kaufland writes "(1 kg = 10.38)" and "entspr. pro Beutel 1.34": German decimal commas. */
export function germanDecimals(text: string): string {
  return text.replace(/(\d)\.(\d{2})(?!\d)/g, "$1,$2");
}

/**
 * What the price of a multi-buy offer is for:
 * "Preis für 3 Stück (entspr. pro Beutel 1,34)" in Kaufland's words,
 * "Preis für 12 Stück (entspr. pro Stück 0,67, laut Prospekt)" with the leaflet's quantity,
 * or a warning when the quantity is unknown. Other messages of Kaufland are passed on as they are.
 */
export function multiBuyText(
  offer: Pick<Offer, "multiBuy" | "pack" | "packUnknown">,
): string | null {
  const { multiBuy, pack } = offer;
  const [quantity, ...rest] = multiBuy;
  if (quantity && (pack?.source === "kaufland" || /^\d/.test(quantity))) {
    const detail = rest.length ? ` (${germanDecimals(rest.join(", "))})` : "";
    return `Preis für ${quantity}${detail}`;
  }
  const message = quantity ? germanDecimals(multiBuy.join(" ")) : null;
  if (pack) {
    const each = pack.each ? `entspr. pro Stück ${germanDecimals(pack.each)}, ` : "";
    return `Preis für ${String(pack.count)} Stück (${each}laut Prospekt)`;
  }
  if (offer.packUnknown) return "Preis für mehrere Stück (Anzahl nicht angegeben)";
  return message;
}

const POINTS = /^(\S+) Punkte$/;

/**
 * What the retailer's bonus programme gives for a leaflet's offer:
 * "REWE Bonus: 0,10 € Guthaben" or "PAYBACK: 20 Extra°Punkte".
 */
export function bonusText(offer: Pick<Offer, "leaflet">): string | null {
  const { leaflet } = offer;
  if (!leaflet?.bonus) return null;
  const points = POINTS.exec(leaflet.bonus)?.[1];
  if (points) return `PAYBACK: ${points}\u00a0Extra°Punkte`;
  return `${RETAILER_NAMES[leaflet.retailer]} Bonus: ${leaflet.bonus.replace(" ", "\u00a0")} Guthaben`;
}

/** The same for the corner of a tile: "Bonus 0,10 €" or "+20 °Punkte". */
export function bonusBadge(bonus: string): string {
  const points = POINTS.exec(bonus)?.[1];
  return points ? `+${points}\u00a0°Punkte` : `Bonus ${bonus.replace(" ", "\u00a0")}`;
}

/** "12 für": goes before the total price of a multi-buy offer. */
export function packPrefix(offer: Pick<Offer, "pack">): string | null {
  return offer.pack ? `${String(offer.pack.count)}\u00a0für` : null;
}

export function departmentIcon(department: string): IconName {
  if (department === OWN_ENTRIES) return "format_list_bulleted";
  return department === NO_DEPARTMENT ? "sell" : sectionIcon(department);
}

function picture(offer: Offer, size: number, className: string, eager = false): Element {
  const { thumbnail, thumbnail2x } = offer;
  if (!thumbnail) {
    return h("span", { class: `${className} ${className}--empty` }, icon("grocery"));
  }
  return pictureElement(
    {
      class: className,
      alt: "",
      width: String(size),
      height: String(size),
      loading: eager ? "eager" : "lazy",
      decoding: "async",
      referrerpolicy: "no-referrer",
    },
    // The sheet is printed larger than the tiles on screen: always the 322 px picture there.
    eager ? (thumbnail2x ?? thumbnail) : thumbnail,
    !eager && thumbnail2x ? { srcset: `${thumbnail} 1x, ${thumbnail2x} 2x` } : {},
  );
}

/**
 * Price with its comparison price, then the Kaufland Card price as a tag of its own, then the
 * discount. Offers that are only sold with the card have no regular price.
 */
function prices(offer: Offer, className: string, withDiscount = true): HTMLDivElement {
  const discount = withDiscount ? discountPercent(offer.price, offer.oldPrice) : null;
  const { price, oldPrice } = offer;
  const second = secondPrice(offer);
  const { deposit } = splitDeposit(offer.description);
  const pack = packPrefix(offer);
  return h(
    "div",
    { class: `${className}__prices` },
    price !== undefined &&
      h(
        "span",
        { class: `${className}__regular` },
        h(
          "span",
          { class: `${className}__price` },
          pack !== null && h("span", { class: "pack-prefix" }, `${pack} `),
          formatPrice(price),
        ),
        deposit !== undefined &&
          h("span", { class: `${className}__deposit` }, `+\u00a0${formatPrice(deposit)} Pfand`),
        oldPrice !== undefined &&
          h(
            "s",
            { class: `${className}__old` },
            h("span", { class: "visually-hidden" }, "statt "),
            comparisonPrice(oldPrice),
          ),
      ),
    second !== undefined &&
      h(
        "span",
        {
          class: `${className}__cardprice${price === undefined ? ` ${className}__cardprice--only` : ""}`,
          title: `Preis ${price === undefined ? "nur " : ""}mit ${second.holder}`,
        },
        icon(second.icon),
        // The icon and the title say whose price it is; the words stay for screen readers.
        price === undefined && h("span", { class: `${className}__cardonly` }, "nur"),
        h("span", { class: "visually-hidden" }, ` mit ${second.holder} `),
        formatPrice(second.price),
      ),
    discount !== null &&
      h("span", { class: `chip ${className}__discount` }, `−${String(discount)}\u00a0%`),
  );
}

/** One line of the unit facts: a base price as label and amount, or plain text. */
export interface UnitFact {
  /** "1 kg", "1 l", "pro Stück"; absent for plain text. */
  label?: string;
  /** "4,03 – 5,78 €", or the text. */
  value: string;
  /** The base price with the Kaufland Card. */
  card?: true;
}

const AMOUNT = /^\d+,\d{2}(?: - \d+,\d{2})?$/;

/**
 * Kaufland's base price text as separate facts: "Abtropfgewicht 250 g (1 kg = 9.90)" becomes the
 * text "Abtropfgewicht 250 g" and the price "1 kg" / "9,90 €"; several bracketed prices become
 * one fact each.
 */
export function basePriceFacts(basePrice: string | undefined): UnitFact[] {
  if (!basePrice) return [];
  return germanDecimals(basePrice)
    .split(/[()]|\s\/\s/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const at = part.indexOf(" = ");
      const amount = at < 0 ? "" : part.slice(at + 3);
      return AMOUNT.test(amount)
        ? { label: part.slice(0, at), value: `${amount.replace(" - ", "\u00a0– ")}\u00a0€` }
        : { value: part };
    });
}

const OWN_BASE = /^je (?:1-(kg|l)-.+|(kg|l)|(100 g))$/;

/**
 * The quantity a unit like "je 1-l-Fl.", "je kg" or "je 100 g" stands for. Kaufland names no base
 * price for such offers, because the price is the base price.
 */
export function baseQuantity(unit: string | undefined): string | undefined {
  const match = unit === undefined ? null : OWN_BASE.exec(unit);
  if (!match) return undefined;
  const measure = match[1] ?? match[2];
  return measure ? `1 ${measure}` : match[3];
}

/**
 * The base price of an offer Kaufland names none for, in Kaufland's form: "(1 l = 1.39)". Of a
 * multi-buy offer it is the price of one piece; unknown while nobody names the quantity.
 */
function ownBasePrice(offer: Offer, price: string | undefined): string | undefined {
  const quantity = baseQuantity(offer.unit);
  if (!quantity || price === undefined || offer.packUnknown) return undefined;
  return `(${quantity} = ${price})`;
}

/** What it costs per kilogram, litre or piece: one line per base price. */
export function unitFacts(offer: Offer): UnitFact[] {
  const multi = offer.pack !== undefined;
  const base = offer.basePrice ?? ownBasePrice(offer, multi ? offer.pack?.each : offer.price);
  // The card price of a multi-buy offer is a total as well, and nobody names its price per piece.
  const cardBase = offer.cardBasePrice ?? ownBasePrice(offer, multi ? undefined : offer.cardPrice);
  return [
    ...basePriceFacts(base),
    ...basePriceFacts(cardBase).map((fact) => ({ ...fact, card: true as const })),
  ];
}

function unitFact(fact: UnitFact, className: string): HTMLLIElement {
  const card = fact.card ? "mit Kaufland Card: " : "";
  if (fact.label === undefined) {
    return h(
      "li",
      { class: `${className}__unit` },
      h("span", { class: "unit-fact__text" }, card + fact.value),
    );
  }
  return h(
    "li",
    { class: `${className}__unit` },
    h(
      "span",
      { class: "unit-fact__label" },
      // "1 kg" and "1 l" never break; "pro Anwendung" may.
      fact.label.length <= 6 ? fact.label.replaceAll(" ", "\u00a0") : fact.label,
    ),
    // With the card: the icon before the amount on the card colour, like the card price.
    fact.card
      ? h(
          "span",
          { class: "unit-fact__value unit-fact__value--card", title: "mit Kaufland Card" },
          icon("credit_card"),
          h("span", { class: "visually-hidden" }, card),
          fact.value,
        )
      : h("span", { class: "unit-fact__value" }, fact.value),
  );
}

/** Unit facts and the multi-buy condition: the small print, apart from the description. */
function conditions(offer: Offer, className: string): Child[] {
  const facts = unitFacts(offer);
  const multiBuy = multiBuyText(offer);
  const bonus = bonusText(offer);
  return [
    facts.length > 0 &&
      h("ul", { class: `${className}__units` }, ...facts.map((fact) => unitFact(fact, className))),
    multiBuy && h("p", { class: `${className}__extra` }, multiBuy),
    bonus && h("p", { class: `${className}__extra` }, bonus),
  ];
}

/** `retailer`: name the retailer of a leaflet's offer where offers of several are shown together. */
function head(offer: Offer, className: string, retailer = false): Child[] {
  const names = offerNames(offer);
  const { name } = names;
  const brand = retailer && offer.leaflet ? RETAILER_NAMES[offer.leaflet.retailer] : names.brand;
  const pack = packText(offer);
  const description = splitDeposit(offer.description).text;
  return [
    brand && h("p", { class: `${className}__brand` }, brand),
    h("p", { class: `${className}__name` }, name),
    pack && h("p", { class: `${className}__pack` }, h("span", { class: "pack" }, pack)),
    description && h("p", { class: `${className}__description` }, description),
  ];
}

// ---------- Offers to pick from ----------

export function renderOfferTile(
  offer: Offer,
  onList: boolean,
  full: boolean,
  today: IsoDate,
  onToggle: (offer: Offer) => void,
): HTMLLIElement {
  const { name } = offerNames(offer);
  const discount = discountPercent(offer.price, offer.oldPrice);
  const late = lateStart(offer, today);
  const multi = isMultiBuy(offer);
  const { leaflet } = offer;
  const label = onList ? `${name} vom Zettel nehmen` : `${name} auf den Zettel setzen`;
  const [from, to] = whenText(offer).split(" – ");
  return h(
    "li",
    { class: `zoffer${onList ? " zoffer--picked" : ""}`, "data-key": offer.key },
    h("div", { class: "zoffer__media" }, tilePicture(offer)),
    (discount !== null ||
      late !== null ||
      multi ||
      leaflet?.bonus !== undefined ||
      leaflet?.doubtful === true) &&
      h(
        "p",
        { class: "zoffer__badges" },
        discount !== null &&
          h("span", { class: "zoffer__discount" }, `−${String(discount)}\u00a0%`),
        late !== null && h("span", { class: "zoffer__late" }, `ab ${late}.`),
        multi && h("span", { class: "zoffer__multi" }, "Mehrkauf"),
        leaflet?.bonus && h("span", { class: "zoffer__bonus" }, bonusBadge(leaflet.bonus)),
        leaflet?.doubtful &&
          h(
            "span",
            {
              class: "zoffer__doubt",
              title: `Preis und Grundpreis passen nicht zusammen. ${DOUBT_TEXT}.`,
            },
            "Preis prüfen",
          ),
      ),
    // Direct children: each one sits in its own row of the list's grid (see `.zoffer`).
    ...head(offer, "zoffer"),
    ...conditions(offer, "zoffer"),
    h("div", { class: "zoffer__pricebox" }, prices(offer, "zoffer", false)),
    h(
      "p",
      { class: "zoffer__when" },
      h("span", {}, to === undefined ? from : `${from ?? ""} –`),
      to !== undefined && h("span", {}, to),
      leaflet && h("span", { class: "zoffer__page" }, `· S.\u00a0${String(leaflet.page)}`),
    ),
    // Last in the source, in the picture's corner on screen: the name is read before the button.
    h(
      "button",
      {
        type: "button",
        class: "zoffer__add",
        "aria-pressed": String(onList),
        "aria-label": label,
        title:
          full && !onList
            ? "Der Zettel ist voll."
            : onList
              ? "Vom Zettel nehmen"
              : "Auf den Zettel",
        ...(full && !onList && { disabled: true }),
        on: {
          click: () => {
            onToggle(offer);
          },
        },
      },
      icon(onList ? "check" : "add"),
    ),
  );
}

// ---------- The editable list ----------

export interface ItemHandlers {
  onQuantity(id: string, quantity: number): void;
  onNote(id: string, note: string): void;
  /** Grams or millilitres of an offer sold by weight; undefined when the field is emptied. */
  onWeight(id: string, weight: number | undefined): void;
  onRemove(id: string): void;
  onRefresh(id: string, offer: Offer): void;
}

function statusNote(item: ListItem, status: ItemStatus, handlers: ItemHandlers): Element | null {
  if (status.kind === "ok" || !item.offer) return null;
  if (status.kind === "expired") {
    return h(
      "p",
      { class: "zitem__status zitem__status--expired" },
      icon("event_busy"),
      `Angebot abgelaufen (bis ${weekdayShort(item.offer.salesTo)}, ${formatDay(item.offer.salesTo)})`,
    );
  }
  if (status.kind === "gone") {
    return h(
      "p",
      { class: "zitem__status zitem__status--gone" },
      icon("warning"),
      item.offer.leaflet
        ? "Nicht mehr im importierten Prospekt"
        : "Nicht mehr unter den Angeboten dieser Filiale",
    );
  }
  const { current } = status;
  const now =
    current.price !== undefined && current.price !== item.offer.price
      ? `Preis geändert: jetzt ${formatPrice(current.price)}`
      : `Angebot geändert: ${salesText(current)}`;
  return h(
    "p",
    { class: "zitem__status zitem__status--changed" },
    icon("info"),
    now,
    h(
      "button",
      {
        type: "button",
        class: "btn btn--xs btn--text",
        on: {
          click: () => {
            handlers.onRefresh(item.id, current);
          },
        },
      },
      "Übernehmen",
    ),
  );
}

function quantityControl(item: ListItem, name: string, handlers: ItemHandlers): HTMLDivElement {
  const step = (delta: number, label: string, symbol: IconName, disabled: boolean) =>
    h(
      "button",
      {
        type: "button",
        class: "zqty__step",
        "aria-label": `${label}: ${name}`,
        "data-focus": `${item.id}:${symbol}`,
        ...(disabled && { disabled: true }),
        on: {
          click: () => {
            handlers.onQuantity(item.id, item.quantity + delta);
          },
        },
      },
      icon(symbol),
    );
  return h(
    "div",
    { class: "zqty" },
    step(-1, "Weniger", "remove", item.quantity <= 1),
    h(
      "span",
      { class: "zqty__value", "aria-label": `Anzahl ${String(item.quantity)}` },
      `${String(item.quantity)}×`,
    ),
    step(1, "Mehr", "add", item.quantity >= MAX_QUANTITY),
  );
}

/**
 * What an offer sold by weight comes to: "500 g: ca. 2,99 €", or what is missing for it. Null
 * for every other entry: its price is on the tile already.
 */
export function weightCost(item: ListItem, today: IsoDate): string | null {
  const measure = item.offer ? measureOf(item.offer) : null;
  if (!measure) return null;
  const cost = itemCost(item, today);
  if (cost.kind === "unpriced") return null;
  if (cost.kind === "unweighed") {
    return measure.unit === "g"
      ? "Gewicht eintragen, dann zählt der Preis zur Summe."
      : "Menge eintragen, dann zählt der Preis zur Summe.";
  }
  const amount = `${String(item.weight ?? 0)}\u00a0${measure.unit}`;
  const times = item.quantity > 1 ? `${String(item.quantity)}\u00a0×\u00a0` : "";
  return `${times}${amount}: ca.\u00a0${formatCents(cost.cents)}`;
}

function weightField(item: ListItem, name: string, handlers: ItemHandlers): HTMLElement | null {
  const measure = item.offer ? measureOf(item.offer) : null;
  if (!measure) return null;
  const id = `zweight-${item.id}`;
  const what = measure.unit === "g" ? "Gewicht in Gramm" : "Menge in Millilitern";
  return h(
    "label",
    { class: "zitem__weight", for: id, title: what },
    h("span", { class: "visually-hidden" }, `${what}: ${name}`),
    h("input", {
      id,
      type: "number",
      inputmode: "numeric",
      min: "1",
      max: String(MAX_WEIGHT),
      step: "1",
      placeholder: measure.unit === "g" ? "Gramm" : "ml",
      value: item.weight === undefined ? "" : String(item.weight),
      autocomplete: "off",
      on: {
        change: (event) => {
          const value = Number((event.target as HTMLInputElement).value);
          handlers.onWeight(item.id, Number.isFinite(value) && value >= 1 ? value : undefined);
        },
      },
    }),
    h("span", { class: "zitem__weight-unit", "aria-hidden": "true" }, measure.unit),
  );
}

/** "erst ab Do." next to the days of an offer that starts later than its week. */
function lateMark(offer: Offer, today: IsoDate): HTMLElement | null {
  const late = lateStart(offer, today);
  return late === null ? null : h("span", { class: "late-mark" }, `erst ab ${late}.`);
}

export function renderItem(
  item: ListItem,
  status: ItemStatus,
  handlers: ItemHandlers,
  today: IsoDate,
): HTMLLIElement {
  const { offer } = item;
  const name = offer ? offerNames(offer).name : (item.text ?? "");
  const noteId = `znote-${item.id}`;
  const cost = weightCost(item, today);
  const weight = weightField(item, name, handlers);
  return h(
    "li",
    { class: `zitem zitem--${status.kind}${offer ? "" : " zitem--text"}`, "data-id": item.id },
    offer
      ? picture(offer, 72, "zitem__thumb")
      : h("span", { class: "zitem__thumb zitem__thumb--empty" }, icon("format_list_bulleted")),
    h(
      "div",
      { class: "zitem__body" },
      ...(offer
        ? [
            ...head(offer, "zitem", true),
            prices(offer, "zitem"),
            ...conditions(offer, "zitem"),
            h(
              "p",
              { class: "zitem__when" },
              icon("schedule"),
              whenText(offer),
              offer.leaflet && ` · ${pageText(offer.leaflet)}`,
              lateMark(offer, today),
            ),
            offer.leaflet?.doubtful &&
              h("p", { class: "zitem__status zitem__status--doubt" }, icon("warning"), DOUBT_TEXT),
          ]
        : [h("p", { class: "zitem__name" }, name)]),
      cost !== null && h("p", { class: "zitem__cost", "data-cost": item.id }, cost),
      statusNote(item, status, handlers),
    ),
    h(
      "div",
      { class: `zitem__edit${weight ? " zitem__edit--weight" : ""}` },
      quantityControl(item, name, handlers),
      weight,
      h(
        "label",
        { class: "zitem__note", for: noteId },
        h("span", { class: "visually-hidden" }, `Notiz zu ${name}`),
        h("input", {
          id: noteId,
          type: "text",
          maxlength: String(MAX_NOTE),
          placeholder: "Notiz",
          value: item.note,
          autocomplete: "off",
          on: {
            change: (event) => {
              handlers.onNote(item.id, (event.target as HTMLInputElement).value);
            },
          },
        }),
      ),
      h(
        "button",
        {
          type: "button",
          class: "zitem__remove",
          "aria-label": `${name} vom Zettel nehmen`,
          "data-focus": `${item.id}:delete`,
          on: {
            click: () => {
              handlers.onRemove(item.id);
            },
          },
        },
        icon("delete"),
      ),
    ),
  );
}

export function renderGroupTitle(title: string, count: number): HTMLHeadingElement {
  return h(
    "h4",
    { class: "zgroup__title" },
    icon(departmentIcon(title)),
    title,
    h("span", { class: "zgroup__count" }, String(count)),
  );
}
