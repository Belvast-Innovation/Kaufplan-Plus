import { describe, expect, it } from "vitest";
import {
  assign,
  checkPrice,
  detectRetailer,
  parseLeaflet,
  type Fragment,
  type LeafletPage,
} from "../src/prospekt/parse";

// Hand-made pages in the manner of the two leaflets; the products are invented.

function frag(x: number, y: number, size: number, font: string, text: string): Fragment {
  return { x, y, size, font, text, width: text.length * size * 0.5 };
}

const BODY = "UnitRoundedOT";
const BOLD = "UnitRoundedOT-Black";
const DIGITS = "REWEPreisschrift";

/** A tile as REWE prints it: a text column, the price right of it at the column's foot. */
function reweTile(
  x: number,
  top: number,
  lines: [bold: boolean, text: string][],
  price: string,
  priceAt = 80,
) {
  const items = lines.map(([bold, text], i) => frag(x, top - i * 9, 7.5, bold ? BOLD : BODY, text));
  const foot = top - (lines.length - 1) * 9;
  const [euros = "", cents = ""] = price.split(".");
  items.push(frag(x + priceAt, foot + 3, 41, DIGITS, `${euros}.`));
  items.push(frag(x + priceAt + 17, foot + 12, 28.7, DIGITS, cents));
  return items;
}

const NAME = "FrankfurterEF-Medium";
const TEXT = "HelveticaNeueLTStd-Roman";

/** A tile as Netto prints it: name, details, base price; the price below. */
function nettoTile(
  x: number,
  top: number,
  name: string[],
  details: string[],
  price: string,
  old?: string,
) {
  const items: Fragment[] = [];
  let y = top;
  for (const line of name) items.push(frag(x, (y -= 10), 9, NAME, line));
  for (const line of details) items.push(frag(x, (y -= 9), 7.5, TEXT, line));
  const [euros = "", cents = ""] = price.split(".");
  items.push(frag(x - 8, y - 57, 37, NAME, `${euros}.`));
  items.push(frag(x + 15, y - 46, 21.6, NAME, cents));
  if (old) items.push(frag(x + 32, y - 64, 8, NAME, old));
  return items;
}

const page = (items: Fragment[], n = 1): LeafletPage => ({ page: n, items });

