import { describe, expect, it } from "vitest";
import {
  brandDepartments,
  DEPARTMENTS as D,
  groupOf,
  groupsOf,
  guessDepartment,
  guessLeafletDepartment,
  OTHER_GROUP,
} from "../src/classify";

/** title | subtitle | description | unit */
function offer(line: string) {
  const [title = "", subtitle = "", description = "", unit = ""] = line.split("|");
  return { title, subtitle, description, unit };
}

describe("guessDepartment", () => {
  it.each([
    // Fresh food: origin, quality class, pot size
    ["Span. Zitronen||Sorte laut Auszeichnung, Kl. I", D.produce],
    ["Dtsch. Zwiebeln||KI. II", D.produce], // Kaufland's typo for "Kl."
    ["Weihnachtsstern Busch||versch. Farben, Topf Ø 23 cm", D.produce],
    ["Norweg. Lachsfiletseite||mit Haut, gekühlt", D.fish],
    ["K-PURLAND|Schälrippchen XXL|vom Schwein, natur, gekühlt", D.meat],
    ["K-PURLAND|Filetsteak|vom Jungbullen, gekühlt", D.meat],
    ["K-CLASSIC|Bayr. Leberkäse|ofengebacken, gekühlt", D.meat], // not cheese
    ["RÜGENWALDER MÜHLE|Teewurst oder Leberwurst|", D.meat], // not tea
    ["ZIMMERMANN|Glühweinschinken|", D.meat], // not wine
    // Chilled and frozen
    ["K-CLASSIC|Gouda mittelalt|am Stück, 48 % Fett i. Tr., gekühlt", D.dairy],
    ["ZOTT|Monte Snack|Milchcreme & Schoko-Nuss, gekühlt", D.dairy], // not a snack
    ["MÜLLER|Reine Buttermilch|max. 1 % Fett (+ 0.25 Flaschenpfand), gekühlt", D.dairy],
    ["IGLO|Schlemmer-Filet|Fisch-Filet, tiefgefroren", D.frozen],
    ["ORIGINAL WAGNER|Steinofen-Pizza oder -Flammkuchen|versch. Sorten, tiefgefroren", D.frozen],
    // Shelves
    ["K-CLASSIC|Hot-Dog-Brötchen|supersoft", D.staples],
    ["K-CLASSIC|Hamburger-Brötchen|", D.staples], // not meat
    ["NUTELLA|Nuss-Nugat-Creme|Brotaufstrich", D.staples],
    ["HEINZ|Tomaten-Ketchup|die Klassiker", D.deli],
    ["K-CLASSIC|Sonnenblumenöl|reich an natürlichem Vitamin E", D.deli],
    ["GOLSSENER|Fleischsalat|", D.deli], // not meat
    ["LINDT|Vollmilchschokoladen-Figur|versch. Ausführungen", D.sweets], // not milk
    ["K-WINTER EDITION|Weinbrand-Fässchen|in Zartbitterschokolade, enthält Alkohol", D.sweets],
    ["KINDER|Bueno|Original", D.sweets],
    ["TEEKANNE|Wintertee|versch. Sorten", D.sweets],
    ["IDEE KAFFEE|Filterkaffee|gemahlen", D.sweets],
    // Drinks: deposit, alcohol, bottle size
    ["BAYREUTHER|Hell|(+ 3.10 Pfand)|je Ka. 20 x 0,5-l-Fl.", D.drinks],
    ["BALLANTINE'S|Finest Blended Scotch Whisky|mit Noten von Schokolade, 40 Vol. %", D.drinks],
    ["FÜRST VON METTERNICH|Sekt|versch. Sorten|je 0,75-l-Fl.", D.drinks], // not "Mett"
    ["ARIZONA|Teegetränk|Erfrischungsgetränk auf Teebasis", D.drinks],
    ["GRAND SUD|Franz. Wein|Merlot oder Chardonnay|je 1-l-Fl.", D.drinks],
    // Drugstore
    ["K-CONCEPT+ SPORTS|Protein-Riegel Crunchy|mit Himbeer-Geschmack", D.drugstore],
    ["PERSIL|Voll- oder Colorwaschmittel|Pulver oder Gel", D.drugstore],
    ["K-CLASSIC|Hundenahrung Kroketten|versch. Sorten", D.drugstore],
    // Non-food: Kaufland lists its properties with ">"
    ["ELLESSE|Herren-Winterjacke|> Aus Polyester > Größen M - XXL", D.leisure],
    ["LEGO CITY|»Traktor« Bau- und Spielset 60498|> Mit 4 großen Traktorreifen", D.leisure],
    ["PHILIPS|Wasserkocher »HD 9314.90«|> Fassungsvermögen ca. 1,7 l", D.electro],
    ["ENERGIZER|Knopfzellen CR2032|", D.electro], // no description at all
    ["SILIT|Topf-Set »Diamant«|> Aus rostfreiem Edelstahl", D.home],
    ["|Deko-Figur Elch|> Aus Mangoholz > Mit Juteband", D.home],
    ["|Nikolaus-Stiefel|> Aus Polyester > Größe ca. 24 x 35 cm", D.home], // not a shoe
  ])("%s", (line, department) => {
    expect(guessDepartment(offer(line))).toBe(department);
  });

  it("says nothing when the texts do not tell", () => {
    expect(guessDepartment(offer("ACME|Wochenknüller|versch. Sorten"))).toBeUndefined();
    expect(guessDepartment(offer("||"))).toBeUndefined();
  });

  it("falls back to the brand when all its other offers are in one category", () => {
    const brands = brandDepartments([
      { title: "K-PURLAND", department: D.meat },
      { title: "K-Purland", department: D.meat },
      { title: "K-CLASSIC", department: D.dairy },
      { title: "K-CLASSIC", department: D.deli },
      { title: "", department: D.produce },
    ]);
    expect([...brands]).toEqual([["k-purland", D.meat]]);
    expect(guessDepartment(offer("K-PURLAND|Minutenpfanne"), brands)).toBe(D.meat);
    expect(guessDepartment(offer("K-CLASSIC|Wochenknüller"), brands)).toBeUndefined();
    // The texts win over the brand
    expect(guessDepartment(offer("K-PURLAND|Kräuterbutter"), brands)).toBe(D.dairy);
  });
});

