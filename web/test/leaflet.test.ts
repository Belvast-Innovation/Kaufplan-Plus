import { describe, expect, it } from "vitest";
import {
  doubtful,
  isExpired,
  loadLeaflets,
  marketOf,
  parseStored,
  removeLeaflet,
  saveLeaflet,
  toLeaflet,
  type ImportedLeaflet,
  type Records,
} from "../src/prospekt/leaflet";
import type { LeafletOffer, LeafletResult } from "../src/prospekt/parse";

const box = { x: 10, y: 20, width: 100, height: 40 };
const offer = (name: string, extra: Partial<LeafletOffer> = {}): LeafletOffer => ({
  retailer: "netto",
  page: 1,
  name,
  price: "1.29",
  box,
  ...extra,
});
const week = { validFrom: "2026-12-07", validTo: "2026-12-12" };
const result = (offers: LeafletOffer[]): LeafletResult => ({
  retailer: "netto",
  pages: 12,
  offers,
  unparsed: [{ page: 3, kind: "price", text: "2.99" }],
  skippedPages: [9],
  regularPages: [5, 6],
  onlineOnly: 1,
});

/** Records in memory, as the browser's database keeps them: one per key. */
function memory(initial: unknown[] = []): Records & { values: Map<string, unknown> } {
  const values = new Map<string, unknown>(
    initial.map((value, i) => [
      typeof (value as { retailer?: unknown }).retailer === "string"
        ? (value as { retailer: string }).retailer
        : String(i),
      value,
    ]),
  );
  return {
    values,
    all: () => Promise.resolve([...values.values()]),
    put: (key, value) => {
      values.set(key, value);
      return Promise.resolve();
    },
    delete: (key) => {
      values.delete(key);
      return Promise.resolve();
    },
  };
}

describe("toLeaflet", () => {
  it("takes the week from the offers that have both days", () => {
    const leaflet = toLeaflet(
      result([
        offer("Landbrot", week),
        offer("Wochenendbraten", { validFrom: "2026-12-10", validTo: "2026-12-12" }),
        offer("Vorverkauf", { validFrom: "2026-12-05" }),
        offer("Dauerware", { permanent: true }),
      ]),
      "prospekt.pdf",
      "2026-12-07",
    );
    expect(leaflet).toMatchObject({
      version: 1,
      retailer: "netto",
      importedOn: "2026-12-07",
      validFrom: "2026-12-07",
      validTo: "2026-12-12",
      pages: 12,
      skippedPages: [9],
      onlineOnly: 1,
    });
    expect(leaflet.offers).toHaveLength(4);
    expect(leaflet.market).toBeUndefined();
  });

  it("keeps the name of the chain whose layout the leaflet has", () => {
    const leaflet = toLeaflet(
      { ...result([offer("Landbrot", week)]), retailer: "edeka", chain: "CAP-Markt" },
      "handzettel.pdf",
      "2026-12-07",
    );
    expect(leaflet.chain).toBe("CAP-Markt");
  });

  it("has no week when no offer is dated", () => {
    const leaflet = toLeaflet(
      result([offer("Dauerware", { permanent: true })]),
      "a.pdf",
      "2026-12-07",
    );
    expect(leaflet.validFrom).toBeUndefined();
    expect(leaflet.validTo).toBeUndefined();
  });
});

describe("marketOf", () => {
  it("reads the store from REWE's file name", () => {
    expect(marketOf("rewe", "REWE Markt GmbH - rewe_2026_wk50_840183.pdf")).toBe("840183");
    expect(marketOf("rewe", "rewe_2027_wk1_1234.PDF")).toBe("1234");
  });

  it("reads nothing from a renamed file or another retailer's", () => {
    expect(marketOf("rewe", "Prospekt.pdf")).toBeUndefined();
    expect(marketOf("rewe", "rewe_2026_wk50_840183 (1).pdf")).toBeUndefined();
    expect(marketOf("netto", "rewe_2026_wk50_840183.pdf")).toBeUndefined();
  });
});

describe("isExpired", () => {
  const leaflet = toLeaflet(result([offer("Landbrot", week)]), "a.pdf", "2026-12-07");

  it("keeps a leaflet through its last day and not a day longer", () => {
    expect(isExpired(leaflet, "2026-12-12")).toBe(false);
    expect(isExpired(leaflet, "2026-12-13")).toBe(true);
  });

  it("keeps an undated leaflet for a week", () => {
    const undated = toLeaflet(result([offer("Dauerware")]), "a.pdf", "2026-12-28");
    expect(isExpired(undated, "2027-01-04")).toBe(false);
    expect(isExpired(undated, "2027-01-05")).toBe(true);
  });
});

describe("doubtful", () => {
  it("lists the offers whose base price contradicts the price", () => {
    const leaflet = toLeaflet(
      result([
        offer("Landbrot", { priceCheck: "confirmed" }),
        offer("Schinken", { priceCheck: "contradicted" }),
        offer("Senf"),
      ]),
      "a.pdf",
      "2026-12-07",
    );
    expect(doubtful(leaflet).map((o) => o.name)).toEqual(["Schinken"]);
  });
});

