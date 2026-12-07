// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ImportFile } from "../src/prospekt/import";
import { toLeaflet, type ImportedLeaflet, type Records } from "../src/prospekt/leaflet";
import { euro, mountLeafletPanel, pageList } from "../src/prospekt/panel";
import type { LeafletOffer, Retailer } from "../src/prospekt/parse";

const TODAY = "2026-12-08";
const box = { x: 0, y: 0, width: 10, height: 10 };
const offer = (
  retailer: Retailer,
  name: string,
  extra: Partial<LeafletOffer> = {},
): LeafletOffer => ({
  retailer,
  page: 2,
  name,
  price: "1.29",
  box,
  validFrom: "2026-12-07",
  validTo: "2026-12-12",
  ...extra,
});
const leaflet = (retailer: Retailer, offers: LeafletOffer[], fileName = "a.pdf"): ImportedLeaflet =>
  toLeaflet(
    { retailer, pages: 30, offers, unparsed: [], skippedPages: [], onlineOnly: 0 },
    fileName,
    TODAY,
  );

function memory(initial: ImportedLeaflet[] = []): Records & { values: Map<string, unknown> } {
  const values = new Map<string, unknown>(initial.map((l) => [l.retailer, l]));
  return {
    values,
    all: () => Promise.resolve([...values.values()]),
    put: (key, value) => Promise.resolve(void values.set(key, value)),
    delete: (key) => Promise.resolve(void values.delete(key)),
  };
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

function setup(importFile: ImportFile, records: Records | null = memory()) {
  const root = document.createElement("div");
  document.body.append(root);
  const onRetailer = vi.fn();
  const panel = mountLeafletPanel(root, {
    records,
    today: () => TODAY,
    importer: () => Promise.resolve(importFile),
    onRetailer,
  });
  const choose = async (): Promise<void> => {
    const input = root.querySelector<HTMLInputElement>("input[type=file]");
    if (!input) throw new Error("no file input");
    Object.defineProperty(input, "files", {
      configurable: true,
      value: [new File(["%PDF"], "rewe_2026_wk50_840183.pdf")],
    });
    input.dispatchEvent(new Event("change"));
    await settle();
  };
  const text = (selector: string): string => root.querySelector(selector)?.textContent ?? "";
  return { root, panel, onRetailer, choose, text };
}

beforeEach(() => {
  document.body.replaceChildren();
});

describe("the import panel", () => {
  it("asks for the retailer's leaflet and says where the file stays", async () => {
    const { panel, text } = setup(() => Promise.reject(new Error("unused")));
    panel.show("netto");
    await settle();
    expect(text(".zimport__title")).toBe("Netto-Prospekt importieren");
    expect(text(".zimport__steps")).toContain("netto-online.de");
    expect(text(".zimport__steps")).toContain("nur auf deinem Gerät gelesen");
  });

  it("shows what was read and stores it", async () => {
    const records = memory();
    const read = leaflet(
      "rewe",
      [offer("rewe", "Nudelhof Bandnudeln", { unit: "je 500-g-Pckg." }), offer("rewe", "Senf")],
      "rewe_2026_wk50_840183.pdf",
    );
    const { panel, choose, text, root } = setup(() => Promise.resolve(read), records);
    panel.show("rewe");
    await choose();
    expect(text(".zimport__title")).toBe("REWE-Prospekt");
    expect(text(".zimport__facts")).toBe(
      "2 Angebote · gültig 07.12.–12.12.2026 · Markt 840183 · importiert am 08.12.2026",
    );
    expect(text(".zimport__list")).toContain("Nudelhof Bandnudeln · je 500-g-Pckg.");
    expect(text(".zimport__list")).toContain("1,29\u00a0€");
    expect(root.querySelector(".zimport__details--check")).toBeNull();
    expect(records.values.get("rewe")).toEqual(read);
  });

  it("names what was left out and what to compare", async () => {
    const read: ImportedLeaflet = {
      ...leaflet("netto", [
        offer("netto", "Schinken", { priceCheck: "contradicted" }),
        offer("netto", "Landbrot", { priceCheck: "confirmed" }),
      ]),
      skippedPages: [46, 47, 66, 67, 68],
      onlineOnly: 1,
      unparsed: [{ page: 9, kind: "text", text: "Butter | (7.96 / kg)" }],
    };
    const { panel, choose, text, root } = setup(() => Promise.resolve(read));
    panel.show("netto");
    await choose();
    expect(text(".zimport__notes")).toContain("5 Seiten mit Angeboten des Online-Shops");
    expect(text(".zimport__notes")).toContain("S.\u00a046, 47, 66–68");
    expect(text(".zimport__notes")).toContain(
      "1 Angebot, das es nur online gibt, wurde ausgelassen.",
    );
    const check = root.querySelector(".zimport__details--check");
    expect(check?.textContent).toContain(
      "Bei 1 Angebot passen Preis und Grundpreis nicht zusammen",
    );
    expect(check?.textContent).toContain("Schinken");
    expect(check?.textContent).not.toContain("Landbrot");
    expect(root.textContent).toContain("1 Stelle konnte nicht gelesen werden.");
    expect(root.textContent).toContain("Butter | (7.96 / kg)");
  });

  it("switches to the retailer the file is from", async () => {
    const read = leaflet("netto", [offer("netto", "Landbrot")]);
    const { panel, choose, text, onRetailer } = setup(() => Promise.resolve(read));
    panel.show("rewe");
    await choose();
    expect(onRetailer).toHaveBeenCalledWith("netto");
    expect(text(".zimport__title")).toBe("Netto-Prospekt");
  });

  it("says why a file was not imported and keeps the leaflet it has", async () => {
    const records = memory([leaflet("rewe", [offer("rewe", "Senf")])]);
    const failing: ImportFile = () =>
      Promise.reject(Object.assign(new Error("x"), { reason: "unknown-leaflet" }));
    const { panel, choose, text } = setup(failing, records);
    panel.show("rewe");
    await settle();
    await choose();
    expect(text(".zimport__status")).toBe(
      "Die Datei wurde nicht als Prospekt von REWE oder Netto erkannt.",
    );
    expect(text(".zimport__title")).toBe("REWE-Prospekt");
    expect(records.values.size).toBe(1);
  });

  it("names the last day of an expired leaflet", async () => {
    const failing: ImportFile = () =>
      Promise.reject(Object.assign(new Error("x"), { reason: "expired", validTo: "2026-11-28" }));
    const { panel, choose, text } = setup(failing);
    panel.show("rewe");
    await choose();
    expect(text(".zimport__status")).toBe("Dieser Prospekt war bis 28.11.2026 gültig.");
  });

  it("does not show an unexpected error's text", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { panel, choose, text } = setup(() => Promise.reject(new Error("<b>stack</b>")));
    panel.show("rewe");
    await choose();
    expect(text(".zimport__status")).toBe("Der Prospekt konnte nicht gelesen werden.");
    error.mockRestore();
  });

  it("shows the progress and can be cancelled", async () => {
    let signal: AbortSignal | undefined;
    const slow: ImportFile = (_file, _today, options) =>
      new Promise((_resolve, reject) => {
        signal = options?.signal;
        options?.onProgress?.(3, 30);
        signal?.addEventListener("abort", () => {
          reject(Object.assign(new Error("x"), { reason: "cancelled" }));
        });
      });
    const { panel, choose, text, root } = setup(slow);
    panel.show("rewe");
    await choose();
    expect(text(".zimport__body")).toContain("Seite 3 von 30 wird gelesen");
    const cancel = [...root.querySelectorAll("button")].find((b) => b.textContent === "Abbrechen");
    cancel?.click();
    await settle();
    expect(signal?.aborted).toBe(true);
    expect(text(".zimport__status")).toBe("Der Import wurde abgebrochen.");
    expect(text(".zimport__title")).toBe("REWE-Prospekt importieren");
  });

  it("brings stored leaflets back and removes one on request", async () => {
    const records = memory([leaflet("netto", [offer("netto", "Landbrot")])]);
    const { panel, text, root } = setup(() => Promise.reject(new Error("unused")), records);
    panel.show("netto");
    await settle();
    expect(text(".zimport__facts")).toContain("1 Angebot ·");
    root.querySelector<HTMLButtonElement>("[data-action=remove]")?.click();
    await settle();
    expect(text(".zimport__title")).toBe("Netto-Prospekt importieren");
    expect(records.values.size).toBe(0);
  });

  it("says so when the browser keeps nothing", async () => {
    const read = leaflet("rewe", [offer("rewe", "Senf")]);
    const { panel, choose, root } = setup(() => Promise.resolve(read), null);
    panel.show("rewe");
    await choose();
    expect(root.textContent).toContain("Dein Browser speichert den Prospekt nicht");
  });

  it("lists further offers on request", async () => {
    const many = Array.from({ length: 35 }, (_, i) => offer("rewe", `Artikel ${String(i + 1)}`));
    const { panel, choose, root } = setup(() => Promise.resolve(leaflet("rewe", many)));
    panel.show("rewe");
    await choose();
    expect(root.textContent).not.toContain("Artikel 35");
    const more = [...root.querySelectorAll("button")].find((b) =>
      b.textContent.includes("Weitere 5 Angebote"),
    );
    more?.click();
    expect(root.textContent).toContain("Artikel 35");
  });
});

describe("pageList", () => {
  it("joins runs of pages", () => {
    expect(pageList([47, 46, 66, 67, 68, 69, 70])).toBe("S.\u00a046, 47, 66–70");
    expect(pageList([9])).toBe("S.\u00a09");
  });
});

describe("euro", () => {
  it("writes a price the German way", () => {
    expect(euro("1299.00")).toBe("1299,00\u00a0€");
  });
});
