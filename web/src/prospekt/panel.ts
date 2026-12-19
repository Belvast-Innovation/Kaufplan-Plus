/**
 * The import of a retailer's leaflet in the "Einkaufszettel" tab: choose the PDF, watch it
 * being read, see what was found and what was not.
 */

import type { IsoDate } from "../data";
import { formatDate, formatRange } from "../dates";
import { h, replaceChildren } from "../dom";
import { icon } from "../icons";
import type { ImportFailure, ImportFile } from "./import";
import {
  doubtful,
  loadLeaflets,
  removeLeaflet,
  RETAILER_NAMES,
  saveLeaflet,
  type ImportedLeaflet,
  type Records,
} from "./leaflet";
import type { LeafletOffer, Retailer } from "./parse";

export interface PanelOptions {
  /** Where leaflets are kept; null where the browser offers no storage. */
  records: Records | null;
  today(): IsoDate;
  /** Loads the importer (and pdf.js with it) when the first file is chosen. */
  importer(): Promise<ImportFile>;
  /** A leaflet of another retailer than the one shown was imported: show that one. */
  onRetailer(retailer: Retailer): void;
  /** The leaflets kept changed: loaded, imported or removed. */
  onChange(leaflets: ReadonlyMap<Retailer, ImportedLeaflet>): void;
}

export interface LeafletPanel {
  /** Show the panel of this retailer. */
  show(retailer: Retailer): void;
  /** Read the stored leaflets, if that has not been done: the list needs them too. */
  load(): void;
}

const SITES: Record<Retailer, string> = {
  rewe: "rewe.de",
  netto: "netto-online.de",
  edeka: "edeka.de",
};
const STORES: Record<Retailer, string> = {
  rewe: "deines Marktes",
  netto: "deiner Filiale",
  edeka: "deines Marktes",
};

/** Chains of the retailer's group whose leaflet is found elsewhere. */
const ELSEWHERE: Partial<Record<Retailer, string>> = {
  edeka: "Scheck-in Center und CAP-Märkte bieten ihren Prospekt auf der eigenen Seite an.",
};

const FAILURES: Record<ImportFailure, string> = {
  "too-large": "Die Datei ist zu groß für einen Prospekt.",
  "not-a-pdf": "Die Datei ist kein PDF oder ist beschädigt.",
  protected: "Das PDF ist mit einem Passwort geschützt.",
  "too-long": "Das PDF hat zu viele Seiten für einen Wochenprospekt.",
  cancelled: "Der Import wurde abgebrochen.",
  "unknown-leaflet": "Die Datei wurde nicht als Prospekt von REWE, Netto oder EDEKA erkannt.",
  "no-offers": "In diesem Prospekt wurden keine Angebote gefunden.",
  expired: "Dieser Prospekt ist nicht mehr gültig.",
};

/** "1,29 €" */
export function euro(price: string): string {
  return `${price.replace(".", ",")}\u00a0€`;
}

/** "S. 46, 47, 66–70" */
export function pageList(pages: readonly number[]): string {
  const runs: string[] = [];
  const sorted = [...pages].sort((a, b) => a - b);
  for (let i = 0; i < sorted.length; i++) {
    const first = sorted[i] ?? 0;
    let last = first;
    while (sorted[i + 1] === last + 1) last = sorted[++i] ?? last;
    runs.push(
      last === first
        ? String(first)
        : last === first + 1
          ? `${String(first)}, ${String(last)}`
          : `${String(first)}–${String(last)}`,
    );
  }
  return `S.\u00a0${runs.join(", ")}`;
}

const count = (n: number, one: string, many: string): string =>
  `${String(n)} ${n === 1 ? one : many}`;

function offerRow(offer: LeafletOffer): HTMLLIElement {
  return h(
    "li",
    { class: "zimport__offer" },
    h("span", { class: "zimport__page" }, `S.\u00a0${String(offer.page)}`),
    h(
      "span",
      { class: "zimport__name" },
      offer.name,
      offer.unit && h("span", { class: "zimport__unit" }, ` · ${offer.unit}`),
    ),
    h("span", { class: "zimport__price" }, euro(offer.price)),
  );
}

type Reading = { page: number; pages: number; pictures: boolean; abort: AbortController } | null;

