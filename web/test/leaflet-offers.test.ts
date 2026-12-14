import { describe, expect, it } from "vitest";
import { NO_DEPARTMENT, departmentOf, filterOffers, isMultiBuy } from "../src/offers";
import { toLeaflet } from "../src/prospekt/leaflet";
import { basePriceText, leafletOffers } from "../src/prospekt/offers";
import type { LeafletOffer, Retailer } from "../src/prospekt/parse";
import {
  addOffer,
  emptyList,
  groupSources,
  itemStatus,
  parseList,
  sourceOf,
  type ListItem,
} from "../src/shopping";
import { bonusBadge, bonusText, multiBuyText, secondPrice, whenText } from "../src/ui/shopping";

const box = { x: 0, y: 0, width: 10, height: 10 };
/** A value of `undefined` leaves the field out, as the parser does. */
const read = (
  retailer: Retailer,
  name: string,
  extra: { [K in keyof LeafletOffer]?: LeafletOffer[K] | undefined } = {},
): LeafletOffer =>
  Object.fromEntries(
    Object.entries({
      retailer,
      page: 4,
      name,
      price: "1.29",
      box,
      validFrom: "2026-12-07",
      validTo: "2026-12-12",
      ...extra,
    }).filter(([, value]) => value !== undefined),
  ) as unknown as LeafletOffer;
const convert = (offers: LeafletOffer[], retailer: Retailer = "netto") =>
  leafletOffers(
    toLeaflet(
      {
        retailer,
        pages: 20,
        offers,
        unparsed: [],
        skippedPages: [],
        regularPages: [],
        onlineOnly: 0,
      },
      "a.pdf",
      "2026-12-08",
    ),
  );

describe("prices for several pieces", () => {
  it("are the offer's note, and make it a multi-buy offer", () => {
    const [crate, plain] = convert([
      read("netto", "Malzbräu", {
        price: "12.99",
        tiers: [
          { from: 2, unit: "Kisten", price: "11.99", appPrice: "10.99" },
          { from: 3, unit: "Kisten", price: "10.99" },
        ],
      }),
      read("netto", "Landbrot"),
    ]);
    expect(crate && multiBuyText(crate)).toBe(
      "ab 2 Kisten je 11,99 € (mit App 10,99 €); ab 3 Kisten je 10,99 €",
    );
    expect(crate && isMultiBuy(crate)).toBe(true);
    expect(plain && multiBuyText(plain)).toBeNull();
    expect(plain && isMultiBuy(plain)).toBe(false);
  });
});

describe("gift cards", () => {
  it("get a category of their own, by name or by the page's heading", () => {
    const [byName, byHeading, sausage] = convert([
      read("netto", "Bahnland Geschenkkarte"),
      read("netto", "Spielewelt Karte", { section: "Karten" }),
      read("netto", "Bratwurst"),
    ]);
    expect(byName && departmentOf(byName)).toBe("Geschenkkarten, Gutscheine");
    expect(byHeading && departmentOf(byHeading)).toBe("Geschenkkarten, Gutscheine");
    expect(sausage && departmentOf(sausage)).not.toBe("Geschenkkarten, Gutscheine");
  });
});

describe("basePriceText", () => {
  it("turns Netto's base prices into the site's form", () => {
    expect(basePriceText("(4.98 / kg)")).toBe("(1 kg = 4.98)");
    expect(basePriceText("(1.33 / l)")).toBe("(1 l = 1.33)");
    expect(basePriceText("(3.98 – 5.98 / kg)")).toBe("(1 kg = 3.98 - 5.98)");
    expect(basePriceText("(1.- / kg)")).toBe("(1 kg = 1.00)");
    expect(basePriceText("(0.79 / 100 g)")).toBe("(100 g = 0.79)");
    expect(basePriceText("(0.20 / WL)")).toBe("(1 WL = 0.20)");
  });

  it("leaves REWE's form as it is", () => {
    expect(basePriceText("(1 kg = 2.22)")).toBe("(1 kg = 2.22)");
  });
});