describe("guessLeafletDepartment", () => {
  const of = (name: string, description?: string) =>
    guessLeafletDepartment({ name, ...(description !== undefined && { description }) });

  it("tells household goods from the food they are named after", () => {
    expect(of("Raclette-Grill", "• regelbarer Thermostat")).toBe("Elektro, Büro, Medien");
    expect(of("Raclette Zubehör", "• aus Holz")).toBe("Heim, Haus");
    expect(of("Raclette Käse", "in Scheiben")).toBe("Molkereiprodukte, Fette");
    expect(of("Damen Lammfell Hausschuhe³", "• Obermaterial")).toBe(
      "Bekleidung, Auto, Freizeit, Spiel",
    );
    expect(of("Bambus Küchenutensilien³", "• Kochlöffel")).toBe("Heim, Haus");
    expect(of("Hochrandpfanne")).toBe("Heim, Haus");
    expect(of("Gemüsepfanne", "tiefgefroren")).toBe("Tiefkühlkost");
  });

  it("takes anything described in bullet points for a household article", () => {
    expect(of("Zauberwürfel Quux", "• mit Griff")).toBe("Heim, Haus");
    expect(of("Zauberwürfel Quux", "mit Griff")).toBeUndefined();
  });

  it("reads the leaflets' word for frozen food", () => {
    expect(of("Lachsfilet", "tiefgekühlt")).toBe("Tiefkühlkost");
    expect(of("Lachsfilet", "gekühlt")).toBe("Fisch");
    expect(of("Bratapfeleis")).toBe("Tiefkühlkost");
    expect(of("Wildreis")).not.toBe("Tiefkühlkost");
  });

  it("is not misled by a word that names another kind of goods", () => {
    expect(of("Gulaschsuppe")).toBe("Feinkost, Konserven");
    expect(of("Hofgut Rinder Fond")).toBe("Feinkost, Konserven");
    expect(of("Frischer Flammkuchenteig")).toBe("Feinkost, Konserven");
    expect(of("Walnussöl")).toBe("Feinkost, Konserven");
    expect(of("Walnusskerne")).toBe("Grundnahrungsmittel");
    expect(of("Hofgut Schoko Pudding")).toBe("Molkereiprodukte, Fette");
    expect(of("Hofgut Räucherkäse Natur oder Schinken")).toBe("Molkereiprodukte, Fette");
    expect(of("Hofgut Eiskaffee")).toBe("Molkereiprodukte, Fette");
    expect(of("Bio Matcha Hafer-Drink")).toBe("Molkereiprodukte, Fette");
    expect(of("Kuvertüre Vollmilch")).toBe("Grundnahrungsmittel");
    expect(of("Aperitivo Platte", "mit Salami")).toBe("Fleisch, Geflügel, Wurst");
  });

  it("takes what carries a deposit for a drink, except yoghurt in a jar", () => {
    expect(of("Quux Bio Tee", "versch. Sorten zzgl. Pfand 0.25")).toBe("Getränke, Spirituosen");
    expect(of("Quux Bio Tee", "versch. Sorten")).toBe("Kaffee, Tee, Süßwaren, Knabberartikel");
    expect(of("Hofgut Joghurt", "versch. Sorten, zzgl. 0.15 Pfand")).toBe(
      "Molkereiprodukte, Fette",
    );
  });

  it("puts fresh pasta with the ready meals and dry pasta with the staples", () => {
    expect(of("Spätzle", "gekühlt, versch. Sorten")).toBe("Feinkost, Konserven");
    expect(of("Spätzle", "versch. Sorten")).toBe("Grundnahrungsmittel");
  });

  it("tells a utensil from an appliance", () => {
    expect(of("Zerkleinerer", "• ca. 500 Watt")).toBe("Elektro, Büro, Medien");
    expect(of("Zerkleinerer", "• manuelle Bedienung")).toBe("Heim, Haus");
    expect(of("Wasserfilter-Kanne", "• ca. 3 l")).toBe("Heim, Haus");
  });

  it("knows fruit and vegetables by name, but not what is made of them", () => {
    expect(of("Bananen", "Costa Rica")).toBe("Obst, Gemüse, Pflanzen");
    expect(of("Honigtomaten", "Niederlande")).toBe("Obst, Gemüse, Pflanzen");
    expect(of("Bio Mehrkornbrot²")).toBe("Grundnahrungsmittel");
    expect(of("Knoblauchwurst", "im Ring")).toBe("Fleisch, Geflügel, Wurst");
    expect(of("Ingwer Shots", "zzgl. 0.25 Pfand")).toBe("Getränke, Spirituosen");
    expect(of("Abflussreiniger-Sticks mit Apfel-Duft")).toBe("Drogerie, Tiernahrung");
    expect(of("Tomatenketchup")).toBe("Feinkost, Konserven");
  });

  it("reads alcohol and deposit as the leaflets print them", () => {
    expect(of("Carta Quux", "37,5 % Vol.")).toBe("Getränke, Spirituosen");
    expect(of("Quelle Quux", "zzgl. Pfand 3.30")).toBe("Getränke, Spirituosen");
  });

  it("places what the shared rules leave open", () => {
    expect(of("Citterio Mortadella", "mit Pistazien")).toBe("Fleisch, Geflügel, Wurst");
    expect(of("Sardellenfilets")).toBe("Fisch");
    expect(of("Bio Eier")).toBe("Molkereiprodukte, Fette");
    expect(of("Ritter Sport Bunte Vielfalt")).toBe("Kaffee, Tee, Süßwaren, Knabberartikel");
    expect(of("Hefezopf")).toBe("Grundnahrungsmittel");
    expect(of("Hummus")).toBe("Feinkost, Konserven");
    expect(of("Müllbeutel mit Zugband")).toBe("Drogerie, Tiernahrung");
  });

  it("says nothing where nothing can be said", () => {
    expect(of("Xyzzy Quux")).toBeUndefined();
  });

  it("leaves the rules for Kaufland's offers as they were", () => {
    // Kaufland's titles carry the brand; a grill there is described with "> …".
    expect(guessDepartment({ title: "", subtitle: "Raclette-Grill" })).toBe(
      "Molkereiprodukte, Fette",
    );
  });
});

