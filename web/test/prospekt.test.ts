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

describe("where a price may stand", () => {
  const tile = (x: number, name: string) => [
    frag(x, 372, 7.5, BOLD, name),
    frag(x, 363, 7.5, BODY, "je 1 kg"),
  ];
  const digits = (x: number, y: number, euros: string, cents: string) => [
    frag(x, y, 41, DIGITS, euros),
    frag(x + euros.length * 8.5, y + 9, 28.7, DIGITS, cents),
  ];

  it("reaches across a wide tile for the price right of the text", () => {
    // Text at the left edge of each tile, the price 230 pt further right.
    const items = [
      ...tile(18, "Kalbsrücken"),
      ...digits(251, 356, "3.", "99"),
      ...tile(325, "Kalbshaxe"),
      ...digits(558, 356, "1.", "29"),
    ];
    const result = parseLeaflet([page(items)], "rewe");
    expect(result.offers.map((o) => [o.name, o.price])).toEqual([
      ["Kalbsrücken", "3.99"],
      ["Kalbshaxe", "1.29"],
    ]);
  });

  it("never gives a text the price left of it", () => {
    const items = [...digits(251, 356, "3.", "99"), ...tile(325, "Kalbshaxe")];
    const result = parseLeaflet([page(items)], "rewe");
    expect(result.offers).toEqual([]);
    expect(result.unparsed).toHaveLength(1);
  });

  it("does not reach across the text of another offer", () => {
    const items = [
      ...tile(18, "Kalbsrücken"),
      ...tile(171, "Kalbshaxe"),
      ...digits(251, 356, "1.", "29"),
    ];
    const result = parseLeaflet([page(items)], "rewe");
    expect(result.offers.map((o) => o.name)).toEqual(["Kalbshaxe"]);
  });

  it("lets a price of many digits under the text start left of it", () => {
    const items = [
      frag(248.5, 592, 7.5, BOLD, "Maison Brut"),
      frag(248.5, 583, 7.5, BOLD, "Champagner"),
      frag(248.5, 574, 7.5, BODY, "je 0,75-l-Fl."),
      frag(248.5, 565, 7.5, BODY, "(1 l = 46.65)"),
      { ...frag(231, 499, 41, DIGITS, "34."), width: 43.7 },
      frag(266.5, 508, 28.7, DIGITS, "99"),
    ];
    const [offer] = parseLeaflet([page(items)], "rewe").offers;
    expect(offer).toMatchObject({ name: "Maison Brut Champagner", price: "34.99" });
  });
});

describe("Netto's other prices", () => {
  it("reads a whole number of euros with a dash for cents", () => {
    const bananas = [
      frag(160, 626, 9, NAME, "Bananen"),
      frag(160, 616, 7.5, TEXT, "Costa Rica"),
      frag(160, 598, 7.5, TEXT, "1 kg"),
      { ...frag(163.3, 541.6, 37, NAME, "1."), width: 21.4 },
      { ...frag(175.4, 543.2, 35.2, NAME, "–"), width: 13.3 },
      frag(190, 535, 8, NAME, "1.29"),
    ];
    const result = parseLeaflet([page(bananas)], "netto");
    expect(result.offers.map((o) => [o.name, o.price, o.oldPrice])).toEqual([
      ["Bananen", "1.00", "1.29"],
    ]);
  });

  it("reads prices of four digits, with or without a dot for the thousands", () => {
    const sauna = (x: number, name: string, euros: string, width: number) => [
      frag(x, 330, 9, NAME, name),
      frag(x, 320, 7.5, TEXT, "• Massivholz"),
      frag(x, 311, 7.5, TEXT, "• für 4 Personen"),
      frag(x, 302, 7.5, TEXT, "• inkl. Ofen"),
      { ...frag(x - 48, 219, 37, NAME, euros), width },
      { ...frag(x - 48 + width - 9, 220.7, 35.2, NAME, "–"), width: 13.3 },
    ];
    const items = [
      ...sauna(152, "Sauna Nord", "1299.", 79),
      ...sauna(400, "Fasssauna", "1.499.", 90),
    ];
    const result = parseLeaflet([page(items)], "netto");
    expect(result.offers.map((o) => [o.name, o.price])).toEqual([
      ["Sauna Nord", "1299.00"],
      ["Fasssauna", "1499.00"],
    ]);
  });

  const tea = [
    frag(427, 320, 9, NAME, "Quellwasser"),
    frag(427, 310, 9, NAME, "Früchtetee"),
    frag(427, 300, 7.5, TEXT, "teilw. koffeinhaltig,"),
    frag(427, 291, 7.5, TEXT, "versch. Sorten"),
    frag(427, 282, 7.5, TEXT, "in der"),
    frag(427, 273, 7.5, TEXT, "PET-Flasche"),
    frag(427, 264, 7.5, TEXT, "gekühlt"),
    frag(427, 255, 7.5, TEXT, "0,75 Liter"),
    frag(427, 246, 7.5, TEXT, "zzgl. Pfand 0.25"),
    frag(427, 237, 7, TEXT, "(2.25 / l)"),
  ];
  const withPayback = [
    frag(481, 273, 11, NAME, "mit"),
    { ...frag(494.7, 236, 37, NAME, "1."), width: 21.4 },
    frag(509.7, 246.6, 21.6, NAME, "29"),
  ];

  it("reads the price with PAYBACK as a second price of the offer", () => {
    const items = [
      ...tea,
      frag(497, 315.6, 7.5, NAME, "ohne PAYBACK"),
      { ...frag(512.9, 294.1, 18.5, NAME, "1."), width: 10.8 },
      frag(520.7, 298.7, 10.8, NAME, "69"),
      ...withPayback,
    ];
    const result = parseLeaflet([page(items)], "netto");
    expect(result.unparsed).toEqual([]);
    expect(result.offers).toHaveLength(1);
    expect(result.offers[0]).toMatchObject({
      name: "Quellwasser Früchtetee",
      price: "1.69",
      paybackPrice: "1.29",
      priceCheck: "confirmed",
    });
  });

  it("does not pass a PAYBACK price off as the price when the regular one is not found", () => {
    const result = parseLeaflet([page([...tea, ...withPayback])], "netto");
    expect(result.offers).toEqual([]);
    expect(result.unparsed.map((u) => u.text)).toContain("1.29 (App/PAYBACK)");
  });

  it("lets the regular price stand left under the text when an app price takes the right", () => {
    const yoghurt = [
      frag(125, 716, 9, NAME, "Hofjoghurt"),
      frag(125, 669, 7.5, TEXT, "500 g"),
      frag(125, 659, 7, TEXT, "(1.98 / kg)"),
      frag(125, 650, 7, TEXT, "(App: 1.78 / kg)"),
      frag(153, 634, 12, NAME, "+APP"),
      { ...frag(138.7, 605.4, 26, NAME, "0."), width: 25.5 },
      frag(159.4, 614, 15.2, NAME, "89"),
      { ...frag(88.3, 590.4, 23.5, NAME, "0."), width: 23 },
      frag(106.8, 596.8, 13.7, NAME, "99"),
    ];
    // the lines between name and pack size
    yoghurt.push(frag(125, 706, 9, NAME, "natur"), frag(125, 696, 7.5, TEXT, "gekühlt"));
    yoghurt.push(frag(125, 687.5, 7.5, TEXT, "1,5% Fett"), frag(125, 679, 7.5, TEXT, "im Becher"));
    const result = parseLeaflet([page(yoghurt)], "netto");
    expect(result.offers.map((o) => [o.name, o.price, o.appPrice])).toEqual([
      ["Hofjoghurt natur", "0.99", "0.89"],
    ]);
  });

  it("does not take the online stickers for a product", () => {
    const soup = [
      frag(485, 135, 9, NAME, "Erbsensuppe"),
      frag(485, 125, 7.5, TEXT, "480 ml"),
      frag(485, 115, 7, TEXT, "(5.19 / l)"),
      frag(489, 96, 9, NAME, "Dauertiefpreis"),
      frag(456, 58.3, 6.5, NAME, "auch"),
      frag(456, 51.9, 6.5, NAME, "online"),
      { ...frag(490, 57.4, 37, NAME, "2."), width: 30.5 },
      frag(514, 68, 21.5, NAME, "49"),
    ];
    const result = parseLeaflet([page(soup)], "netto");
    expect(result.offers.map((o) => [o.name, o.price])).toEqual([["Erbsensuppe", "2.49"]]);
  });
});

