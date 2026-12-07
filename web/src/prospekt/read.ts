/**
 * Reads the text of a leaflet PDF with pdf.js. The file is read on the device: nothing of it is
 * sent anywhere. pdf.js is loaded with this module only, when a file is imported.
 */

import {
  getDocument,
  GlobalWorkerOptions,
  InvalidPDFException,
  PasswordException,
} from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { Fragment, LeafletPage } from "./parse";

GlobalWorkerOptions.workerSrc = workerUrl;

/** A weekly leaflet has well under a hundred pages; a catalogue is not what this is for. */
export const MAX_PAGES = 200;

export type ReadFailure = "not-a-pdf" | "protected" | "too-long" | "cancelled";

export class ReadError extends Error {
  constructor(readonly reason: ReadFailure) {
    super(reason);
    this.name = "ReadError";
  }
}

export interface ReadOptions {
  onProgress?: (page: number, pages: number) => void;
  /** Stops the reading after the page in work. */
  signal?: AbortSignal;
}

const round = (value: number): number => Math.round(value * 10) / 10;

/** The text of every page, with place, size and font of each piece. */
export async function readLeaflet(
  data: ArrayBuffer,
  { onProgress, signal }: ReadOptions = {},
): Promise<LeafletPage[]> {
  const task = getDocument({
    data: new Uint8Array(data),
    verbosity: 0,
    // The parser tells prices and names by their font: keep the fonts' names.
    fontExtraProperties: true,
    // Fonts are only looked up by name, never drawn.
    disableFontFace: true,
  });
  try {
    const doc = await task.promise.catch((error: unknown) => {
      if (error instanceof PasswordException) throw new ReadError("protected");
      if (error instanceof InvalidPDFException) throw new ReadError("not-a-pdf");
      throw error;
    });
    if (doc.numPages > MAX_PAGES) throw new ReadError("too-long");
    const pages: LeafletPage[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      if (signal?.aborted) throw new ReadError("cancelled");
      onProgress?.(n, doc.numPages);
      const page = await doc.getPage(n);
      // The fonts' names are known only once the page's drawing commands have been read.
      await page.getOperatorList();
      const content = await page.getTextContent();
      const items: Fragment[] = [];
      for (const item of content.items) {
        if (!("str" in item)) continue;
        const text = item.str.trim();
        if (text === "") continue;
        const [, , c = 0, d = 0, x = 0, y = 0] = item.transform as number[];
        items.push({
          x: round(x),
          y: round(y),
          size: round(Math.hypot(c, d)),
          font: fontName(page.commonObjs, item.fontName),
          text,
          width: round(item.width),
        });
      }
      pages.push({ page: n, items });
      page.cleanup();
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

/** "REWEPreisschrift" for the embedded subset "ABCDEF+REWEPreisschrift". */
function fontName(fonts: { get(id: string): unknown }, id: string): string {
  try {
    const font = fonts.get(id) as { name?: unknown } | null;
    return typeof font?.name === "string" ? font.name.replace(/^[A-Z]{6}\+/, "") : "";
  } catch {
    return ""; // a font pdf.js could not load
  }
}