describe("groupOf", () => {
  it.each([
    ["K-PURLAND|Schinkenbraten|vom Schwein, gekühlt", "Schwein"], // a cut, not ham
    ["K-PURLAND|Schinkengulasch|", "Schwein"],
    ["K-CLASSIC|Kochhinterschinken|", "Schinken & Speck"],
    ["MARCHER|Schweinefilet im Speckmantel|", "Schwein"],
    ["K-PURLAND|Filetsteak|vom Jungbullen, mind. 21 Tage gereift", "Rind & Kalb"],
    ["K-PURLAND|Rinderhackfleisch|", "Hackfleisch & Burger"],
    ["GUTFRIED|Geflügel- oder Hähnchen- Fleischwurst|", "Wurst & Aufschnitt"],
    ["K-PURLAND|Putenschnitzel|aus dem Brustfilet", "Geflügel"],
    ["Lammkeule|mit Knochen|", "Lamm & Wild"],
    ["ACME|Spezialität|", OTHER_GROUP],
  ])("meat: %s", (line, group) => {
    expect(groupOf(offer(line), D.meat)).toBe(group);
  });

  it.each([
    ["HELL|Energy Drink|koffeinhaltig (+ 0.25 Pfand)", "Limonade & Eistee"], // not "Helles"
    ["PAULANER|Münchner Hell|(+ 3.10 Pfand)", "Bier"],
    ["ERDINGER|Alkoholfrei|(+ 0.48 Pfand)", "Bier"],
    ["ROTHAUS|Tannenzäpfle|(+ 3.42 Pfand)|je Ka. 24 x 0,33-l-Fl.", "Bier"],
    ["DOPPIO PASSO|Primitivo IGT oder Alkoholfrei|Italien", "Wein, Sekt & Glühwein"],
    ["FREIXENET|Schaumwein|auch alkoholfrei 0,0 Vol. %", "Wein, Sekt & Glühwein"],
    ["BOMBAY|Gin & Tonic|alkoholisches Mixgetränk, 10 Vol. %", "Spirituosen"],
    ["GEROLSTEINER|Mineralwasser|versch. Sorten (+ 3.30 Pfand)", "Wasser"],
    ["HOHES C|Fruchtsaft|versch. Sorten", "Saft"],
  ])("drinks: %s", (line, group) => {
    expect(groupOf(offer(line), D.drinks)).toBe(group);
  });

  it.each([
    ["DALLMAYR|Prodomo|gemahlen oder ganze Bohnen", "Kaffee & Tee"],
    ["HARIBO|Fruchtgummis oder Lakritze|", "Fruchtgummi & Bonbons"],
    ["GLICO|Mikado-Sticks|umhüllt mit feiner Schokolade", "Schokolade & Pralinen"],
    ["PRINGLES|Chips|versch. Sorten", "Chips & Knabbereien"],
    ["LEIBNIZ|Zoo|Figuren-Butterkekse", "Gebäck & Kekse"],
    ["KINDER|Bueno|Original", "Schokolade & Pralinen"],
  ])("sweets: %s", (line, group) => {
    expect(groupOf(offer(line), D.sweets)).toBe(group);
  });

  it.each([
    [D.produce, "Span. Zitronen||Sorte laut Auszeichnung, Kl. I", "Obst"],
    [D.produce, "Dtsch. Speisekartoffeln||festkochend", "Gemüse & Salat"],
    [D.produce, "Weihnachtsstern Busch||versch. Farben, Topf Ø 23 cm", "Blumen & Pflanzen"],
    [D.fish, "Norw. Lachsfilet||mit Haut", "Frischer Fisch"],
    [D.fish, "Rotbarschstücke geräuchert||", "Geräuchert & mariniert"],
    [D.dairy, "AMMERLÄNDER|Butterkäse|", "Käse"], // not butter
    [D.dairy, "LECKERMÄULCHEN|Milch-Quark|", "Joghurt & Desserts"],
    [D.dairy, "MÜLLER|Reine Buttermilch|", "Milch & Sahne"], // not butter
    [D.dairy, "MEGGLE|Kräuter-Butter|", "Butter & Fette"],
    [D.frozen, "BRANDENBURGER|Hefeklöße|", "Kartoffeln & Klöße"], // not a burger
    [D.frozen, "SNACKMASTER|Mikrowellen-Pommes|", "Kartoffeln & Klöße"], // not a snack
    [D.frozen, "BLOCK HOUSE|American Burger|", "Fleisch & Geflügel"],
    [D.frozen, "BEN & JERRY'S|Eis|", "Eis"],
    [D.deli, "K-BIO|Bio-Olivenöl|extra nativ", "Saucen, Öl & Gewürze"], // not olives
    [D.deli, "GOLSSENER|Fleischsalat|", "Feinkost & Salate"],
    [D.deli, "MIRACEL WHIP|Salatcreme|", "Saucen, Öl & Gewürze"],
    [D.deli, "BONDUELLE|Goldmais|", "Konserven"],
    [D.staples, "Nuss-Nougat-Croissant||Plunderteiggebäck", "Brot & Backwaren"],
    [D.staples, "NUTELLA|Nuss-Nugat-Creme|", "Aufstriche & Honig"],
    [D.staples, "K-CLASSIC|Walnusskerne|", "Nüsse & Trockenfrüchte"],
    [D.staples, "BARILLA|Pasta-Sauce|", "Nudeln, Reis & Suppen"],
    [D.drugstore, "GUHL|Shampoo oder Spülung|", "Körperpflege"], // not dish washing
    [D.drugstore, "FIT|Geschirrspülmittel|", "Waschen & Reinigen"],
    [D.drugstore, "PAMPERS|Feuchttücher|", "Baby"],
    [D.drugstore, "FELIX|Katzennahrung|", "Tiernahrung"],
    [D.electro, "PHILIPS|Wasserkocher »HD 9314.90«|", "Küchengeräte"],
    [D.electro, "SHARP|QLED-Smart-TV »50JM5245E«|", "TV & Audio"],
    [D.electro, "VARTA|Alkaline-Batterien Baby C|", "Batterien & Leuchtmittel"],
    [D.home, "|Geschenkbox »Weihnachten«|", "Deko & Beleuchtung"], // not storage
    [D.home, "SILVERCREST®|Wassergläser|", "Kochen & Küche"],
    [D.home, "LEIFHEIT|Bodenwischer-Set »CLEAN TWIST«|", "Putzen & Wäsche"],
    [D.leisure, "|Kinder-Kostüm »Rumi«|", "Spielzeug"], // not clothing
    [D.leisure, "BEBECONFORT|Kinder-Sitzerhöhung »Gaia i-Fix«|", "Auto"],
    [D.leisure, "VTECH|Parkgarage »Tut Tut Babyflitzer«|", "Spielzeug"], // not a car cover
    [D.leisure, "NIKE|Herren-Sweathose|", "Bekleidung & Schuhe"],
    [D.leisure, "LIVARNO®|Kuscheldecke|", "Heimtextilien"],
  ])("%s: %s", (department, line, group) => {
    expect(groupOf(offer(line), department)).toBe(group);
  });

  it("lists the groups in display order", () => {
    expect(groupsOf(D.meat)).toEqual([
      "Schwein",
      "Rind & Kalb",
      "Geflügel",
      "Lamm & Wild",
      "Hackfleisch & Burger",
      "Wurst & Aufschnitt",
      "Schinken & Speck",
      OTHER_GROUP,
    ]);
    expect(groupsOf(D.drinks).at(0)).toBe("Wasser");
    expect(groupsOf(D.sweets).at(-1)).toBe(OTHER_GROUP);
    for (const department of Object.values(D)) {
      // Too few offers to split: gift cards have no groups.
      if (department === D.vouchers) expect(groupsOf(department)).toEqual([]);
      else expect(groupsOf(department).length).toBeGreaterThan(2);
    }
    expect(groupsOf("Aktionen und Sonstiges")).toEqual([]);
    expect(groupOf(offer("ARLA|Skyr"), "Aktionen und Sonstiges")).toBeUndefined();
  });
});