describe("stored leaflets", () => {
  const leaflet: ImportedLeaflet = toLeaflet(
    result([offer("Landbrot", { ...week, oldPrice: "1.79", unit: "1000 g" })]),
    "a.pdf",
    "2026-12-07",
  );

  it("come back as they were saved", async () => {
    const records = memory();
    await saveLeaflet(records, leaflet);
    const loaded = await loadLeaflets(records, "2026-12-08");
    expect(loaded.get("netto")).toEqual(leaflet);
    expect(loaded.size).toBe(1);
  });

  it("replace the retailer's earlier leaflet", async () => {
    const records = memory();
    await saveLeaflet(records, leaflet);
    await saveLeaflet(records, { ...leaflet, importedOn: "2026-12-08" });
    expect(records.values.size).toBe(1);
    expect((await loadLeaflets(records, "2026-12-08")).get("netto")?.importedOn).toBe("2026-12-08");
  });

  it("are deleted once expired", async () => {
    const records = memory([leaflet]);
    expect((await loadLeaflets(records, "2026-12-13")).size).toBe(0);
    expect(records.values.size).toBe(0);
  });

  it("are deleted on request", async () => {
    const records = memory([leaflet]);
    await removeLeaflet(records, "netto");
    expect(records.values.size).toBe(0);
  });

  it("are dropped when the record is not what was written", async () => {
    const broken = [
      { ...leaflet, version: 2 },
      { ...leaflet, retailer: "aldi" },
      { ...leaflet, importedOn: "gestern" },
      { ...leaflet, offers: [{ ...leaflet.offers[0], price: "<b>1</b>" }] },
      { ...leaflet, offers: [{ ...leaflet.offers[0], retailer: "rewe" }] },
      { ...leaflet, offers: [{ ...leaflet.offers[0], box: { x: 1 } }] },
      { ...leaflet, offers: [{ ...leaflet.offers[0], name: 7 }] },
      { ...leaflet, offers: [{ ...leaflet.offers[0], validTo: "12.12." }] },
      { ...leaflet, offers: "none" },
      null,
      "netto",
    ];
    for (const value of broken) expect(parseStored(value)).toBeUndefined();
    const records = memory([broken[0]]);
    expect((await loadLeaflets(records, "2026-12-08")).size).toBe(0);
    expect(records.values.size).toBe(0);
  });

  it("keep the credit of the bonus programme as the parser writes it", () => {
    const [first] = leaflet.offers;
    const withBonus = (bonus: unknown) => ({
      ...leaflet,
      offers: [{ ...first, bonus }, ...leaflet.offers.slice(1)],
    });
    expect(parseStored(withBonus("0,10 €"))?.offers[0]?.bonus).toBe("0,10 €");
    expect(parseStored(withBonus("10 %"))?.offers[0]?.bonus).toBe("10 %");
    expect(parseStored(withBonus("1.000 Punkte"))?.offers[0]?.bonus).toBe("1.000 Punkte");
    for (const bad of [0.1, "<b>1 €</b>", "viel", "0.10 €", "20 <i>Punkte</i>"]) {
      expect(parseStored(withBonus(bad))).toBeUndefined();
    }
  });

  it("keep the prices for several pieces, and nothing else in their place", () => {
    const [first] = leaflet.offers;
    const withTiers = (tiers: unknown) => ({
      ...leaflet,
      offers: [{ ...first, tiers }, ...leaflet.offers.slice(1)],
    });
    const good = [{ from: 2, unit: "Kisten", price: "11.99", appPrice: "10.99" }];
    expect(parseStored(withTiers(good))?.offers[0]?.tiers).toEqual(good);
    for (const bad of [
      "ab 2",
      [{ from: 1, unit: "Kisten", price: "11.99" }],
      [{ from: 2, unit: "<b>Kisten</b>", price: "11.99" }],
      [{ from: 2, unit: "Kisten", price: "billig" }],
    ]) {
      expect(parseStored(withTiers(bad))).toBeUndefined();
    }
  });

  it("lose fields of the wrong kind, not the whole leaflet", () => {
    const loose = parseStored({
      ...leaflet,
      market: "../x",
      validTo: 5,
      skippedPages: [2, "3"],
      unparsed: [{ page: 1, kind: "price", text: "0.99" }, { page: "x" }],
      onlineOnly: "many",
    });
    expect(loose).toMatchObject({ skippedPages: [2], onlineOnly: 0 });
    expect(loose?.unparsed).toEqual([{ page: 1, kind: "price", text: "0.99" }]);
    expect(loose?.market).toBeUndefined();
    expect(loose?.validTo).toBeUndefined();
  });

  it("keep the name of a chain of the retailer and no other", () => {
    const edeka = {
      ...leaflet,
      retailer: "edeka",
      offers: leaflet.offers.map((o) => ({ ...o, retailer: "edeka" })),
    };
    expect(parseStored({ ...edeka, chain: "Scheck-in Center" })?.chain).toBe("Scheck-in Center");
    expect(parseStored({ ...edeka, chain: "<b>Markt</b>" })?.chain).toBeUndefined();
    expect(parseStored({ ...leaflet, chain: "CAP-Markt" })?.chain).toBeUndefined();
  });
});