describe("a leaflet in REWE's layout", () => {
  const header = [
    frag(15, 952, 8, BODY, "50. Woche 2026."),
    frag(74, 952, 8, BOLD, "Gültig ab 07.12.2026"),
  ];
  const noodles = reweTile(
    18,
    760,
    [
      [true, "Nudelhof"],
      [true, "Bandnudeln"],
      [false, "versch. Sorten,"],
      [false, "je 500-g-Pckg."],
      [false, "(1 kg = 2.98)"],
    ],
    "1.49",
  );
  const cheese = reweTile(
    171,
    760,
    [
      [true, "Almkäse"],
      [false, "je 100 g"],
    ],
    "0.99",
  );

  it("pairs every text column with the price right of it", () => {
    const result = parseLeaflet([page([...header, ...noodles, ...cheese])], "rewe");
    expect(result.unparsed).toEqual([]);
    expect(result.offers.map((o) => [o.name, o.price])).toEqual([
      ["Nudelhof Bandnudeln", "1.49"],
      ["Almkäse", "0.99"],
    ]);
  });

  it("reads description, pack size, base price and the week", () => {
    const [offer] = parseLeaflet([page([...header, ...noodles])], "rewe").offers;
    expect(offer).toMatchObject({
      retailer: "rewe",
      page: 1,
      description: "versch. Sorten",
      unit: "je 500-g-Pckg.",
      basePrice: "(1 kg = 2.98)",
      validFrom: "2026-12-07",
      validTo: "2026-12-12",
    });
    expect(offer?.box.width).toBeGreaterThan(80);
  });

  it("keeps a pack size with a decimal comma whole", () => {
    const beer = reweTile(
      18,
      500,
      [
        [true, "Hofbräu Hell"],
        [false, "je 20 x 0,5-l-Fl.-Kasten"],
        [false, "(1 l = 1.50)"],
      ],
      "14.99",
    );
    expect(parseLeaflet([page(beer)], "rewe").offers[0]?.unit).toBe("je 20 x 0,5-l-Fl.-Kasten");
  });

  it("takes the first pack size of an offer of two products", () => {
    const sweets = reweTile(
      18,
      500,
      [
        [true, "Zuckerwerk"],
        [true, "Fruchtgummi"],
        [false, "je 160-g-Btl. (1 kg = 4.13)"],
        [true, "oder Lakritz"],
        [false, "je 175-g-Btl. (1 kg = 3.77)"],
      ],
      "0.66",
    );
    const [offer] = parseLeaflet([page(sweets)], "rewe").offers;
    expect(offer).toMatchObject({
      name: "Zuckerwerk Fruchtgummi oder Lakritz",
      unit: "je 160-g-Btl.",
      basePrice: "(1 kg = 4.13)",
      description: "je 175-g-Btl. (1 kg = 3.77)",
    });
  });

  it("reads the former price above the price", () => {
    const items = [...noodles, frag(103, 760, 16, BOLD, "2.29")];
    expect(parseLeaflet([page(items)], "rewe").offers[0]?.oldPrice).toBe("2.29");
  });

  it("does not take a large former price for the price", () => {
    // 23 pt above a price of 57 pt, as on the tiles with a crossed-out price
    const pasta = [
      frag(243, 719, 7.5, BOLD, "Pastaio"),
      frag(243, 710, 7.5, BOLD, "Penne"),
      frag(243, 701, 7.5, BODY, "je 500-g-Pckg."),
      frag(243, 692, 7.5, BODY, "(1 kg = 2.22)"),
      frag(232, 646.6, 23, BOLD, "2.69"),
      frag(232.6, 595.5, 57, DIGITS, "1."),
      frag(254.3, 608, 39.9, DIGITS, "11"),
    ];
    const result = parseLeaflet([page(pasta)], "rewe");
    expect(result.unparsed).toEqual([]);
    expect(result.offers.map((o) => [o.name, o.price, o.oldPrice])).toEqual([
      ["Pastaio Penne", "1.11", "2.69"],
    ]);
  });

  it("never takes a lower number for the former price", () => {
    const items = [...noodles, frag(103, 760, 16, BOLD, "0.99")];
    expect(parseLeaflet([page(items)], "rewe").offers[0]?.oldPrice).toBeUndefined();
  });

  it("gives a price to the text left of it, not to the nearer text right of it", () => {
    // Wide tiles: each price stands 50 pt right of its text and 26 pt left of the next text.
    const wide = (x: number, name: string, price: string) =>
      reweTile(
        x,
        760,
        [
          [true, name],
          [false, "je Topf"],
        ],
        price,
        150,
      );
    const items = [...wide(18, "Basilikum", "1.49"), ...wide(240, "Gartenkresse", "1.11")];
    const result = parseLeaflet([page(items)], "rewe");
    expect(result.unparsed).toEqual([]);
    expect(result.offers.map((o) => [o.name, o.price])).toEqual([
      ["Basilikum", "1.49"],
      ["Gartenkresse", "1.11"],
    ]);
  });

  it("reports a price without text and text without a price", () => {
    const lonely = [frag(400, 300, 41, DIGITS, "3."), frag(417, 309, 28.7, DIGITS, "33")];
    const text = noodles.filter((item) => item.font !== DIGITS);
    const result = parseLeaflet([page([...lonely, ...text.map((t) => ({ ...t, x: 18 }))])], "rewe");
    expect(result.offers).toEqual([]);
    expect(result.unparsed).toEqual([
      { page: 1, kind: "price", text: "3.33" },
      {
        page: 1,
        kind: "text",
        text: "Nudelhof | Bandnudeln | versch. Sorten, | je 500-g-Pckg. | (1 kg = 2.98)",
      },
    ]);
  });

  it("does not make an offer of text without a name", () => {
    const anonymous = reweTile(
      18,
      500,
      [
        [false, "je 500-g-Pckg."],
        [false, "(1 kg = 2.98)"],
      ],
      "1.49",
    );
    const result = parseLeaflet([page(anonymous)], "rewe");
    expect(result.offers).toEqual([]);
    expect(result.unparsed[0]).toMatchObject({ kind: "price" });
    expect(result.unparsed[0]?.text).toContain("1.49");
  });

  it("ignores stickers, footnotes and legal text", () => {
    const noise = [
      frag(101, 772, 13.2, BOLD, "Aktion"),
      frag(18, 790, 7.5, BOLD, "Neu"),
      frag(200, 34, 6, BODY, "*Letzter Verkaufspreis. Niedrigster Preis der letzten 30 Tage: 1.99"),
      frag(
        13,
        10,
        8.5,
        BODY,
        "KW 50 – Beispielmarkt – 24.11.2026 11:45 – 03 – Angaben ohne Gewähr, Irrtum vorbehalten",
      ),
    ];
    const result = parseLeaflet([page([...noodles, ...noise])], "rewe");
    expect(result.offers).toHaveLength(1);
    expect(result.unparsed).toEqual([]);
  });

  it("returns an offer that several pages print once, from the first of them", () => {
    const result = parseLeaflet([page(noodles, 1), page(cheese, 2), page(noodles, 3)], "rewe");
    expect(result.pages).toBe(3);
    expect(result.offers.map((o) => [o.name, o.page])).toEqual([
      ["Nudelhof Bandnudeln", 1],
      ["Almkäse", 2],
    ]);
  });
});