describe("what Netto's stores do not sell", () => {
  const week = frag(169, 769, 16, NAME, "Montag 07.12. – Samstag 12.12.26");
  const bread = nettoTile(26, 520, ["Landbrot"], ["1000 g"], "1.29");
  const sauna = nettoTile(318, 520, ["Gartensauna Fichte"], ["ca. 2 x 2 m"], "999.00");
  const names = (pages: LeafletPage[]) => {
    const result = parseLeaflet(pages, "netto");
    return {
      names: result.offers.map((o) => o.name),
      skippedPages: result.skippedPages,
      onlineOnly: result.onlineOnly,
      unparsed: result.unparsed,
    };
  };

  it("leaves out a page headed with the online shop's address", () => {
    const shop = [week, frag(445, 768, 16, NAME, "netto-online.de"), ...sauna];
    expect(names([page([week, ...bread], 1), page(shop, 2)])).toEqual({
      names: ["Landbrot"],
      skippedPages: [2],
      onlineOnly: 0,
      unparsed: [],
    });
  });

  it("leaves out a page of the travel agency, prices without a product included", () => {
    const travel = [
      frag(226, 769, 16, NAME, "netto-reisen.de"),
      frag(400, 60, 85, NAME, "179."),
      frag(500, 90, 49.3, NAME, "–"),
    ];
    expect(names([page(travel)])).toEqual({
      names: [],
      skippedPages: [1],
      onlineOnly: 0,
      unparsed: [],
    });
  });

  it("leaves out a page by its heading", () => {
    const heading = (text: string) => frag(5, 784, 6, "DejaVuSans", `<<page-section>>${text}<</>>`);
    expect(names([page([heading("Online"), ...sauna])]).skippedPages).toEqual([1]);
    expect(names([page([heading("Reise"), ...sauna])]).skippedPages).toEqual([1]);
    expect(names([page([heading("Onlineshop-Knüller"), ...sauna])]).names).toEqual([
      "Gartensauna Fichte",
    ]);
  });

  it("keeps a page whose stickers print the shop's address small", () => {
    const sticker = frag(301, 308, 11.5, NAME, "netto-online.de");
    expect(names([page([week, sticker, ...bread])])).toMatchObject({
      names: ["Landbrot"],
      skippedPages: [],
    });
  });

  it("leaves out the offer under an online-only banner, not its neighbour", () => {
    // The banner stands high above its offer's text and nearer to the neighbour's price.
    const banner = frag(330, 640, 17.3, NAME, "ONLINE-KRACHER");
    const biscuits = nettoTile(250, 660, ["Butterkekse"], ["200 g"], "0.99");
    expect(names([page([week, banner, ...biscuits, ...sauna])])).toEqual({
      names: ["Butterkekse"],
      skippedPages: [],
      onlineOnly: 1,
      unparsed: [],
    });
  });

  it("reads a banner set in two lines", () => {
    const banner = [frag(330, 640, 12.6, NAME, "Online-"), frag(328, 627, 12.6, NAME, "Kracher")];
    expect(names([page([week, ...banner, ...bread, ...sauna])]).names).toEqual(["Landbrot"]);
  });

  it("keeps what the stores sell too", () => {
    const also = [frag(330, 560, 6, NAME, "auch"), frag(330, 553, 6, NAME, "online")];
    expect(names([page([week, ...also, ...bread, ...sauna])])).toMatchObject({
      names: ["Landbrot", "Gartensauna Fichte"],
      onlineOnly: 0,
    });
  });

  it("does not look for online offers in REWE's leaflet", () => {
    const result = parseLeaflet([page([frag(445, 768, 16, BOLD, "netto-online.de")])], "rewe");
    expect(result.skippedPages).toEqual([]);
  });
});

describe("Netto's validity headers", () => {
  const bread = nettoTile(26, 520, ["Landbrot"], ["1000 g"], "1.29");
  const dated = (header: string) =>
    parseLeaflet([page([frag(169, 769, 16, NAME, header), ...bread])], "netto").offers[0];

  it("reads a single day", () => {
    expect(dated("Dienstag, 08.12.2026")).toMatchObject({
      validFrom: "2026-12-08",
      validTo: "2026-12-08",
    });
    expect(dated("Freitag 11.12.26")).toMatchObject({
      validFrom: "2026-12-11",
      validTo: "2026-12-11",
    });
    expect(dated("Mittwoch, 09.12.2026")?.validFrom).toBe("2026-12-09");
  });

  it("reads days without a leading zero", () => {
    expect(dated("Montag 7.12. – Samstag 12.12.26")).toMatchObject({
      validFrom: "2026-12-07",
      validTo: "2026-12-12",
    });
  });

  it("reads an open end", () => {
    const offer = dated("ab Samstag, 05.12.26");
    expect(offer?.validFrom).toBe("2026-12-05");
    expect(offer).not.toHaveProperty("validTo");
  });

  it("leaves out a page of the regular assortment and says which", () => {
    const regular = [frag(212, 769, 16, NAME, "Dauerhaft im Sortiment"), ...bread];
    const week = [
      frag(169, 769, 16, NAME, "Montag 07.12. – Samstag 12.12.26"),
      ...nettoTile(26, 520, ["Butterkeks"], ["200 g"], "0.99"),
    ];
    const result = parseLeaflet([page(regular, 1), page(week, 2), page(regular, 3)], "netto");
    expect(result.offers.map((o) => o.name)).toEqual(["Butterkeks"]);
    expect(result.regularPages).toEqual([1, 3]);
    expect(result.unparsed).toEqual([]);
  });

  it.each([
    "Dauerhaft im Dezember",
    "Jede Woche neu entdecken!",
    "Jede Woche neu entdecken",
    "im Kassenbereich entdecken",
  ])("leaves out a page headed %s", (header) => {
    const items = [frag(212, 769, 16, NAME, header), ...bread];
    expect(parseLeaflet([page(items)], "netto")).toMatchObject({ offers: [], regularPages: [1] });
  });

  it("keeps a page of the week whose slogan says that prices stay low", () => {
    const items = [
      frag(169, 769, 16, NAME, "Montag 07.12. – Samstag 12.12.26"),
      frag(30, 700, 25, NAME, "dauerhaft gesenkt."),
      ...bread,
    ];
    const result = parseLeaflet([page(items)], "netto");
    expect(result.offers.map((o) => [o.name, o.validFrom])).toEqual([["Landbrot", "2026-12-07"]]);
    expect(result.regularPages).toEqual([]);
  });

  it("does not carry a validity over to a page without a header", () => {
    const first = [frag(169, 769, 16, NAME, "Montag 07.12. – Samstag 12.12.26"), ...bread];
    const second = nettoTile(26, 520, ["Butterkeks"], ["200 g"], "0.99");
    const offers = parseLeaflet([page(first, 1), page(second, 2)], "netto").offers;
    expect(offers[0]?.validFrom).toBe("2026-12-07");
    expect(offers[1]).not.toHaveProperty("validFrom");
    expect(offers[1]).not.toHaveProperty("permanent");
  });

  it("ignores dates in small print", () => {
    const items = [frag(30, 700, 8.5, NAME, "Gültig von 07.12. - 12.12.26"), ...bread];
    expect(parseLeaflet([page(items)], "netto").offers[0]).not.toHaveProperty("validFrom");
  });
});

describe("posters", () => {
  // One product on a page: the name large at the left edge, a huge price at the right edge.
  const poster = [
    frag(203, 769, 16, NAME, "Dienstag, 08.12.2026"),
    frag(26.9, 95.4, 18, NAME, "Minzdragees"),
    frag(26.9, 76.4, 18, NAME, "extra frisch"),
    frag(26.9, 63, 11, TEXT, "versch. Sorten"),
    frag(26.9, 49.6, 11, TEXT, "35 Stück"),
    frag(19.8, 49.6, 7, TEXT, "KW 50"),
    { ...frag(419.8, 69.2, 85, NAME, "2."), width: 69.4 },
    frag(474.3, 95.7, 49.3, NAME, "49"),
    frag(473, 53.4, 18.2, NAME, "UVP"),
    frag(509.7, 53.4, 18.2, NAME, "2.99"),
    frag(444, 147, 44.8, NAME, "–16%"),
  ];

  it("reads the product of a poster", () => {
    const result = parseLeaflet([page(poster)], "netto");
    expect(result.unparsed).toEqual([]);
    expect(result.offers).toHaveLength(1);
    expect(result.offers[0]).toMatchObject({
      name: "Minzdragees extra frisch",
      description: "versch. Sorten",
      unit: "35 Stück",
      price: "2.49",
      oldPrice: "2.99",
      validFrom: "2026-12-08",
    });
  });

  it("does not take the large former price of a poster for a price", () => {
    const result = parseLeaflet([page(poster)], "netto");
    expect(result.offers.map((o) => o.price)).toEqual(["2.49"]);
  });

  it("leaves a heading in large type alone", () => {
    const heading = [
      frag(18, 655, 18, NAME, "Jede Woche neu"),
      frag(18, 636, 18, NAME, "in deinem Markt"),
      ...poster.filter((item) => item.size > 20),
    ];
    // the heading is far above the price
    const result = parseLeaflet([page(heading)], "netto");
    expect(result.offers).toEqual([]);
    expect(result.unparsed.map((u) => u.text)).toEqual(["2.49"]);
  });

  it("keeps ordinary prices away from large type", () => {
    const items = [
      frag(26.9, 95.4, 18, NAME, "Minzdragees"),
      frag(26.9, 76.4, 18, NAME, "extra frisch"),
      { ...frag(120, 60, 37, NAME, "2."), width: 30 },
      frag(144, 71, 21.6, NAME, "49"),
    ];
    expect(parseLeaflet([page(items)], "netto").offers).toEqual([]);
  });

  it("reaches further for the larger price of a larger tile", () => {
    const tv = [
      { ...frag(18.4, 402.5, 9, NAME, "Fernseher 43 Zoll mit Sprachsteuerung"), width: 156 },
      frag(18.4, 394, 7.5, TEXT, "brillantes Bild"),
      frag(18.4, 385.5, 7.5, TEXT, "rahmenloses Design"),
      { ...frag(414.7, 390, 56.6, NAME, "229."), width: 102 },
      frag(505.5, 407, 32.8, NAME, "99"),
    ];
    const result = parseLeaflet([page(tv)], "netto");
    expect(result.offers.map((o) => [o.name, o.price])).toEqual([
      ["Fernseher 43 Zoll mit Sprachsteuerung", "229.99"],
    ]);
  });
});

