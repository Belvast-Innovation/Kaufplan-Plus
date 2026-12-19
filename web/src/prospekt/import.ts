/**
 * A leaflet file to offers, on the device. Loaded when a file is chosen: this module brings
 * pdf.js with it.
 */

import type { IsoDate } from "../data";
import { isExpired, toLeaflet, type ImportedLeaflet } from "./leaflet";
import { detectRetailer, parseLeaflet } from "./parse";
import { choosePictures, lookalikes } from "./pictures";
import { openLeaflet, ReadError, type ReadOptions } from "./read";

/** Leaflets are 40 to 100 MB at Christmas; more than this is not a leaflet. */
export const MAX_FILE_BYTES = 250 * 1024 * 1024;

export type ImportFailure =
  | "too-large"
  | "not-a-pdf"
  | "protected"
  | "too-long"
  | "cancelled"
  | "unknown-leaflet"
  | "no-offers"
  | "expired";

export class ImportError extends Error {
  constructor(
    readonly reason: ImportFailure,
    /** The last day of an expired leaflet. */
    readonly validTo?: IsoDate,
  ) {
    super(reason);
    this.name = "ImportError";
  }
}

export type ImportFile = (
  file: File,
  today: IsoDate,
  options?: ReadOptions,
) => Promise<ImportedLeaflet>;

export const importLeaflet: ImportFile = async (file, today, options = {}) => {
  if (file.size > MAX_FILE_BYTES) throw new ImportError("too-large");
  let opened;
  try {
    opened = await openLeaflet(await file.arrayBuffer(), options);
  } catch (error) {
    if (error instanceof ReadError) throw new ImportError(error.reason);
    throw error;
  }
  try {
    const retailer = detectRetailer(opened.pages);
    if (!retailer) throw new ImportError("unknown-leaflet");
    const result = parseLeaflet(opened.pages, retailer);
    if (result.offers.length === 0) throw new ImportError("no-offers");
    const leaflet = toLeaflet(result, file.name, today);
    if (isExpired(leaflet, today)) throw new ImportError("expired", leaflet.validTo);
    // The pictures come last: an import that fails before does not wait for them.
    const { onPictures, signal } = options;
    await opened.identify(lookalikes(opened.images), { ...(signal && { signal }) });
    const drawn = await opened.draw(choosePictures(opened.images, leaflet.offers, result.scale), {
      ...(onPictures && { onProgress: onPictures }),
      ...(signal && { signal }),
    });
    for (const [index, picture] of drawn) {
      const offer = leaflet.offers[index];
      if (offer) offer.picture = picture;
    }
    return leaflet;
  } catch (error) {
    if (error instanceof ReadError) throw new ImportError(error.reason);
    throw error;
  } finally {
    await opened.close();
  }
};