describe("a leaflet in Netto's layout", () => {
  const header = [
    frag(5, 784, 6, "DejaVuSans", "<<page-section>>Fleisch & Wurst<</>>"),
    frag(169, 769, 16, NAME, "Montag 07.12. – Samstag 12.12.26"),
  ];
  const sausage = nettoTile(
    318,
    520,
    ["Hähnchen-", "oder Puten-", "brustfilet"],
    ["versch. Sorten", "500 g", "(4.98 / kg)"],
    "2.49",
    "2.99",
  );

  it("pairs the text with the price below it and joins hyphenated names", () => {
    const [offer, ...more] = parseLeaflet([page([...header, ...sausage])], "netto").offers;
    expect(more).toEqual([]);
    expect(offer).toMatchObject({
      retailer: "netto",
      name: "Hähnchen- oder Putenbrustfilet",
      description: "versch. Sorten",
      unit: "500 g",
      basePrice: "(4.98 / kg)",
      price: "2.49",
      oldPrice: "2.99",
      section: "Fleisch & Wurst",
      validFrom: "2026-12-07",
      validTo: "2026-12-12",
    });
  });

  it("reads the validity page by page", () => {
    const weekend = [
      frag(169, 769, 16, NAME, "Donnerstag 10.12. – Samstag 12.12.26"),
      ...nettoTile(26, 520, ["Landbrot"], ["1000 g"], "1.29"),
    ];
    const result = parseLeaflet([page([...header, ...sausage], 1), page(weekend, 2)], "netto");
    expect(result.offers.map((o) => [o.name, o.validFrom, o.section])).toEqual([
      ["Hähnchen- oder Putenbrustfilet", "2026-12-07", "Fleisch & Wurst"],
      ["Landbrot", "2026-12-10", undefined],
    ]);
  });

  it("starts a week over New Year in the old year", () => {
    const items = [
      frag(169, 769, 16, NAME, "Montag 28.12. – Samstag 02.01.27"),
      ...nettoTile(26, 520, ["Landbrot"], ["1000 g"], "1.29"),
    ];
    expect(parseLeaflet([page(items)], "netto").offers[0]).toMatchObject({
      validFrom: "2026-12-28",
      validTo: "2027-01-02",
    });
  });

  it("joins the pieces of a line and keeps the base price for the app apart", () => {
    const cheese = nettoTile(
      26,
      520,
      ["Bergkäse"],
      ["gekühlt", "125 g – 140 g", "(9.21 – 10.32 / kg)", "(App: 7.93 – 8.88 / kg)"],
      "1.29",
    );
    // "saarlän" + "-" as two fragments of one line
    cheese.push(frag(26 + 4 * 9 * 0.5 + 18, 510, 9, NAME, "-"));
    const [offer] = parseLeaflet([page(cheese)], "netto").offers;
    expect(offer).toMatchObject({
      unit: "125 g – 140 g",
      basePrice: "(9.21 – 10.32 / kg)",
      description: "gekühlt (App: 7.93 – 8.88 / kg)",
    });
  });

  it("does not take a sticker for a product", () => {
    const items = [
      ...sausage,
      frag(300, 300, 9, NAME, "Dauertiefpreis"),
      frag(300, 290, 9, NAME, "SPAREN"),
    ];
    const lonely = [frag(292, 240, 37, NAME, "1."), frag(315, 251, 21.6, NAME, "99")];
    const result = parseLeaflet([page([...items, ...lonely])], "netto");
    expect(result.offers).toHaveLength(1);
    expect(result.unparsed).toEqual([{ page: 1, kind: "price", text: "1.99" }]);
  });
});