describe("tiles off the usual pattern", () => {
  const digits = (x: number, y: number, euros: string, cents: string, size = 41) => [
    { ...frag(x, y, size, DIGITS, euros), width: euros.length * size * 0.31 },
    frag(x + euros.length * size * 0.31 + 2, y + size * 0.22, size * 0.7, DIGITS, cents),
  ];
  const netto = (x: number, y: number, euros: string, cents: string, size = 37) => [
    { ...frag(x, y, size, NAME, euros), width: euros.length * size * 0.4 },
    frag(x + euros.length * size * 0.4 + 2, y + size * 0.28, size * 0.58, NAME, cents),
  ];

  it("reads a former price set like a price right before the price", () => {
    // REWE crosses it out with a stroke that is not text.
    const clock = [
      frag(18, 70, 7.5, BOLD, "Wanduhr Classic"),
      frag(18, 61, 7.5, BODY, "je St."),
      ...digits(41.6, 27.9, "9.", "99", 25),
      ...digits(92.9, 27.7, "7.", "99"),
    ];
    const result = parseLeaflet([page(clock)], "rewe");
    expect(result.unparsed).toEqual([]);
    expect(result.offers.map((o) => [o.name, o.price, o.oldPrice])).toEqual([
      ["Wanduhr Classic", "7.99", "9.99"],
    ]);
  });

  it("keeps two prices side by side apart when the first is not higher", () => {
    const items = [
      frag(18, 70, 7.5, BOLD, "Wanduhr Classic"),
      frag(18, 61, 7.5, BODY, "je St."),
      ...digits(41.6, 27.9, "5.", "99", 25),
      ...digits(92.9, 27.7, "7.", "99"),
    ];
    const result = parseLeaflet([page(items)], "rewe");
    expect(result.offers.map((o) => o.oldPrice)).toEqual([undefined]);
    expect(result.unparsed).toHaveLength(1);
  });

  it("finds the text of a hero price below it and to its right", () => {
    const fruit = [
      ...digits(497.9, 850.7, "2.", "22", 74),
      frag(561.2, 801.4, 7.5, BOLD, "Blattmandarinen"),
      frag(561.2, 792.4, 7.5, BODY, "je 1 kg"),
    ];
    const result = parseLeaflet([page(fruit)], "rewe");
    expect(result.offers.map((o) => [o.name, o.price])).toEqual([["Blattmandarinen", "2.22"]]);
  });

  it("accepts a price right over its text, but not one far above it", () => {
    const vodka = (gap: number) => [
      ...netto(252, 380 + 9 + gap, "5.", "99"),
      frag(263, 380, 9, NAME, "Kornbrand"),
      frag(263, 370, 7.5, TEXT, "0,7 Liter"),
      frag(263, 360, 7, TEXT, "(8.56 / l)"),
    ];
    expect(parseLeaflet([page(vodka(25))], "netto").offers.map((o) => o.price)).toEqual(["5.99"]);
    expect(parseLeaflet([page(vodka(70))], "netto").offers).toEqual([]);
  });

  it("reaches down past the picture of a tall tile", () => {
    const grill = [
      frag(468.6, 742, 9, NAME, "Tischgrill"),
      frag(468.6, 732, 7.5, TEXT, "• ca. 1.400 Watt"),
      frag(468.6, 696, 7.5, TEXT, "• antihaftbeschichtet"),
      frag(468.6, 714, 7.5, TEXT, "• regelbar"),
      frag(468.6, 723, 7.5, TEXT, "  mit Leuchtring"),
      frag(468.6, 705, 7.5, TEXT, "  stufenlos"),
      ...netto(487, 592.9, "19.", "99"),
    ];
    const result = parseLeaflet([page(grill)], "netto");
    expect(result.offers.map((o) => [o.name, o.price])).toEqual([["Tischgrill", "19.99"]]);
  });

  it("does not take a caption in the name's font for a name", () => {
    const cutlery = [
      frag(488, 165, 9, NAME, "Besteckset"),
      frag(488, 155, 7.5, TEXT, "• spülmaschinenfest"),
      frag(488, 146, 7.5, TEXT, "• Edelstahl"),
      // a caption beside the price, nearer to it than the product's text
      frag(388, 66.5, 7, NAME, "Set bestehend aus 4x"),
      frag(387, 58.6, 7, NAME, "Löffel, Messer, Gabel"),
      ...netto(492, 57.2, "9.", "99"),
    ];
    const result = parseLeaflet([page(cutlery)], "netto");
    expect(result.offers.map((o) => [o.name, o.price])).toEqual([["Besteckset", "9.99"]]);
  });

  describe("a tile as wide as the page", () => {
    const foil = [
      frag(24, 621.7, 9, NAME, "Frischhaltefolie"),
      frag(24, 611.8, 7.5, TEXT, "75 m"),
      ...netto(483.8, 619.9, "0.", "79", 26.5),
    ];

    it("pairs the text at the left edge with the price at the right edge", () => {
      const result = parseLeaflet([page(foil)], "netto");
      expect(result.offers.map((o) => [o.name, o.price])).toEqual([["Frischhaltefolie", "0.79"]]);
    });

    it("does not pair across another offer", () => {
      // Another text with its own price stands in the row: whose the last price is, is open.
      const between = [
        frag(250, 621.7, 9, NAME, "Alufolie"),
        frag(250, 611.8, 7.5, TEXT, "30 m"),
        ...netto(330, 610, "1.", "29", 26.5),
      ];
      const result = parseLeaflet([page([...foil, ...between])], "netto");
      expect(result.offers.map((o) => [o.name, o.price])).toEqual([["Alufolie", "1.29"]]);
      expect(result.unparsed.map((u) => u.text)).toEqual(["0.79"]);
    });

    it("does not pair a text on another height", () => {
      const lower = foil.map((item) => (item.size < 10 ? { ...item, y: item.y - 120 } : item));
      expect(parseLeaflet([page(lower)], "netto").offers).toEqual([]);
    });
  });

  it("finds the text from the corner that the regular and the PAYBACK price fill together", () => {
    const coffee = [
      frag(25.5, 100.7, 9, NAME, "Röstkaffee"),
      frag(25.5, 90.7, 7.5, TEXT, "gemahlen"),
      frag(25.5, 80.8, 7.5, TEXT, "500 g"),
      frag(25.5, 70.9, 7, TEXT, "(16.98 / kg)"),
      frag(199.8, 181, 11, NAME, "ohne PAYBACK"),
      ...netto(210.3, 146.3, "8.", "49"),
      frag(182, 118.9, 14, NAME, "mit"),
      ...netto(187.8, 61.7, "3.", "33", 56.5),
    ];
    const result = parseLeaflet([page(coffee)], "netto");
    expect(result.unparsed).toEqual([]);
    expect(result.offers.map((o) => [o.name, o.price, o.paybackPrice, o.priceCheck])).toEqual([
      ["Röstkaffee", "8.49", "3.33", "confirmed"],
    ]);
  });

  it("takes the regular price from the text when only the app price is set large", () => {
    const pralines = [
      frag(382.7, 96.2, 9, NAME, "Nusspralinen"),
      frag(382.7, 86.3, 7.5, TEXT, "versch. Sorten"),
      frag(382.7, 76.4, 7.5, TEXT, "110 g"),
      frag(382.7, 66.5, 7, TEXT, "(31.73 / kg)"),
      frag(382.7, 56.5, 7.5, TEXT, "Preis ohne App: 3.49"),
      frag(503.5, 107.4, 15, NAME, "+APP"),
      ...netto(492.5, 72.5, "1.", "99", 34),
    ];
    const result = parseLeaflet([page(pralines)], "netto");
    expect(result.unparsed).toEqual([]);
    expect(result.offers.map((o) => [o.name, o.price, o.appPrice, o.priceCheck])).toEqual([
      ["Nusspralinen", "3.49", "1.99", "confirmed"],
    ]);
  });
});