describe("leafletOffers", () => {
  it("fills the site's offer from what the leaflet prints", () => {
    const [offer, ...more] = convert([
      read("netto", "Hofgut Vollmilch", {
        description: "3,5 % Fett",
        unit: "1 Liter",
        basePrice: "(0.99 / l)",
        price: "0.99",
        oldPrice: "1.19",
        appPrice: "0.89",
        priceCheck: "confirmed",
      }),
    ]);
    expect(more).toEqual([]);
    expect(offer).toEqual({
      key: "netto|hofgut vollmilch|1 liter|0.99|2026-12-07",
      klNr: "",
      title: "",
      subtitle: "Hofgut Vollmilch",
      description: "3,5 % Fett",
      price: "0.99",
      oldPrice: "1.19",
      unit: "1 Liter",
      basePrice: "(1 l = 0.99)",
      multiBuy: [],
      salesFrom: "2026-12-07",
      salesTo: "2026-12-12",
      sections: [],
      department: "Molkereiprodukte, Fette",
      leaflet: { retailer: "netto", page: 4, appPrice: "0.89" },
    });
  });

  it("marks what only a leaflet says", () => {
    const [doubt, payback] = convert([
      read("netto", "Schinken", { priceCheck: "contradicted" }),
      read("netto", "Kaffee", { paybackPrice: "3.99", price: "4.99" }),
    ]);
    expect(doubt?.leaflet).toEqual({ retailer: "netto", page: 4, doubtful: true });
    expect(payback?.leaflet?.paybackPrice).toBe("3.99");
  });

  it("passes on the credit of the bonus programme", () => {
    const [bonus, plain] = convert([
      read("rewe", "Bergkäse", { bonus: "0,10 €" }),
      read("rewe", "Almsalami"),
    ]);
    expect(bonus?.leaflet?.bonus).toBe("0,10 €");
    expect(bonus && bonusText(bonus)).toBe("REWE Bonus: 0,10\u00a0€ Guthaben");
    expect(plain && bonusText(plain)).toBeNull();
    const [points] = convert([read("netto", "Landbrot", { bonus: "1.000 Punkte" })]);
    expect(points && bonusText(points)).toBe("PAYBACK: 1.000\u00a0Extra°Punkte");
    expect(bonusBadge("20 Punkte")).toBe("+20\u00a0°Punkte");
    expect(bonusBadge("0,10 €")).toBe("Bonus 0,10\u00a0€");
    const all = {
      query: "",
      department: null,
      group: null,
      week: null,
      start: null,
      sort: "name" as const,
    };
    const offers = [bonus, plain].filter((o) => o !== undefined);
    expect(
      filterOffers(offers, { ...all, bonus: true }, "2026-12-07").map((o) => o.subtitle),
    ).toEqual(["Bergkäse"]);
    expect(filterOffers(offers, all, "2026-12-07")).toHaveLength(2);
  });

  it("gives offers without days of their own the leaflet's", () => {
    const [week, permanent, open, late] = convert([
      read("netto", "Landbrot"),
      read("netto", "Dauerware", { validFrom: undefined, validTo: undefined, permanent: true }),
      read("netto", "Vorverkauf", { validFrom: "2026-12-05", validTo: undefined }),
      read("netto", "Feuerwerk", { validFrom: "2026-12-29", validTo: undefined }),
    ]);
    expect([week?.salesFrom, week?.salesTo]).toEqual(["2026-12-07", "2026-12-12"]);
    expect([permanent?.salesFrom, permanent?.salesTo]).toEqual(["2026-12-07", "2026-12-12"]);
    expect(permanent?.leaflet?.permanent).toBe(true);
    expect([open?.salesFrom, open?.salesTo]).toEqual(["2026-12-05", "2026-12-12"]);
    // Never a sale that ends before it starts.
    expect([late?.salesFrom, late?.salesTo]).toEqual(["2026-12-29", "2026-12-29"]);
  });

  it("gives the same offer the same key again and different offers different keys", () => {
    const first = convert([read("rewe", "Senf", { unit: "je 200-ml-Glas" })], "rewe");
    const again = convert([read("rewe", "Senf", { unit: "je 200-ml-Glas", page: 9 })], "rewe");
    expect(again[0]?.key).toBe(first[0]?.key);
    const keys = convert(
      [
        read("rewe", "Senf", { unit: "je 200-ml-Glas" }),
        read("rewe", "Senf", { unit: "je 500-ml-Glas" }),
        read("rewe", "Senf", { unit: "je 200-ml-Glas", price: "0.99" }),
        read("rewe", "Senf", { unit: "je 200-ml-Glas" }),
      ],
      "rewe",
    ).map((o) => o.key);
    expect(new Set(keys).size).toBe(3);
    expect(keys).toHaveLength(3);
  });

  it("leaves offers nothing can be said about without a category", () => {
    const [offer] = convert([read("netto", "Xyzzy Quux")]);
    expect(offer?.department).toBeUndefined();
    expect(offer && departmentOf(offer)).toBe(NO_DEPARTMENT);
  });

  it("takes the category from the page's heading when the texts say nothing", () => {
    const [produce, meat, texts, unknown] = convert([
      read("netto", "Xyzzy Quux", { section: "WEW-Obst/Gemüse/Pflanzen" }),
      read("netto", "Xyzzy Quux", { section: "Fleisch & Wurst", price: "2.00" }),
      read("netto", "Hofgut Vollmilch", { section: "Getränke" }),
      read("netto", "Xyzzy Quux", { section: "Knüller der Woche", price: "3.00" }),
    ]);
    expect(produce?.department).toBe("Obst, Gemüse, Pflanzen");
    expect(meat?.department).toBe("Fleisch, Geflügel, Wurst");
    expect(texts?.department).toBe("Molkereiprodukte, Fette");
    expect(unknown?.department).toBeUndefined();
  });

  it("takes what the store bakes for bread, whatever it is filled with", () => {
    const [baked, shelf] = convert([
      read("netto", "Käse-Laugen Breze", { section: "Bake-Off" }),
      read("netto", "Käse-Laugen Breze", { section: "Knüller der Woche", price: "2.00" }),
    ]);
    expect(baked?.department).toBe("Grundnahrungsmittel");
    expect(shelf?.department).toBe("Molkereiprodukte, Fette");
  });

  it("can be searched and sorted like the site's offers", () => {
    const offers = convert([
      read("netto", "Landbrot", { price: "1.29", oldPrice: "1.49" }),
      read("netto", "Butterkekse", { price: "0.99", oldPrice: "1.99" }),
    ]);
    const filter = {
      query: "",
      department: null,
      group: null,
      week: null,
      start: null,
      sort: "rabatt" as const,
    };
    expect(filterOffers(offers, filter, "2026-12-08").map((o) => o.subtitle)).toEqual([
      "Butterkekse",
      "Landbrot",
    ]);
    expect(filterOffers(offers, { ...filter, query: "brot" }, "2026-12-08")).toHaveLength(1);
    expect(filterOffers(offers, filter, "2026-12-13")).toEqual([]);
  });
});

