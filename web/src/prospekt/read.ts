/**
 * Reads the text and the pictures of a leaflet PDF with pdf.js. The file is read on the device: nothing of it is
 * sent anywhere. pdf.js is loaded with this module only, when a file is imported.
 */

import {
  getDocument,
  GlobalWorkerOptions,
  InvalidPDFException,
  OPS,
  PasswordException,
  type PDFPageProxy,
} from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { Fragment, LeafletPage } from "./parse";
import {
  canvasTransform,
  isPicture,
  pictureSize,
  type Area,
  type PageImages,
  type Picture,
  type PlacedImage,
} from "./pictures";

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
  /** Called while the pictures are drawn, after the text of all pages has been read. */
  onPictures?: (page: number, pages: number) => void;
  /** Stops the reading after the page in work. */
  signal?: AbortSignal;
}

const round = (value: number): number => Math.round(value * 10) / 10;

/** An opened leaflet file. `close` must be called when done with it. */
export interface OpenLeaflet {
  pages: LeafletPage[];
  /** Where every page draws its images. */
  images: PageImages[];
  /**
   * Looks at the given images and notes on each what it looks like (`print`): two images of one
   * size are the same seal, or two products.
   */
  identify(
    images: readonly { page: number; index: number }[],
    options?: ReadOptions,
  ): Promise<void>;
  /** Small JPEGs of the pictures, as data URLs by the offer's index; what fails is left out. */
  draw(pictures: readonly Picture[], options?: ReadOptions): Promise<Map<number, string>>;
  close(): Promise<void>;
}

type Matrix = [number, number, number, number, number, number];

const product = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

function isMatrix(value: unknown): value is Matrix {
  return (
    (Array.isArray(value) || ArrayBuffer.isView(value)) &&
    (value as ArrayLike<unknown>).length === 6 &&
    Array.from(value as ArrayLike<unknown>).every((n) => typeof n === "number")
  );
}

/** A placed image and pdf.js's name of its object, which is another one at every reading. */
type Named = PlacedImage & { id: string };

/** Follows the page's drawing commands and notes where each image object is drawn. */
function placedImages(fns: ArrayLike<number>, args: ArrayLike<unknown>): Named[] {
  let matrix: Matrix = [1, 0, 0, 1, 0, 0];
  // Shadows and highlights are images too, blended into what lies below: not pictures.
  let blended = false;
  // Inside the group that draws a soft mask, images say where to cut: they show nothing.
  let mask = false;
  // A group multiplied into the page holds a product on white, for its shadow: the product
  // itself is drawn again on top, cut out.
  let multiply = false;
  let multiplied = false;
  interface State {
    matrix: Matrix;
    blended: boolean;
    mask: boolean;
    multiply: boolean;
    multiplied: boolean;
  }
  const stack: State[] = [];
  const keep = (): void => {
    stack.push({ matrix, blended, mask, multiply, multiplied });
  };
  const restore = (): void => {
    const state = stack.pop();
    if (state) ({ matrix, blended, mask, multiply, multiplied } = state);
  };
  const images: Named[] = [];
  for (let i = 0; i < fns.length; i++) {
    const fn = fns[i];
    const arg = (args[i] ?? []) as unknown[];
    if (fn === OPS.save) {
      keep();
    } else if (fn === OPS.beginGroup) {
      keep();
      if (multiply) multiplied = true;
      const group = arg[0];
      if (typeof group === "object" && group !== null && "smask" in group && group.smask) {
        mask = true;
      }
    } else if (fn === OPS.restore || fn === OPS.endGroup || fn === OPS.paintFormXObjectEnd) {
      restore();
    } else if (fn === OPS.setGState) {
      for (const entry of Array.isArray(arg[0]) ? (arg[0] as unknown[]) : []) {
        if (Array.isArray(entry) && entry[0] === "BM") {
          blended = entry[1] !== "source-over" && entry[1] !== "normal";
          multiply = entry[1] === "multiply";
        }
      }
    } else if (fn === OPS.transform) {
      const by = isMatrix(arg) ? arg : isMatrix(arg[0]) ? arg[0] : undefined;
      if (by) matrix = product(matrix, Array.from(by) as Matrix);
    } else if (fn === OPS.paintFormXObjectBegin) {
      keep();
      if (isMatrix(arg[0])) matrix = product(matrix, Array.from(arg[0]) as Matrix);
    } else if (fn === OPS.paintImageXObject && !blended && !mask) {
      const [id, pixelWidth, pixelHeight] = arg;
      if (typeof id !== "string" || typeof pixelWidth !== "number") continue;
      if (typeof pixelHeight !== "number" || pixelWidth < 1 || pixelHeight < 1) continue;
      const [a, b, c, d, e, f] = matrix;
      const xs = [e, a + e, c + e, a + c + e];
      const ys = [f, b + f, d + f, b + d + f];
      images.push({
        id,
        index: images.length,
        object: id,
        // pdf.js keeps an image that several pages draw under a name of the whole file.
        shared: id.startsWith("g_"),
        matrix,
        x0: round(Math.min(...xs)),
        y0: round(Math.min(...ys)),
        x1: round(Math.max(...xs)),
        y1: round(Math.max(...ys)),
        pixelWidth,
        pixelHeight,
        ...(multiplied && { multiplied }),
      });
    }
  }
  return images;
}