export function mountLeafletPanel(root: HTMLElement, options: PanelOptions): LeafletPanel {
  let retailer: Retailer = "rewe";
  let leaflets = new Map<Retailer, ImportedLeaflet>();
  let loaded = false;
  let reading: Reading = null;
  let failure = "";
  let kept = true;

  const fileInput = h("input", {
    type: "file",
    accept: "application/pdf,.pdf",
    class: "visually-hidden",
    tabindex: "-1",
    "aria-hidden": "true",
  });
  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (file) void run(file);
  });
  const status = h("p", { class: "zimport__status", role: "status", "aria-live": "polite" });
  const body = h("div", { class: "zimport__body" });
  const card = h(
    "section",
    { class: "card search-card zimport", "aria-label": "Prospekt importieren" },
    fileInput,
    body,
    status,
  );
  // A file dropped anywhere on the card is taken.
  card.addEventListener("dragover", (event) => {
    if (reading) return;
    event.preventDefault();
    card.classList.add("zimport--over");
  });
  card.addEventListener("dragleave", () => {
    card.classList.remove("zimport--over");
  });
  card.addEventListener("drop", (event) => {
    event.preventDefault();
    card.classList.remove("zimport--over");
    const file = event.dataTransfer?.files[0];
    if (file && !reading) void run(file);
  });
  replaceChildren(root, card);

  const chooseButton = (label: string, style: string): HTMLButtonElement =>
    h(
      "button",
      {
        type: "button",
        class: `btn ${style}`,
        "data-action": "choose",
        on: {
          click: () => {
            fileInput.click();
          },
        },
      },
      icon("download"),
      label,
    );

  async function run(file: File): Promise<void> {
    const abort = new AbortController();
    reading = { page: 0, pages: 0, pictures: false, abort };
    failure = "";
    render();
    try {
      const importFile = await options.importer();
      const leaflet = await importFile(file, options.today(), {
        signal: abort.signal,
        onProgress: (page, pages) => {
          if (!reading) return;
          reading.page = page;
          reading.pages = pages;
          renderProgress();
        },
        onPictures: (page, pages) => {
          if (!reading) return;
          reading.page = page;
          reading.pages = pages;
          reading.pictures = true;
          renderProgress();
        },
      });
      leaflets.set(leaflet.retailer, leaflet);
      options.onChange(leaflets);
      kept = false;
      if (options.records) {
        try {
          await saveLeaflet(options.records, leaflet);
          kept = true;
        } catch (error) {
          console.error(error);
        }
      }
      reading = null;
      if (leaflet.retailer !== retailer) {
        retailer = leaflet.retailer;
        options.onRetailer(retailer);
      }
    } catch (error) {
      reading = null;
      const reason = (error as { reason?: unknown } | null)?.reason;
      const validTo = (error as { validTo?: unknown } | null)?.validTo;
      if (typeof reason === "string" && reason in FAILURES) {
        failure = FAILURES[reason as ImportFailure];
        if (reason === "expired" && typeof validTo === "string") {
          failure = `Dieser Prospekt war bis ${formatDate(validTo)} gültig.`;
        }
      } else {
        console.error(error);
        failure = "Der Prospekt konnte nicht gelesen werden.";
      }
    }
    render();
  }

  /** Shown as removed only once it is: closing the page meanwhile must not bring it back. */
  async function remove(): Promise<void> {
    const gone = retailer;
    if (options.records) {
      try {
        await removeLeaflet(options.records, gone);
      } catch (error) {
        console.error(error);
      }
    }
    leaflets.delete(gone);
    options.onChange(leaflets);
    render();
  }

  const progress = h("progress", { class: "zimport__progress", max: "1" });
  const progressText = h("p", { class: "supporting-text" });
  function renderProgress(): void {
    if (!reading) return;
    if (reading.pages) {
      progress.max = reading.pages;
      progress.value = reading.page;
      progressText.textContent = reading.pictures
        ? `Bilder werden übernommen, Seite ${String(reading.page)} von ${String(reading.pages)} …`
        : `Seite ${String(reading.page)} von ${String(reading.pages)} wird gelesen …`;
    } else {
      progress.removeAttribute("value");
      progressText.textContent = "Die Datei wird geöffnet …";
    }
  }

  function renderReading(current: NonNullable<Reading>): void {
    renderProgress();
    replaceChildren(
      body,
      h("h3", { class: "zimport__title" }, "Prospekt wird gelesen"),
      progress,
      progressText,
      h(
        "div",
        { class: "zimport__actions" },
        h(
          "button",
          {
            type: "button",
            class: "btn btn--text",
            on: {
              click: () => {
                current.abort.abort();
              },
            },
          },
          icon("close"),
          "Abbrechen",
        ),
      ),
    );
  }

  function renderEmpty(): void {
    const name = RETAILER_NAMES[retailer];
    replaceChildren(
      body,
      h("h3", { class: "zimport__title" }, `${name}-Prospekt importieren`),
      h(
        "ol",
        { class: "zimport__steps" },
        h(
          "li",
          null,
          [
            `Lade auf ${SITES[retailer]} den aktuellen Prospekt ${STORES[retailer]} als PDF herunter.`,
            ELSEWHERE[retailer],
          ]
            .filter((text) => text !== undefined)
            .join(" "),
        ),
        h(
          "li",
          null,
          "Wähle die Datei hier aus oder ziehe sie auf dieses Feld. Sie wird nur auf deinem Gerät gelesen und nirgendwohin übertragen.",
        ),
      ),
      h("div", { class: "zimport__actions" }, chooseButton("PDF auswählen", "btn--filled")),
    );
  }

  function renderLeaflet(leaflet: ImportedLeaflet): void {
    const name = RETAILER_NAMES[leaflet.retailer];
    const facts = [
      count(leaflet.offers.length, "Angebot", "Angebote"),
      leaflet.validFrom && leaflet.validTo
        ? `gültig ${formatRange(leaflet.validFrom, leaflet.validTo)}`
        : null,
      leaflet.chain ?? null,
      leaflet.market ? `Markt ${leaflet.market}` : null,
      `importiert am ${formatDate(leaflet.importedOn)}`,
    ].filter((fact) => fact !== null);
    const notes: HTMLElement[] = [];
    if (leaflet.skippedPages.length) {
      notes.push(
        h(
          "li",
          null,
          `${count(leaflet.skippedPages.length, "Seite", "Seiten")} mit Angeboten des Online-Shops oder Reisen ${leaflet.skippedPages.length === 1 ? "wurde" : "wurden"} ausgelassen (${pageList(leaflet.skippedPages)}).`,
        ),
      );
    }
    if (leaflet.regularPages.length) {
      notes.push(
        h(
          "li",
          null,
          `${count(leaflet.regularPages.length, "Seite", "Seiten")} ohne Wochenangebote (ständiges Sortiment, Kassenbereich) ${leaflet.regularPages.length === 1 ? "wurde" : "wurden"} ausgelassen (${pageList(leaflet.regularPages)}).`,
        ),
      );
    }
    if (leaflet.onlineOnly) {
      notes.push(
        h(
          "li",
          null,
          `${count(leaflet.onlineOnly, "Angebot", "Angebote")} nur online oder als Reise ${leaflet.onlineOnly === 1 ? "wurde" : "wurden"} ausgelassen.`,
        ),
      );
    }
    const check = doubtful(leaflet);
    const sections: HTMLElement[] = [];
    if (check.length) {
      sections.push(
        h(
          "details",
          { class: "zimport__details zimport__details--check" },
          h(
            "summary",
            null,
            icon("warning", "icon zimport__mark"),
            `Bei ${count(check.length, "Angebot passen", "Angeboten passen")} Preis und Grundpreis nicht zusammen. Bitte mit dem Prospekt vergleichen.`,
          ),
          h("ul", { class: "zimport__list" }, ...check.map(offerRow)),
        ),
      );
    }
    if (leaflet.unparsed.length) {
      sections.push(
        h(
          "details",
          { class: "zimport__details" },
          h(
            "summary",
            null,
            icon("info", "icon zimport__mark"),
            `${count(leaflet.unparsed.length, "Stelle konnte", "Stellen konnten")} nicht gelesen werden.`,
          ),
          h(
            "ul",
            { class: "zimport__list" },
            ...leaflet.unparsed.map((entry) =>
              h(
                "li",
                { class: "zimport__offer" },
                h("span", { class: "zimport__page" }, `S.\u00a0${String(entry.page)}`),
                h("span", { class: "zimport__name" }, entry.text),
              ),
            ),
          ),
        ),
      );
    }
    replaceChildren(
      body,
      h("h3", { class: "zimport__title" }, `${name}-Prospekt`),
      h("p", { class: "zimport__facts" }, facts.join(" · ")),
      notes.length > 0 && h("ul", { class: "zimport__notes" }, ...notes),
      ...sections,
      h(
        "p",
        { class: "supporting-text" },
        "Aus dem Prospekt gelesen, ohne Gewähr. Es gilt der Prospekt des Händlers.",
        !kept &&
          " Dein Browser speichert den Prospekt nicht: Er bleibt nur, bis du die Seite schließt.",
      ),
      h(
        "div",
        { class: "zimport__actions" },
        chooseButton("Anderen Prospekt importieren", "btn--sm btn--tonal"),
        h(
          "button",
          {
            type: "button",
            class: "btn btn--sm btn--text",
            "data-action": "remove",
            on: { click: () => void remove() },
          },
          icon("delete"),
          "Entfernen",
        ),
      ),
    );
  }

  function render(): void {
    status.textContent = failure;
    status.hidden = failure === "";
    card.classList.toggle("zimport--busy", reading !== null);
    if (reading) {
      renderReading(reading);
      return;
    }
    const leaflet = leaflets.get(retailer);
    if (leaflet) renderLeaflet(leaflet);
    else renderEmpty();
  }

  async function load(): Promise<void> {
    loaded = true;
    if (!options.records) return;
    try {
      const stored = await loadLeaflets(options.records, options.today());
      // What was imported meanwhile is newer than what was stored.
      leaflets = new Map([...stored, ...leaflets]);
    } catch (error) {
      console.error(error);
    }
    options.onChange(leaflets);
    render();
  }

  return {
    show(next) {
      if (next !== retailer) failure = "";
      retailer = next;
      render();
      if (!loaded) void load();
    },
    load() {
      if (!loaded) void load();
    },
  };
}