describe("leaflet offers on the list", () => {
  const [milk, ham] = convert([
    read("netto", "Hofgut Vollmilch", { appPrice: "0.89", permanent: true }),
    read("netto", "Schinken", { priceCheck: "contradicted", paybackPrice: "0.99" }),
  ]);
  const [mustard] = convert([read("rewe", "Senf")], "rewe");
  if (!milk || !ham || !mustard) throw new Error("fixture");

  it("survive being stored", () => {
    let list = emptyList();
    list = addOffer(list, milk, "a");
    list = addOffer(list, ham, "b");
    const back = parseList(JSON.stringify(list));
    expect(back.items.map((item) => item.offer)).toEqual([milk, ham]);
  });

  it("lose a leaflet mark that is not what was written", () => {
    const stored = (leaflet: unknown) =>
      parseList(
        JSON.stringify({
          store: null,
          items: [{ id: "a", quantity: 1, note: "", offer: { ...milk, leaflet } }],
          layout: "kacheln",
          split: true,
        }),
      ).items[0]?.offer?.leaflet;
    expect(stored({ retailer: "aldi", page: 1 })).toBeUndefined();
    expect(stored({ retailer: "rewe", page: "1" })).toBeUndefined();
    expect(stored({ retailer: "rewe", page: 2, appPrice: "<b>", doubtful: "yes" })).toEqual({
      retailer: "rewe",
      page: 2,
    });
    expect(stored({ retailer: "rewe", page: 2, bonus: "<b>" })).toEqual({
      retailer: "rewe",
      page: 2,
    });
    expect(stored({ retailer: "rewe", page: 2, bonus: "0,10 €" })).toEqual({
      retailer: "rewe",
      page: 2,
      bonus: "0,10 €",
    });
  });

  it("are grouped by retailer, Kaufland first and own entries last", () => {
    const kaufland = { ...milk, key: "123|2026-12-07" };
    delete (kaufland as { leaflet?: unknown }).leaflet;
    const items: ListItem[] = [
      { id: "1", quantity: 1, note: "", text: "Zeitung" },
      { id: "2", quantity: 1, note: "", offer: ham },
      { id: "3", quantity: 1, note: "", offer: mustard },
      { id: "4", quantity: 1, note: "", offer: kaufland },
      { id: "5", quantity: 1, note: "", offer: milk },
    ];
    expect(items.map(sourceOf)).toEqual([null, "netto", "rewe", "kaufland", "netto"]);
    expect(
      groupSources(items).map((group) => [group.source, group.items.map((i) => i.id)]),
    ).toEqual([
      ["kaufland", ["4"]],
      ["rewe", ["3"]],
      ["netto", ["2", "5"]],
      [null, ["1"]],
    ]);
  });

  it("are compared with their own leaflet", () => {
    const item: ListItem = { id: "2", quantity: 1, note: "", offer: ham };
    const current = new Map([[ham.key, ham]]);
    expect(itemStatus(item, current, "2026-12-08")).toEqual({ kind: "ok" });
    expect(itemStatus(item, new Map(), "2026-12-08")).toEqual({ kind: "gone" });
    expect(itemStatus(item, null, "2026-12-08")).toEqual({ kind: "ok" });
    expect(itemStatus(item, current, "2026-12-13")).toEqual({ kind: "expired" });
  });

  it("show whose the second price is", () => {
    expect(secondPrice(milk)).toEqual({
      price: "0.89",
      holder: "Netto-App",
      short: "App",
      icon: "devices",
    });
    expect(secondPrice(ham)).toMatchObject({ price: "0.99", holder: "PAYBACK" });
    expect(secondPrice(mustard)).toBeUndefined();
    expect(secondPrice({ ...mustard, cardPrice: "0.79" })?.holder).toBe("Kaufland Card");
  });

  it("show no days for the regular assortment", () => {
    expect(whenText(milk)).toBe("Dauerhaft im Sortiment");
    expect(whenText(ham)).toBe("Mo, 07.12. – Sa, 12.12.");
  });
});