const OBJECT_WAIT_MS = 1500;

/** A decoded image of the page; null when pdf.js does not come up with it. */
function imageObject(page: PDFPageProxy, id: string): Promise<unknown> {
  const store = id.startsWith("g_") ? page.commonObjs : page.objs;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve(null);
    }, OBJECT_WAIT_MS);
    try {
      store.get(id, (object: unknown) => {
        clearTimeout(timer);
        resolve(object);
      });
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

interface Drawable {
  source: CanvasImageSource;
  width: number;
  height: number;
}

/** pdf.js hands an image over as a bitmap or video frame, or as its bytes in older browsers. */
function drawable(object: unknown): Drawable | null {
  if (typeof object !== "object" || object === null) return null;
  const { bitmap, data, width, height, kind } = object as Record<string, unknown>;
  if (typeof width !== "number" || typeof height !== "number" || width < 1 || height < 1) {
    return null;
  }
  // A JPEG decoded by the browser comes as a video frame.
  if (
    (typeof ImageBitmap !== "undefined" && bitmap instanceof ImageBitmap) ||
    (typeof VideoFrame !== "undefined" && bitmap instanceof VideoFrame)
  ) {
    return { source: bitmap, width, height };
  }
  if (!(data instanceof Uint8Array || data instanceof Uint8ClampedArray)) return null;
  const pixels = new Uint8ClampedArray(width * height * 4);
  if (kind === 3 && data.length === pixels.length) {
    pixels.set(data); // RGBA
  } else if (kind === 2 && data.length === width * height * 3) {
    for (let from = 0, to = 0; from < data.length; from += 3, to += 4) {
      pixels[to] = data[from] ?? 0;
      pixels[to + 1] = data[from + 1] ?? 0;
      pixels[to + 2] = data[from + 2] ?? 0;
      pixels[to + 3] = 255;
    }
  } else {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")?.putImageData(new ImageData(pixels, width, height), 0, 0);
  return { source: canvas, width, height };
}

const JPEG_QUALITY = 0.8;
const MIN_INK = 0.04; // less of the picture than this is not white: nothing to see
const MAX_BLACK = 0.35; // more of it than this is pure black: a mask, not a photograph
const THIN = 0.18; // less ink than this is a string of lights or a snowflake
const PAPER = 252; // the canvas's own white
const FRAMED = 0.9; // so much of the picture's edge is not white: a photograph, not a cut-out

/**
 * What a drawn picture looks like: a product is cut out, with white around it; a photograph
 * fills its rectangle; a decoration is mostly white. Undefined for a picture that came out
 * empty, or as the black plate of a cut-out.
 */
type Look = "cut-out" | "photograph" | "thin";

function lookOf(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
): Look | undefined {
  context.setTransform(1, 0, 0, 1, 0, 0);
  const { data } = context.getImageData(0, 0, width, height);
  let ink = 0;
  let black = 0;
  let edge = 0;
  let edgeInk = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const [r = 0, g = 0, b = 0] = [data[i], data[i + 1], data[i + 2]];
      const inked = r < 245 || g < 245 || b < 245;
      if (inked) ink++;
      if (r <= 8 && g <= 8 && b <= 8) black++;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        edge++;
        // Around a cut-out the canvas is left as it was; a pale wall in a photograph is not.
        if (r < PAPER || g < PAPER || b < PAPER) edgeInk++;
      }
    }
  }
  const pixels = width * height;
  if (ink < pixels * MIN_INK || black > pixels * MAX_BLACK) return undefined;
  if (edgeInk >= edge * FRAMED) return "photograph";
  return ink < pixels * THIN ? "thin" : "cut-out";
}

const PRINT_SIDE = 8;

/** A few coarse pixels of the image: the same for the same image, whatever its name. */
async function printOf(page: PDFPageProxy, id: string): Promise<string | undefined> {
  const found = drawable(await imageObject(page, id));
  if (!found) return undefined;
  const canvas = document.createElement("canvas");
  canvas.width = PRINT_SIDE;
  canvas.height = PRINT_SIDE;
  const context = canvas.getContext("2d");
  if (!context) return undefined;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, PRINT_SIDE, PRINT_SIDE);
  context.drawImage(found.source, 0, 0, PRINT_SIDE, PRINT_SIDE);
  const { data } = context.getImageData(0, 0, PRINT_SIDE, PRINT_SIDE);
  let print = "";
  for (let i = 0; i < data.length; i += 4) {
    // Sixteen steps a colour: the same file decodes to the same pixels.
    for (const value of [data[i], data[i + 1], data[i + 2]])
      print += ((value ?? 0) >> 4).toString(16);
  }
  return print;
}

const SQUARE_FROM = 0.6; // a photograph at least this wide for its height is cut to a square

/**
 * The middle of a photograph, as a square: a tile is square, and a photograph shown whole has
 * bars of white beside it that a cut-out does not have. Only for a photograph the offer's text
 * is set on: a packet that fills its rectangle is shown whole. A banner is left as it is.
 */