describe("prices that need a second look", () => {
  const text = [
    frag(18, 760, 7.5, BOLD, "Nudelhof"),
    frag(18, 751, 7.5, BOLD, "Bandnudeln"),
    frag(18, 742, 7.5, BODY, "je 500-g-Pckg."),
    frag(18, 733, 7.5, BODY, "(1 kg = 2.98)"),
  ];
  const digits = (x: number, y: number, euros: string, cents: string) => [
    frag(x, y, 41, DIGITS, euros),
    frag(x + 17, y + 9, 28.7, DIGITS, cents),
  ];

  it("marks a price that pack size and base price confirm", () => {
    const [offer] = parseLeaflet([page([...text, ...digits(98, 736, "1.", "49")])], "rewe").offers;
    expect(offer?.priceCheck).toBe("confirmed");
  });

  it("marks a price that pack size and base price contradict, and keeps it", () => {
    const [offer] = parseLeaflet([page([...text, ...digits(98, 736, "2.", "49")])], "rewe").offers;
    expect(offer).toMatchObject({ price: "2.49", priceCheck: "contradicted" });
  });

  it("leaves the mark off when the leaflet prints no base price", () => {
    const items = [...text.slice(0, 3), ...digits(98, 745, "1.", "49")];
    const [offer] = parseLeaflet([page(items)], "rewe").offers;
    expect(offer?.price).toBe("1.49");
    expect(offer).not.toHaveProperty("priceCheck");
  });

  it("does not give a price to the text below it", () => {
    const result = parseLeaflet([page([...text, ...digits(18, 800, "1.", "49")])], "rewe");
    expect(result.offers).toEqual([]);
    expect(result.unparsed.map((u) => u.kind)).toEqual(["price", "text"]);
  });

  it("gives a very large price to the text below it", () => {
    const fillet = [
      frag(494.6, 851, 74, DIGITS, "8."),
      frag(529.9, 864, 51.8, DIGITS, "90"),
      frag(439.4, 800, 7.5, BOLD, "Hofmetzger Filet"),
      frag(439.4, 791, 7.5, BODY, "SB-verpackt,"),
      frag(439.4, 782, 7.5, BODY, "je 1 kg"),
    ];
    const result = parseLeaflet([page(fillet)], "rewe");
    expect(result.offers.map((o) => [o.name, o.price])).toEqual([["Hofmetzger Filet", "8.90"]]);
  });

  it("picks of two prices on one spot the one the base price confirms", () => {
    const items = [...text, ...digits(98, 736, "0.", "41"), ...digits(98.4, 736, "1.", "49")];
    const result = parseLeaflet([page(items)], "rewe");
    expect(result.unparsed).toEqual([]);
    expect(result.offers.map((o) => [o.price, o.priceCheck])).toEqual([["1.49", "confirmed"]]);
  });

  it("does not choose between two prices on one spot without a base price", () => {
    const items = [
      ...text.slice(0, 3),
      ...digits(98, 745, "0.", "41"),
      ...digits(98.4, 745, "1.", "49"),
    ];
    const result = parseLeaflet([page(items)], "rewe");
    expect(result.offers).toEqual([]);
    expect(result.unparsed).toHaveLength(1);
    expect(result.unparsed[0]?.text).toMatch(/^0\.41 \/ 0\.49 \/ 1\.41 \/ 1\.49: Nudelhof/);
  });

  it("reads the price under an app sticker as the app price of the offer left of it", () => {
    const butter = [
      frag(215, 463, 9, NAME, "Weidebutter"),
      frag(215, 453, 9, NAME, "mild gesäuert"),
      frag(215, 443, 7.5, TEXT, "gekühlt"),
      frag(215, 433, 7.5, TEXT, "250 g"),
      frag(215, 423, 7, TEXT, "(4.44 / kg)"),
      frag(215, 414, 7, TEXT, "(App: 3.52 / kg)"),
      frag(227, 369, 23.5, NAME, "1."),
      frag(236, 376, 13.7, NAME, "11"),
      frag(284, 413, 12, NAME, "+APP"),
      frag(271, 384, 26, NAME, "0."),
      frag(292, 393, 15.2, NAME, "88"),
    ];
    const result = parseLeaflet([page(butter)], "netto");
    expect(result.unparsed).toEqual([]);
    expect(result.offers).toHaveLength(1);
    expect(result.offers[0]).toMatchObject({
      name: "Weidebutter mild gesäuert",
      price: "1.11",
      appPrice: "0.88",
      priceCheck: "confirmed",
    });
  });
});