describe("Netto's tables", () => {
  const cellAt = (x: number, y: number, text: string, size = 6.1) => frag(x, y, size, NAME, text);

  it("reads a table with a price in every row", () => {
    const items = [
      cellAt(375, 367, "Nr."),
      cellAt(423, 367, "Artikel"),
      cellAt(480, 367, "Rabatt"),
      cellAt(504, 367, "UVP"),
      cellAt(524, 367, "Preis"),
      cellAt(379, 357, "1"),
      cellAt(393, 357, "Buchenscheite 10 kg (0.45 / kg)"),
      cellAt(485, 357, "11%"),
      cellAt(504, 357, "4.99"),
      cellAt(525, 357, "4.44"),
      cellAt(378, 346, "2"),
      cellAt(413, 346, "Gasfeuerzeug"),
      cellAt(484, 346, "39%"),
      cellAt(505, 346, "3.29"),
      cellAt(526, 346, "1.99"),
      // a row of two lines, the price between them
      cellAt(393, 337.5, "Scheibenklar, 0.75 l"),
      cellAt(378, 334.5, "3"),
      cellAt(484, 334.5, "28%"),
      cellAt(505, 334.5, "2.79"),
      cellAt(526, 334.5, "1.99"),
      cellAt(420, 331.4, "(2.66 / l)"),
    ];
    const result = parseLeaflet([page(items)], "netto");
    expect(result.unparsed).toEqual([]);
    expect(
      result.offers.map((o) => [o.name, o.unit, o.basePrice, o.price, o.oldPrice, o.priceCheck]),
    ).toEqual([
      ["Buchenscheite", "10 kg", "(0.45 / kg)", "4.44", "4.99", "confirmed"],
      ["Gasfeuerzeug", undefined, undefined, "1.99", "3.29", undefined],
      ["Scheibenklar", "0.75 l", "(2.66 / l)", "1.99", "2.79", "confirmed"],
    ]);
  });

  it("gives the rows of numbered tables the price of their heading", () => {
    const group = (x: number, y: number, euros: string) => [
      frag(x, y + 28, 30, NAME, "Alles für"),
      frag(x, y, 30, NAME, `je ${euros}.`),
      frag(x + 46, y, 30, NAME, "–"),
    ];
    const table = (x: number, y: number, rows: string[]) => [
      cellAt(x, y, "Nr.", 5.8),
      cellAt(x + 27, y, "Artikel", 5.8),
      ...rows.flatMap((text, i) => [
        cellAt(x + 3, y - 8 - i * 7.3, String(i + 1), 5.8),
        cellAt(x + 15, y - 8 - i * 7.3, text, 5.8),
      ]),
    ];
    // two tables side by side on one line, their headings above them
    const items = [
      ...group(25.5, 459, "9"),
      ...group(293.4, 459, "12"),
      ...table(198.7, 306, ["Vorratsdosen, 10er Set", "Napf-Set"]),
      ...table(449.6, 306, ["Zeitschaltuhr", "Reisebügeleisen"]),
    ];
    const result = parseLeaflet([page(items)], "netto");
    expect(result.offers.map((o) => [o.name, o.price])).toEqual([
      ["Vorratsdosen, 10er Set", "9.00"],
      ["Napf-Set", "9.00"],
      ["Zeitschaltuhr", "12.00"],
      ["Reisebügeleisen", "12.00"],
    ]);
  });

  it("names the sizes of a tile's product after the product", () => {
    const mat = [
      frag(293, 78, 9, NAME, "Fußmatte Rips"),
      frag(293, 68, 7.5, TEXT, "• rutschfest"),
      frag(293, 58, 7.5, TEXT, "• waschbar"),
      { ...frag(491.7, 55.4, 37, NAME, "3."), width: 29.6 },
      frag(514, 66, 21.6, NAME, "99"),
      cellAt(492, 138, "Artikel"),
      cellAt(531, 138, "Preis"),
      cellAt(481, 128.6, "ca. 60 x 90 cm"),
      cellAt(532.5, 128.6, "3.99"),
      cellAt(480, 118.5, "ca. 70 x 120 cm"),
      cellAt(533, 118.5, "7.99"),
      // a sticker in the table's type, in line with the second row
      cellAt(430, 118.5, "auch"),
    ];
    const result = parseLeaflet([page(mat)], "netto");
    expect(result.offers.map((o) => [o.name, o.price])).toEqual([
      ["Fußmatte Rips", "3.99"],
      ["Fußmatte Rips: ca. 60 x 90 cm", "3.99"],
      ["Fußmatte Rips: ca. 70 x 120 cm", "7.99"],
    ]);
  });

  it("keeps the rows of a table without a tile under their own names", () => {
    const items = [
      cellAt(284, 100, "Artikel", 8.8),
      cellAt(367.5, 100, "Preis", 8.8),
      cellAt(234, 86, "Holzbrettchen 8er Pack oder", 8.8),
      cellAt(369, 81.6, "2.99", 8.8),
      cellAt(246, 77.2, "Spachtel 8er Pack", 8.8),
      cellAt(238, 63.2, "Untersetzer", 8.8),
      cellAt(369, 58.8, "3.–", 8.8),
    ];
    const result = parseLeaflet([page(items)], "netto");
    expect(result.offers.map((o) => [o.name, o.price])).toEqual([
      ["Holzbrettchen 8er Pack oder Spachtel 8er Pack", "2.99"],
      ["Untersetzer", "3.00"],
    ]);
  });

  it("stops at the end of the table", () => {
    const items = [
      cellAt(284, 300, "Artikel"),
      cellAt(367.5, 300, "Preis"),
      cellAt(250, 290, "Kerzen 4er Set"),
      cellAt(369, 290, "2.99"),
      // the same type far below: another part of the page
      cellAt(250, 200, "Servietten"),
      cellAt(369, 200, "1.99"),
    ];
    const result = parseLeaflet([page(items)], "netto");
    expect(result.offers.map((o) => o.name)).toEqual(["Kerzen 4er Set"]);
  });

  it("reports a row without an article", () => {
    const items = [
      cellAt(284, 300, "Artikel"),
      cellAt(367.5, 300, "Preis"),
      cellAt(369, 290, "2.99"),
    ];
    const result = parseLeaflet([page(items)], "netto");
    expect(result.offers).toEqual([]);
    expect(result.unparsed).toEqual([{ page: 1, kind: "price", text: "2.99: " }]);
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

  it("allows half a cent of rounding for every kilogram or litre", () => {
    expect(checkPrice("4.44", "10 kg (0.45 / kg)")).toBe(true);
    expect(checkPrice("4.30", "10 kg (0.45 / kg)")).toBe(false);
  });

  it("reads amounts with a decimal point", () => {
    expect(checkPrice("1.99", "0.75 l (2.66 / l)")).toBe(true);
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

describe("what Netto's leaflet of the week after showed", () => {
  const header = [frag(172, 769, 16, NAME, "Montag 14.12. – Samstag 19.12.26")];
  const price = (x: number, y: number, text: string, size = 37): Fragment[] => {
    const [euros = "", cents = ""] = text.split(".");
    return [
      frag(x, y, size, NAME, `${euros}.`),
      frag(x + size * 0.6, y + size * 0.3, size * 0.58, NAME, cents),
    ];
  };

  it("does not take the saving on a sticker for the price", () => {
    const items = [
      ...header,
      frag(300, 600, 9, NAME, "Perlhof Sekt"),
      frag(300, 591, 7.5, TEXT, "0,75 Liter"),
      frag(300, 582, 7, TEXT, "(3.32 / l)"),
      // the sticker "2.50 SPAREN" over the price
      { ...frag(330, 550, 21.5, NAME, "2.50"), width: 44 },
      { ...frag(329, 536, 13.5, NAME, "SPAREN"), width: 46 },
      frag(299, 485, 56.5, NAME, "2."),
      frag(335, 502, 32.8, NAME, "49"),
    ];
    const result = parseLeaflet([page(items)], "netto");
    expect(result.offers.map((o) => [o.name, o.price, o.priceCheck])).toEqual([
      ["Perlhof Sekt", "2.49", "confirmed"],
    ]);
    expect(result.unparsed).toEqual([]);
  });

  it("does not take the saving in a headline for a price", () => {
    const items = [
      ...header,
      frag(24, 709, 30, NAME, "12."),
      frag(60, 709, 30, NAME, "–"),
      frag(84, 709, 30, NAME, "sparen"),
      ...nettoTile(40, 600, ["Malzbräu"], ["20 x 0,5 Liter", "(1.05 / l)"], "10.49"),
    ];
    const result = parseLeaflet([page(items)], "netto");
    expect(result.offers.map((o) => [o.name, o.price])).toEqual([["Malzbräu", "10.49"]]);
    expect(result.unparsed).toEqual([]);
  });

  it("takes the price of one piece where the tile prints prices for several", () => {
    const tier = (x: number, from: string, text: string): Fragment[] => [
      frag(x + 14, 585, 12, NAME, `ab ${from}`),
      frag(x + 4, 572, 12, NAME, "Dosen je"),
      ...price(x, 536, text),
    ];
    const items = [
      ...header,
      frag(26, 618, 9, NAME, "Wachmacher"),
      frag(26, 608, 7.5, TEXT, "0,33 Liter zzgl. Pfand"),
      { ...frag(26, 599, 7.5, TEXT, "Einzelpreis: 0.89"), width: 56 },
      frag(84, 599, 7, TEXT, "(2.70 / l)"),
      frag(26, 590, 7.5, TEXT, "ab 2 Dosen"),
      frag(67, 590, 7, TEXT, "(2.09 / l)"),
      ...tier(161, "2", "0.69"),
      ...tier(324, "4", "0.59"),
    ];
    const result = parseLeaflet([page(items)], "netto");
    expect(result.offers.map((o) => [o.name, o.price, o.priceCheck])).toEqual([
      ["Wachmacher", "0.89", "confirmed"],
    ]);
    expect(result.offers[0]?.tiers).toEqual([
      { from: 2, unit: "Dosen", price: "0.69" },
      { from: 4, unit: "Dosen", price: "0.59" },
    ]);
    expect(result.unparsed).toEqual([]);
  });

  it("keeps the prices for several crates at the offer, each with its app price", () => {
    const crate = (x: number, text: string): Fragment[] => price(x, 320, text);
    const sticker = (x: number, lines: string[]): Fragment[] =>
      lines.map((line, i) => frag(x + 6, 372 - i * 13, 12, NAME, line));
    const app = (x: number, text: string): Fragment[] => [
      frag(x + 4, 368, 12, NAME, "+APP"),
      ...price(x, 322, text, 30),
    ];
    const items = [
      ...header,
      frag(26, 420, 9, NAME, "Malzbräu"),
      frag(26, 410, 7.5, TEXT, "20 x 0,5 Liter"),
      frag(26, 401, 7, TEXT, "(1.30 / l)"),
      ...sticker(120, ["pro Kiste"]),
      ...crate(120, "12.99"),
      ...app(215, "11.99"),
      ...sticker(330, ["ab 2", "Kisten je"]),
      ...crate(330, "11.99"),
      ...app(425, "10.99"),
    ];
    const [offer, ...rest] = parseLeaflet([page(items)], "netto").offers;
    expect(rest).toEqual([]);
    expect(offer).toMatchObject({ name: "Malzbräu", price: "12.99", appPrice: "11.99" });
    expect(offer?.tiers).toEqual([{ from: 2, unit: "Kisten", price: "11.99", appPrice: "10.99" }]);
  });

  it("leaves out the price of a trip on a page of the stores, and counts it", () => {
    const items = [
      ...header,
      ...nettoTile(40, 600, ["Landbrot"], ["1000 g"], "1.29"),
      frag(26, 140, 10, NAME, "3 Nächte Hotelgutschein"),
      frag(26, 129, 7, TEXT, "• 3 Nächte für 2 Personen"),
      frag(297, 91, 6.8, NAME, "Gesamtpreis für"),
      frag(299, 56, 27.8, NAME, "179."),
      frag(334, 57, 26.4, NAME, "–"),
      frag(482, 94, 7.7, TEXT, "Reisecode:"),
    ];
    const result = parseLeaflet([page(items)], "netto");
    expect(result.offers.map((o) => o.name)).toEqual(["Landbrot"]);
    expect(result.unparsed).toEqual([]);
    expect(result.onlineOnly).toBe(1);
  });

  it("reads a price per kilogram as that, whatever weights the text names", () => {
    const items = [
      ...header,
      frag(383, 478, 9, NAME, "Hofgans"),
      frag(383, 468, 7.5, TEXT, "tiefgefroren"),
      frag(383, 459, 7.5, TEXT, "Gewichte z.B. 4kg"),
      frag(383, 450, 7, TEXT, "(8.99 / kg)"),
      { ...frag(498, 450, 12.5, NAME, "pro"), width: 18 },
      { ...frag(520, 450, 12.5, NAME, "kg"), width: 12 },
      frag(492, 414, 37, NAME, "8."),
      frag(514, 425, 21.5, NAME, "99"),
    ];
    const [offer] = parseLeaflet([page(items)], "netto").offers;
    expect(offer).toMatchObject({ name: "Hofgans", price: "8.99", unit: "pro kg" });
    expect(offer?.priceCheck).toBe("confirmed");
  });

  describe("a narrow text right of the picture, the price under the picture", () => {
    const text = [
      frag(503, 219, 9, NAME, "Röstmeister"),
      frag(503, 209, 7.5, TEXT, "Kaffee"),
      frag(503, 200, 7.5, TEXT, "500 g"),
      frag(503, 191, 7, TEXT, "(11.98 / kg)"),
    ];
    const cornerPrice = [frag(440, 132, 23.5, NAME, "5."), frag(454, 139, 13.6, NAME, "99")];

    it("gives the text the price left under it", () => {
      const result = parseLeaflet([page([...header, ...text, ...cornerPrice])], "netto");
      expect(result.offers.map((o) => [o.name, o.price, o.priceCheck])).toEqual([
        ["Röstmeister", "5.99", "confirmed"],
      ]);
      expect(result.unparsed).toEqual([]);
    });

    it("leaves a note without a base price alone", () => {
      const note = [
        frag(503, 219, 9, NAME, "In deiner Filiale"),
        frag(503, 209, 7.5, TEXT, "an der Kasse"),
      ];
      const result = parseLeaflet([page([...header, ...note, ...cornerPrice])], "netto");
      expect(result.offers).toEqual([]);
    });

    it("does not choose between two texts", () => {
      const second = text.map((item) => ({ ...item, x: item.x + 25, y: item.y + 2 }));
      const result = parseLeaflet([page([...header, ...text, ...second, ...cornerPrice])], "netto");
      expect(result.offers).toEqual([]);
    });
  });
});

describe("what REWE's leaflet of the week after showed", () => {
  it("reads a former price set in the price's font over the price", () => {
    const lamp = [
      frag(184, 96, 7.5, BOLD, "Lumo"),
      frag(184, 87, 7.5, BOLD, "Stehleuchte"),
      frag(184, 78, 7.5, BODY, "je St."),
      // crossed out: euros and raised cents, smaller than the price below
      frag(282, 114, 25, DIGITS, "17."),
      frag(300, 120, 17.5, DIGITS, "99"),
      frag(267, 55, 41, DIGITS, "9."),
      frag(285, 64, 28.7, DIGITS, "99"),
    ];
    const result = parseLeaflet([page(lamp)], "rewe");
    expect(result.offers.map((o) => [o.name, o.price, o.oldPrice])).toEqual([
      ["Lumo Stehleuchte", "9.99", "17.99"],
    ]);
    expect(result.unparsed).toEqual([]);
  });

  it("keeps the price of the tile above apart from the price below it", () => {
    // Two tiles, one over the other: the upper price is as large as the lower one.
    const upper = reweTile(
      18,
      300,
      [
        [true, "Almkäse"],
        [false, "je 100 g"],
      ],
      "1.99",
    );
    const lower = reweTile(
      18,
      200,
      [
        [true, "Bergkäse"],
        [false, "je 100 g"],
      ],
      "0.99",
    );
    const result = parseLeaflet([page([...upper, ...lower])], "rewe");
    expect(result.offers.map((o) => [o.name, o.price, o.oldPrice])).toEqual([
      ["Almkäse", "1.99", undefined],
      ["Bergkäse", "0.99", undefined],
    ]);
  });

  describe("a tall tile: text at the top, the price at its foot", () => {
    const text = [
      frag(411, 872, 7.5, BOLD, "Perlhof"),
      frag(411, 863, 7.5, BOLD, "Sekt"),
      frag(411, 854, 7.5, BODY, "je 0,75-l-Fl."),
      frag(411, 845, 7.5, BODY, "(1 l = 3.72)"),
    ];
    const price = [frag(538, 596, 57, DIGITS, "2."), frag(562, 608, 39.9, DIGITS, "79")];

    it("gives the text the price far below it", () => {
      const result = parseLeaflet([page([...text, ...price])], "rewe");
      expect(result.offers.map((o) => [o.name, o.price, o.priceCheck])).toEqual([
        ["Perlhof Sekt", "2.79", "confirmed"],
      ]);
      expect(result.unparsed).toEqual([]);
    });

    it("does not choose between two texts", () => {
      const second = text.map((item) => ({ ...item, x: item.x - 60 }));
      const result = parseLeaflet([page([...text, ...second, ...price])], "rewe");
      expect(result.offers).toEqual([]);
    });
  });
});

describe("REWE's bonus stickers", () => {
  /** The sticker in a tile's top left corner: the amount over the word. */
  const sticker = (x: number, y: number, amount: string, sign = "€"): Fragment[] => [
    frag(x, y, 11, BODY, "Bonus"),
    frag(x + 1, y + 11, 14, BODY, amount),
    frag(x + (sign === "€" ? 31 : 18), y + 11, 14, BODY, sign),
  ];
  const tile = (x: number, top: number, name: string, price: string): Fragment[] =>
    reweTile(
      x,
      top,
      [
        [true, name],
        [false, "versch. Sorten,"],
        [false, "je 100-g-Pckg."],
      ],
      price,
    );
  const bonuses = (items: Fragment[]): [string, string | undefined][] =>
    parseLeaflet([page(items)], "rewe").offers.map((o) => [o.name, o.bonus]);

  it("mark the offer of their tile, not the one beside or above it", () => {
    const items = [
      ...tile(18, 620, "Bergkäse", "1.49"),
      ...tile(18, 440, "Almsalami", "1.99"),
      ...tile(172, 440, "Hofschinken", "1.39"),
      ...tile(326, 440, "Landleber", "1.29"),
      ...sticker(50, 547, "0,10"),
      ...sticker(203, 548, "10", "%"),
    ];
    expect(bonuses(items)).toEqual([
      ["Bergkäse", undefined],
      ["Almsalami", "0,10 €"],
      ["Hofschinken", "10 %"],
      ["Landleber", undefined],
    ]);
  });

  it("mark an offer whose text stands beside the picture, or far down a tall tile", () => {
    const beside = [...tile(136, 520, "Hauswein", "2.99"), ...sticker(45, 556, "0,20")];
    expect(bonuses(beside)).toEqual([["Hauswein", "0,20 €"]]);
    const tall = [
      ...tile(19, 620, "Obstsaft", "2.29"),
      ...tile(224, 830, "Obstsalat", "2.39"),
      ...sticker(50, 873, "0,20"),
    ];
    expect(bonuses(tall).sort()).toEqual([
      ["Obstsaft", "0,20 €"],
      ["Obstsalat", undefined],
    ]);
  });

  it("mark the offer right of a banner that carries the sticker", () => {
    const items = [
      frag(43, 724, 10.5, BODY, "zum Aktionspreis"),
      frag(64, 712, 10.5, BODY, "kaufen,"),
      ...sticker(73, 682, "0,30"),
      frag(68, 666, 10.5, BODY, "in der"),
      frag(58, 653, 10.5, BODY, "REWE App"),
      frag(61, 641, 10.5, BODY, "sammeln"),
      ...reweTile(
        233,
        715,
        [
          [true, "Festsekt"],
          [false, "trocken oder"],
          [false, "halbtrocken,"],
          [false, "11% Vol.,"],
          [false, "je 0,75-l-Fl."],
          [false, "(1 l = 3.72)"],
        ],
        "2.79",
      ),
      ...tile(60, 560, "Kräuterlikör", "14.99"),
    ];
    expect(bonuses(items)).toEqual([
      ["Festsekt", "0,30 €"],
      ["Kräuterlikör", undefined],
    ]);
  });

  it("are not taken from the programme's adverts, nor given to a tile out of reach", () => {
    const items = [
      // a headline of the programme, and a sticker over products without a price
      frag(169, 899, 27.5, BODY, "Bonus"),
      frag(171, 927, 35, BODY, "0,10"),
      ...sticker(459, 600, "1,00"),
      ...tile(18, 300, "Bergkäse", "1.49"),
    ];
    expect(bonuses(items)).toEqual([["Bergkäse", undefined]]);
  });
});

describe("Netto's stickers of extra PAYBACK points", () => {
  const POINTS = "PAYBACK-Bold";
  /** The sticker over a tile's price: the number over the word, each printed twice. */
  const sticker = (x: number, y: number, amount: string): Fragment[] =>
    [0, 1].flatMap(() => [
      { ...frag(x, y, 9.3, POINTS, "Extra°Punkte"), width: 50 },
      frag(x + 13, y + 11, 20, POINTS, amount),
    ]);
  const header = [frag(180, 800, 14, NAME, "Montag 14.12. – Samstag 19.12.26")];
  const points = (items: Fragment[]): [string, string | undefined][] =>
    parseLeaflet([page([...header, ...items])], "netto")
      .offers.map((o): [string, string | undefined] => [o.name, o.bonus])
      .sort();

  it("mark the offer under them, not the one beside it", () => {
    const items = [
      ...nettoTile(26, 430, ["Landbrot"], ["1000 g"], "1.29"),
      ...nettoTile(204, 430, ["Hofsalat"], ["400 g"], "1.99"),
      ...nettoTile(383, 430, ["Malzbräu"], ["20 x 0,5 Liter"], "9.99"),
      ...sticker(200, 470, "20"),
      ...sticker(380, 500, "1.000"),
    ];
    expect(points(items)).toEqual([
      ["Hofsalat", "20 Punkte"],
      ["Landbrot", undefined],
      ["Malzbräu", "1.000 Punkte"],
    ]);
  });

  it("are left alone over something that is no offer, and in coupons", () => {
    const items = [
      ...nettoTile(204, 430, ["Hofsalat"], ["400 g"], "1.99"),
      // over a prepaid card without a price, far from every offer
      ...sticker(40, 700, "500"),
      // a coupon for a whole group of goods
      frag(95, 494, 34, "PAYBACK-Regular", "44"),
      frag(127, 494, 23, "PAYBACK-Regular", "FACH"),
      frag(173, 494, 23, "PAYBACK-Regular", "°P"),
    ];
    expect(points(items)).toEqual([["Hofsalat", undefined]]);
  });
});

const E_HEAD = "EDEKAHead-Black";
const E_BOLD = "EDEKAText-Bold";
const E_TEXT = "EDEKAText-Regular";

/** A price as EDEKA's leaflet for the screen prints it: a page of 1080 by 1920, all of it large. */
function edekaPrice(x: number, y: number, price: string, size = 116.2): Fragment[] {
  const [euros = "", cents = ""] = price.split(".");
  const first = frag(x, y, size, E_HEAD, `${euros}.`);
  return [first, frag(x + first.width + 1, y + size * 0.27, size * 0.625, E_HEAD, cents)];
}

/** Lines of bold and regular pieces, set flush right. */
function edekaText(right: number, top: number, lines: [bold: boolean, text: string][][]) {
  return lines.flatMap((pieces, row) => {
    const made = pieces.map(([bold, text]) =>
      frag(0, top - row * 30, bold ? 28 : 24, bold ? E_BOLD : E_TEXT, text),
    );
    let x = right - made.reduce((sum, piece) => sum + piece.width, 0) - 6 * (made.length - 1);
    for (const piece of made) {
      piece.x = x;
      x += piece.width + 6;
    }
    return made;
  });
}

/** A tile: the text left of the price, its last line a little under the price's baseline. */
function edekaTile(x: number, y: number, lines: [bold: boolean, text: string][][], price: string) {
  return [
    ...edekaText(x - 36, y - 20 + (lines.length - 1) * 30, lines),
    ...edekaPrice(x, y, price),
  ];
}

describe("a leaflet in EDEKA's layout", () => {
  const week = frag(120, 1500, 30, E_TEXT, "Gültig KW51 • 14.12.–19.12.2026");
  const oranges: [boolean, string][][] = [
    [[true, "Sonnenhof"]],
    [
      [true, "Saftorangen"],
      [false, "aus Spanien,"],
    ],
    [[false, "Klasse I, 2 kg (1 kg = 1,67)"]],
  ];
  const read = (items: Fragment[]) => parseLeaflet([page([week, ...items])], "edeka");

  it("is told by its fonts", () => {
    expect(detectRetailer([page(edekaTile(500, 1300, oranges, "3.33"))])).toBe("edeka");
  });

  it("is not read where another layout's fonts prevail", () => {
    const other = Array.from({ length: 12 }, (_, i) =>
      frag(100, 1800 - i * 40, 24, "AmericanTypewriterStd-Med", "Hausgemachte Knödel"),
    );
    expect(detectRetailer([page([...edekaPrice(500, 300, "1.99"), ...other])])).toBeUndefined();
  });

  it("takes the bold pieces of the lines for the name and the rest for the details", () => {
    const { offers, unparsed } = read(edekaTile(500, 1300, oranges, "3.33"));
    expect(unparsed).toEqual([]);
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({
      retailer: "edeka",
      name: "Sonnenhof Saftorangen",
      description: "aus Spanien, Klasse I",
      unit: "2 kg",
      basePrice: "(1 kg = 1,67)",
      price: "3.33",
      priceCheck: "confirmed",
      validFrom: "2026-12-14",
      validTo: "2026-12-19",
    });
  });

  it("returns the offer's box in the page's own measure", () => {
    const [offer] = read(edekaTile(500, 1300, oranges, "3.33")).offers;
    expect(offer?.box.x).toBeGreaterThan(100);
    expect(offer?.box.x).toBeLessThan(464);
    expect(offer?.box.y).toBeCloseTo(1280, 0);
    expect((offer?.box.x ?? 0) + (offer?.box.width ?? 0)).toBeGreaterThan(600);
  });

  it("keeps a word that links two pieces of the name, also over the end of a line", () => {
    const rolls: [boolean, string][][] = [
      [
        [true, "Dinkelbrötchen"],
        [false, "oder"],
      ],
      [
        [true, "Roggenbrötchen"],
        [false, "auch"],
        [true, "Bio"],
      ],
      [[false, "frisch gebacken, Stück"]],
    ];
    const [offer] = read(edekaTile(500, 1300, rolls, "0.49")).offers;
    expect(offer?.name).toBe("Dinkelbrötchen oder Roggenbrötchen auch Bio");
    expect(offer?.description).toBe("frisch gebacken, Stück");
  });

  it("drops the reference mark that hangs before a name set flush left", () => {
    const cheese = [
      frag(760, 1550, 28, E_BOLD, "¹Bergkäse"),
      frag(767, 1520, 24, E_TEXT, "aus Kuhmilch,"),
      frag(767, 1490, 24, E_TEXT, "mind. 50% Fett, 100 g"),
      ...edekaPrice(900, 1330, "0.99"),
    ];
    expect(read(cheese).offers[0]).toMatchObject({ name: "Bergkäse", unit: "100 g" });
  });

  it("reads the recommended price beside the price as the former price", () => {
    const items = [
      ...edekaTile(500, 1300, oranges, "3.33"),
      frag(576, 1309, 26.1, E_HEAD, "UVP"),
      frag(576, 1286, 26.1, E_HEAD, "5.99"),
    ];
    expect(read(items).offers[0]?.oldPrice).toBe("5.99");
  });

  it("reads the price over the regular one, under the app's sticker, as the app price", () => {
    const items = [
      ...edekaTile(500, 1300, oranges, "3.33"),
      frag(492, 1611, 40.8, E_HEAD, "APP-PREIS"),
      ...edekaPrice(497, 1472, "2.99", 120),
    ];
    const { offers, unparsed } = read(items);
    expect(unparsed).toEqual([]);
    expect(offers[0]).toMatchObject({ price: "3.33", appPrice: "2.99" });
  });

  it("finds the regular price of a tile with the app price only in the footnote", () => {
    const spread: [boolean, string][][] = [
      [[true, "Morgenglück Nusscreme"]],
      [[false, "450 g (1 kg = 7,76)"]],
    ];
    const items = [
      ...edekaTile(500, 1300, spread, "3.49"),
      frag(492, 1445, 40.8, E_HEAD, "APP-PREIS"),
      frag(190, 20, 16, E_TEXT, "²Preis ohne App: Nusscreme: 3,99 (1 kg = 8,87)"),
    ];
    const { offers, unparsed } = read(items);
    expect(unparsed).toEqual([]);
    expect(offers[0]).toMatchObject({ price: "3.99", appPrice: "3.49", priceCheck: "confirmed" });
  });

  it("reports an app price whose regular price no footnote names", () => {
    const spread: [boolean, string][][] = [[[true, "Morgenglück Nusscreme"]], [[false, "450 g"]]];
    const items = [
      ...edekaTile(500, 1300, spread, "3.49"),
      frag(492, 1445, 40.8, E_HEAD, "APP-PREIS"),
    ];
    const { offers, unparsed } = read(items);
    expect(offers).toEqual([]);
    expect(unparsed.map((entry) => entry.text)).toEqual(["3.49: Morgenglück Nusscreme | 450 g"]);
  });

  it("ignores what the template left behind without showing it", () => {
    const [euros, cents] = edekaPrice(500, 1300, "3.33");
    if (!euros || !cents) throw new Error("a price has two pieces");
    const items = [
      ...edekaTile(500, 1300, oranges, "3.33"),
      frag(497, 1305, 107.4, E_HEAD, "0.00"),
      frag(492, 1300, 116.2, E_HEAD, "0."),
      frag(cents.x + 8, cents.y, cents.size, E_HEAD, "00"),
      { ...euros },
      frag(520, 1420, 30.6, E_HEAD, "-xx%*"),
      frag(510, 1250, 17.4, E_TEXT, "(1 kg/L = xxx)"),
    ];
    const { offers, unparsed } = read(items);
    expect(unparsed).toEqual([]);
    expect(offers.map((offer) => offer.price)).toEqual(["3.33"]);
  });

  it("reads a pack's price as the price of each piece from so many on", () => {
    const rolls: [boolean, string][][] = [
      [[true, "Kartoffelbrötchen"]],
      [
        [true, "hell"],
        [false, "oder"],
        [true, "dunkel"],
      ],
      [[false, "Preis bei Einzelkauf: 0,59"]],
    ];
    const items = [
      ...edekaTile(400, 122, rolls, "1.50"),
      frag(417, 276, 25.1, E_HEAD, "3 STÜCK"),
      frag(499, 130, 15.7, E_HEAD, "EINZELPREIS"),
      ...edekaPrice(492, 56, "0.50", 64.1),
    ];
    const { offers, unparsed } = read(items);
    expect(unparsed).toEqual([]);
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({
      name: "Kartoffelbrötchen hell oder dunkel",
      price: "0.59",
      tiers: [{ from: 3, unit: "Stück", price: "0.50" }],
    });
  });

  it("does not take what the loyalty scheme sells for an offer", () => {
    const items = [
      frag(908, 629, 18.5, E_HEAD, "Mit 20 Treuepunkten"),
      ...edekaPrice(908, 552, "36.99", 80.6),
    ];
    expect(read(items)).toMatchObject({ offers: [], unparsed: [] });
  });

  it("reads the week in its other wording", () => {
    const other = frag(120, 1500, 30, E_TEXT, "Gültig vom 28.12. bis 02.01.2027 · KW 53");
    const result = parseLeaflet([page([other, ...edekaTile(500, 1300, oranges, "3.33")])], "edeka");
    expect(result.offers[0]).toMatchObject({ validFrom: "2026-12-28", validTo: "2027-01-02" });
  });
});

const S_DIGITS = "AmericanTypewriterStd-BdCnd";
const S_BOLD = "AmericanTypewriterStd-Bold";
const S_TEXT = "AmericanTypewriterStd-Med";

/**
 * A price as the Scheck-in Center prints it: every piece twice, the euros a third time without
 * their point, and the point once more on its own.
 */
function scheckPrice(x: number, y: number, price: string): Fragment[] {
  const [euros = "", cents = ""] = price.split(".");
  const whole = { ...frag(x, y, 140, S_DIGITS, `${euros}.`), width: euros.length * 72 + 30 };
  const bare = { ...frag(x, y, 140, S_DIGITS, euros), width: euros.length * 72 };
  const point = frag(x + bare.width, y, 117, S_DIGITS, ".");
  const small = { ...frag(x + bare.width + 3, y + 42, 80, S_DIGITS, cents), width: 82 };
  return [small, { ...small }, bare, whole, point];
}

/** Lines of bold and regular pieces, set flush right, a narrow space between the pieces. */
function scheckText(right: number, top: number, lines: [bold: boolean, text: string][][]) {
  return lines.flatMap((pieces, row) => {
    const made = pieces.map(([bold, text]) =>
      frag(0, top - row * 22.5, bold ? 24 : 21, bold ? S_BOLD : S_TEXT, text),
    );
    let x = right - made.reduce((sum, piece) => sum + piece.width, 0) - 4.5 * (made.length - 1);
    for (const piece of made) {
      piece.x = x;
      x += piece.width + 4.5;
    }
    return made;
  });
}

function scheckTile(x: number, y: number, lines: [bold: boolean, text: string][][], price: string) {
  return [...scheckText(x - 20, y + (lines.length - 1) * 22.5, lines), ...scheckPrice(x, y, price)];
}

describe("a leaflet of the Scheck-in Center", () => {
  const head = [
    frag(
      600,
      1880,
      15,
      "AmericanTypewriterStd-Cond",
      "Angebote KW 51/2026 gültig vom 14.12. bis 19.12.2026",
    ),
    frag(700, 1860, 15, "AmericanTypewriterStd-Cond", "Online unter www.scheck-in-center.de"),
  ];
  const roast: [boolean, string][][] = [
    [
      [true, "Winzerbraten"],
      [false, "aus der"],
    ],
    [[false, "Keule, zart und saftig,"]],
    [[false, "500 g (1 kg = 7,98)"]],
  ];
  const read = (items: Fragment[]) => parseLeaflet([page([...head, ...items])], "edeka");

  it("is a leaflet of EDEKA, with the chain's name", () => {
    const sheets = [page([...head, ...scheckTile(370, 700, roast, "3.99")])];
    expect(detectRetailer(sheets)).toBe("edeka");
    const result = parseLeaflet(sheets, "edeka");
    expect(result.chain).toBe("Scheck-in Center");
    expect(result.scale).toBe(3);
  });

  it("is not told by its fonts alone", () => {
    const items = scheckTile(370, 700, roast, "3.99");
    expect(detectRetailer([page(items)])).toBeUndefined();
  });

  it("reads the price that is set several times over once", () => {
    const { offers, unparsed } = read(scheckTile(370, 700, roast, "3.99"));
    expect(unparsed).toEqual([]);
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({
      retailer: "edeka",
      name: "Winzerbraten",
      description: "aus der Keule, zart und saftig",
      unit: "500 g",
      basePrice: "(1 kg = 7,98)",
      price: "3.99",
      priceCheck: "confirmed",
      validFrom: "2026-12-14",
      validTo: "2026-12-19",
    });
  });

  it("reads a price of less than a euro", () => {
    const { offers } = read(scheckTile(370, 700, roast, "0.88"));
    expect(offers[0]?.price).toBe("0.88");
  });

  it("takes the price over the regular price for the app price", () => {
    const { offers, unparsed } = read([
      ...scheckTile(370, 700, roast, "3.99"),
      ...scheckPrice(370, 834, "3.49"),
      frag(378, 972, 21.3, S_BOLD, "0,50 € sparen"),
    ]);
    expect(unparsed).toEqual([]);
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({ name: "Winzerbraten", price: "3.99", appPrice: "3.49" });
  });

  it("keeps a price under a sticker that says what is saved, where no price stands under it", () => {
    const { offers } = read([
      ...scheckTile(370, 700, roast, "3.99"),
      frag(378, 840, 17.2, S_BOLD, "-40%"),
      frag(470, 715, 14.3, S_TEXT, "UVP"),
      frag(468, 700, 14.3, S_TEXT, "6.65"),
    ]);
    expect(offers[0]).toMatchObject({ price: "3.99", oldPrice: "6.65" });
    expect(offers[0]?.appPrice).toBeUndefined();
  });

  it("takes the regular price of an app price from the footnote", () => {
    const { offers } = read([
      ...scheckTile(370, 700, roast, "3.49"),
      frag(
        100,
        40,
        16,
        "AmericanTypewriterStd-Cond",
        "²Preis ohne App: Winzerbraten: 3,99 (1 kg = 7,98)",
      ),
    ]);
    expect(offers[0]).toMatchObject({ price: "3.99", appPrice: "3.49" });
  });

  it("does not take a sticker in small bold type for a product", () => {
    const { offers, unparsed } = read([
      ...scheckTile(370, 700, roast, "3.99"),
      frag(250, 860, 17.1, S_BOLD, "DURCH"),
      frag(230, 842, 17.1, S_BOLD, "EIGENIMPORT"),
      frag(235, 824, 17.1, S_BOLD, "PREISWERT"),
    ]);
    expect(unparsed).toEqual([]);
    expect(offers.map((offer) => offer.name)).toEqual(["Winzerbraten"]);
  });

  it("reads a text of one line", () => {
    const line: [boolean, string][][] = [
      [
        [true, "Hofjoghurt"],
        [false, "versch. Sorten, 150 g (1 kg = 2,60)"],
      ],
    ];
    const { offers } = read(scheckTile(800, 700, line, "0.39"));
    expect(offers[0]).toMatchObject({ name: "Hofjoghurt", unit: "150 g", price: "0.39" });
  });

  it("notes the price of a carton as the price from so many pieces on", () => {
    const wine: [boolean, string][][] = [
      [[true, "Hügelwein"]],
      [[false, "trocken,"]],
      [[false, "0,75 L (1 L = 6,65)"]],
    ];
    const { offers, unparsed } = read([
      ...scheckText(1040, 1600, wine),
      ...scheckPrice(580, 1313, "4.99"),
      frag(597, 1443, 17.1, S_BOLD, "EINZELPREIS"),
      ...scheckPrice(783, 1320, "27.00"),
      frag(822, 1464, 22, S_BOLD, "6ER-KARTON"),
    ]);
    expect(unparsed).toEqual([]);
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({
      name: "Hügelwein",
      price: "4.99",
      tiers: [{ from: 6, unit: "Stück", price: "4.50" }],
    });
  });

  it("reads from a sticker the day an offer starts, and its only day", () => {
    const salad: [boolean, string][][] = [[[true, "Feldsalat"]], [[false, "Klasse I, 150 g"]]];
    const { offers } = read([
      ...scheckTile(370, 1300, roast, "3.99"),
      frag(250, 1440, 17.1, S_BOLD, "AB DONNERSTAG"),
      frag(268, 1420, 17.1, S_BOLD, "ERHÄLTLICH"),
      ...scheckTile(370, 700, salad, "0.99"),
      frag(77, 870, 15.8, S_BOLD, "NUR AM"),
      frag(54, 854, 15.8, S_BOLD, "DONNERSTAG"),
      ...scheckTile(900, 100, [[[true, "Landbrot"]], [[false, "750 g"]]], "2.49"),
    ]);
    const days = (name: string) => {
      const found = offers.find((offer) => offer.name === name);
      return [found?.validFrom, found?.validTo];
    };
    expect(days("Winzerbraten")).toEqual(["2026-12-17", "2026-12-19"]);
    expect(days("Feldsalat")).toEqual(["2026-12-17", "2026-12-17"]);
    expect(days("Landbrot")).toEqual(["2026-12-14", "2026-12-19"]);
  });

  it("takes a day sticker in large type for the whole page", () => {
    const { offers } = read([
      frag(113, 1598, 36.4, S_BOLD, "AB DONNERSTAG"),
      ...scheckTile(370, 700, roast, "3.99"),
      ...scheckTile(900, 100, [[[true, "Landbrot"]], [[false, "750 g"]]], "2.49"),
    ]);
    expect(offers.map((offer) => offer.validFrom)).toEqual(["2026-12-17", "2026-12-17"]);
  });

  it("drops the words of an advert around the name", () => {
    const rolls: [boolean, string][][] = [
      [[true, "Da gibt es in unserem"]],
      [[true, "Backshop knusprige"]],
      [[true, "Hörnchen für nur"]],
      [[false, "Stück"]],
    ];
    const { offers } = read(scheckTile(370, 700, rolls, "0.29"));
    expect(offers[0]?.name).toBe("knusprige Hörnchen");
  });

  it("leaves out what the template left behind", () => {
    const { offers, unparsed } = read([
      ...scheckTile(370, 700, roast, "3.99"),
      ...scheckPrice(890, 700, "0.00"),
      frag(733, 722, 24, S_BOLD, "Oberzeile"),
      frag(627, 700, 21, S_TEXT, "UnterzeileGrundpreis"),
    ]);
    expect(unparsed).toEqual([]);
    expect(offers).toHaveLength(1);
  });
});

const C_BOLD = "Interstate-Bold";
const C_TEXT = "Interstate-Light";

/** A tile of a CAP-Markt: the text flush left, the price in one piece right of its last lines. */
function capTile(x: number, top: number, name: string[], details: string[], price: string) {
  const items = name.map((text, i) => frag(x, top - i * 16, 14, C_BOLD, text));
  let y = top - (name.length - 1) * 16 - 16;
  for (const text of details) {
    items.push(frag(x, y, 10, C_TEXT, text));
    y -= 12;
  }
  items.push({ ...frag(x + 118, y + 5, 20, C_BOLD, price), width: 44 });
  return items;
}

describe("a leaflet of a CAP-Markt", () => {
  const head = [
    frag(28, 815, 10, C_BOLD, "Gültig vom 21.12. bis 24.12.2026"),
    frag(89, 852, 11, C_BOLD, "cap-markt.de/aktionen/frische-koepfe"),
  ];
  const read = (items: Fragment[]) => parseLeaflet([page([...head, ...items])], "edeka");
  const coffee = capTile(
    247,
    616,
    ["Bergland", "Röstkaffee"],
    ["verschiedene Sorten", "500g Packung", "1kg = 11,98€"],
    "5,99",
  );

  it("is a leaflet of EDEKA, with the chain's name", () => {
    const sheets = [page([...head, ...coffee])];
    expect(detectRetailer(sheets)).toBe("edeka");
    const result = parseLeaflet(sheets, "edeka");
    expect(result.chain).toBe("CAP-Markt");
    expect(result.scale).toBeUndefined();
  });

  it("is not told by its fonts alone", () => {
    expect(detectRetailer([page(coffee)])).toBeUndefined();
  });

  it("reads the price with a comma and the base price without brackets", () => {
    const { offers, unparsed } = read(coffee);
    expect(unparsed).toEqual([]);
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({
      retailer: "edeka",
      name: "Bergland Röstkaffee",
      description: "verschiedene Sorten",
      unit: "500g Packung",
      basePrice: "(1 kg = 11,98)",
      price: "5.99",
      priceCheck: "confirmed",
      validFrom: "2026-12-21",
      validTo: "2026-12-24",
    });
  });

  it("keeps the origin over the name as a detail", () => {
    const items = [
      frag(48, 392, 10, C_TEXT, "Spanien"),
      ...capTile(48, 372, ["Blutorangen"], ["Klasse I", "1,5Kg Netz", "1kg = 2,66€"], "3,99"),
    ];
    const { offers } = read(items);
    expect(offers[0]).toMatchObject({
      name: "Blutorangen",
      description: "Spanien Klasse I",
      unit: "1,5Kg Netz",
      price: "3.99",
      priceCheck: "confirmed",
    });
  });

  it("keeps a base price for a range of pack sizes without checking the price against it", () => {
    const { offers } = read(
      capTile(645, 616, ["Nordeis"], ["750–900ml Packung", "1l = 1,99–2,65€"], "1,79"),
    );
    expect(offers[0]).toMatchObject({
      unit: "750–900ml Packung",
      basePrice: "(1 l = 1,99–2,65)",
      price: "1.79",
    });
    expect(offers[0]?.priceCheck).toBeUndefined();
  });

  it("does not take the stores' addresses for products", () => {
    const { offers } = read([
      ...coffee,
      frag(980, 300, 9, C_BOLD, "Musterstadt,"),
      frag(980, 290, 9, C_TEXT, "Beispielweg 4"),
      frag(980, 280, 9, C_TEXT, "Tel.: 01234 567890"),
    ]);
    expect(offers).toHaveLength(1);
  });
});