function squared(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const side = Math.min(canvas.width, canvas.height);
  const longer = Math.max(canvas.width, canvas.height);
  if (side === longer || side < longer * SQUARE_FROM) return canvas;
  const square = document.createElement("canvas");
  square.width = side;
  square.height = side;
  const context = square.getContext("2d");
  if (!context) return canvas;
  context.drawImage(
    canvas,
    -Math.round((canvas.width - side) / 2),
    -Math.round((canvas.height - side) / 2),
  );
  return square;
}

/** One picture as a JPEG on white, from the image objects of its page. */
async function drawArea(
  page: PDFPageProxy,
  picture: Area,
  ids: readonly string[],
): Promise<{ url: string; look: Look } | undefined> {
  const { width, height, scale } = pictureSize(picture);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return undefined;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = "high";
  let drawn = 0;
  for (const image of picture.images) {
    const id = ids[image.index];
    const found = id === undefined ? null : drawable(await imageObject(page, id));
    if (!found) continue;
    // pdf.js may have scaled a large image down: its real size counts.
    const placed = { ...image, pixelWidth: found.width, pixelHeight: found.height };
    context.setTransform(...canvasTransform(placed, picture, scale));
    // On white, as on the page: its white leaves what was drawn before as it is.
    context.globalCompositeOperation = image.multiplied ? "multiply" : "source-over";
    context.drawImage(found.source, 0, 0);
    drawn++;
  }
  const look = drawn === 0 ? undefined : lookOf(context, width, height);
  if (!look) return undefined;
  const url = (look === "photograph" && picture.under ? squared(canvas) : canvas).toDataURL(
    "image/jpeg",
    JPEG_QUALITY,
  );
  return isPicture(url) ? { url, look } : undefined;
}

/** The picture of an offer: the first of its choices that shows a product, else the first. */
async function drawPicture(
  page: PDFPageProxy,
  picture: Picture,
  ids: readonly string[],
): Promise<string | undefined> {
  // Without a cut-out, the first: with the photograph it lies on, where that is a choice.
  let fallback: { url: string; images: readonly PlacedImage[] } | undefined;
  for (const area of [picture, ...(picture.others ?? [])]) {
    const drawn = await drawArea(page, area, ids);
    if (drawn?.look === "cut-out") return drawn.url;
    const kept = fallback;
    if (drawn && (!kept || kept.images.every((image) => area.images.includes(image)))) {
      fallback = { url: drawn.url, images: area.images };
    }
  }
  return fallback?.url;
}

/** Opens a leaflet file and reads the text and the image places of every page. */
export async function openLeaflet(
  data: ArrayBuffer,
  { onProgress, signal }: ReadOptions = {},
): Promise<OpenLeaflet> {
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
    const images: PageImages[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      if (signal?.aborted) throw new ReadError("cancelled");
      onProgress?.(n, doc.numPages);
      const page = await doc.getPage(n);
      // The fonts' names are known only once the page's drawing commands have been read.
      const commands = await page.getOperatorList();
      const [left = 0, bottom = 0, right = 0, top = 0] = page.view;
      images.push({
        page: n,
        width: right - left,
        height: top - bottom,
        images: placedImages(commands.fnArray, commands.argsArray),
      });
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
    /** Reads the given pages again, with their images: those were let go with the page. */
    const again = async (
      numbers: readonly number[],
      options: ReadOptions,
      work: (n: number, page: PDFPageProxy, ids: readonly string[]) => Promise<void>,
    ): Promise<void> => {
      const sorted = [...new Set(numbers)].sort((a, b) => a - b);
      for (const [index, n] of sorted.entries()) {
        if (options.signal?.aborted) throw new ReadError("cancelled");
        options.onProgress?.(index + 1, sorted.length);
        try {
          const page = await doc.getPage(n);
          const commands = await page.getOperatorList();
          const ids = placedImages(commands.fnArray, commands.argsArray).map((i) => i.id);
          await work(n, page, ids);
          page.cleanup();
        } catch {
          // A page that cannot be drawn costs its pictures, not the import.
        }
      }
    };
    return {
      pages,
      images,
      async identify(doubts, options = {}) {
        await again(
          doubts.map((doubt) => doubt.page),
          options,
          async (n, page, ids) => {
            for (const doubt of doubts) {
              const image = images[n - 1]?.images[doubt.index];
              const id = ids[doubt.index];
              if (doubt.page !== n || !image || id === undefined) continue;
              const print = await printOf(page, id);
              if (print !== undefined) image.print = print;
            }
          },
        );
      },
      async draw(pictures, options = {}) {
        const drawn = new Map<number, string>();
        await again(
          pictures.map((picture) => picture.page),
          options,
          async (n, page, ids) => {
            for (const picture of pictures) {
              if (picture.page !== n) continue;
              const url = await drawPicture(page, picture, ids);
              if (url) drawn.set(picture.offer, url);
            }
          },
        );
        return drawn;
      },
      close: () => task.destroy(),
    };
  } catch (error) {
    await task.destroy();
    throw error;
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