describe("checkPrice", () => {
  it("multiplies pack size and base price", () => {
    expect(checkPrice("1.49", "je 500-g-Pckg. (1 kg = 2.98)")).toBe(true);
    expect(checkPrice("2.49", "500 g (4.98 / kg)")).toBe(true);
    expect(checkPrice("14.99", "je 20 x 0,5-l-Fl.-Kasten (1 l = 1.50)")).toBe(true);
    expect(checkPrice("3.79", "6 x 0,33 Liter (1.91 / l)")).toBe(true);
    expect(checkPrice("11.50", "2,3 kg (5.- / kg)")).toBe(true);
    expect(checkPrice("1.59", "je 500-g-Pckg. (1 kg = 2.98)")).toBe(false);
  });

  it("accepts any pack size of an offer of several products", () => {
    const text = "je 160-g-Btl. (1 kg = 4.13) je 175-g-Btl. (1 kg = 3.77)";
    expect(checkPrice("0.66", text)).toBe(true);
  });

  it("allows for the rounding of the base price", () => {
    expect(checkPrice("1.99", "je 172-g-Pckg. (1 kg = 11.57)")).toBe(true);
  });

  it("has no opinion without both figures for the same measure", () => {
    expect(checkPrice("1.49", "je 500-g-Pckg.")).toBeUndefined();
    expect(checkPrice("1.49", "(1 kg = 2.98)")).toBeUndefined();
    expect(checkPrice("1.49", "je St. (1 kg = 2.98)")).toBeUndefined();
    expect(checkPrice("1.49", "0,75 Liter (4.98 / kg)")).toBeUndefined();
  });

  it("ignores the base price for app users", () => {
    expect(checkPrice("0.88", "250 g (App: 3.52 / kg)")).toBeUndefined();
    expect(checkPrice("1.11", "250 g (4.44 / kg) (App: 3.52 / kg)")).toBe(true);
  });
});

describe("detectRetailer", () => {
  it("knows the leaflets by their fonts", () => {
    expect(detectRetailer([page(reweTile(18, 700, [[true, "Almkäse"]], "0.99"))])).toBe("rewe");
    expect(detectRetailer([page(nettoTile(26, 520, ["Landbrot"], ["1000 g"], "1.29"))])).toBe(
      "netto",
    );
  });

  it("falls back to the retailer's address in the text", () => {
    const items = [frag(10, 10, 8, "Helvetica", "Mehr Angebote auf rewe.de")];
    expect(detectRetailer([page(items)])).toBe("rewe");
  });

  it("does not guess", () => {
    expect(
      detectRetailer([page([frag(10, 10, 8, "Helvetica", "Wochenangebote")])]),
    ).toBeUndefined();
    expect(detectRetailer([])).toBeUndefined();
  });
});

describe("assign", () => {
  it("prefers more pairs to the single nearest one", () => {
    // Nearest first would take 1 and leave the second row with nothing it may have.
    const costs = [
      [10, 1],
      [99, 20],
    ];
    expect(assign(costs, 75)).toEqual([
      { p: 0, b: 0 },
      { p: 1, b: 1 },
    ]);
  });

  it("takes the pairs with the lowest total cost", () => {
    const costs = [
      [5, 6],
      [6, 30],
    ];
    expect(assign(costs, 75)).toEqual([
      { p: 0, b: 1 },
      { p: 1, b: 0 },
    ]);
  });

  it("never pairs beyond the limit", () => {
    expect(assign([[76]], 75)).toEqual([]);
    expect(
      assign(
        [
          [3, 80],
          [80, 80],
        ],
        75,
      ),
    ).toEqual([{ p: 0, b: 0 }]);
  });

  it("copes with more rows than columns and the other way round", () => {
    expect(assign([[9], [2], [40]], 75)).toEqual([{ p: 1, b: 0 }]);
    expect(assign([[9, 2, 40]], 75)).toEqual([{ p: 0, b: 1 }]);
    expect(assign([], 75)).toEqual([]);
    expect(assign([[], []], 75)).toEqual([]);
  });
});
