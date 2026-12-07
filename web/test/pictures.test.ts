import { describe, expect, it } from "vitest";
import { toLeaflet, parseStored } from "../src/prospekt/leaflet";
import { leafletOffers } from "../src/prospekt/offers";
import type { LeafletOffer } from "../src/prospekt/parse";
import {
  canvasTransform,
  choosePictures,
  isPicture,
  pictureSize,
  PICTURE_SIDE,
  type PageImages,
  type PlacedImage,
} from "../src/prospekt/pictures";
import { addOffer, emptyList, saveList } from "../src/shopping";

const JPEG = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";

/** An offer whose text stands in the given box of page 1. */
const offer = (name: string, x: number, y: number, width = 100, height = 40): LeafletOffer => ({
  retailer: "netto",
  page: 1,
  name,
  price: "1.00",
  box: { x, y, width, height },
});

let counter = 0;
/** An upright image over the given area; every one is another image unless `object` says so. */
const image = (
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  extra: Partial<PlacedImage> = {},
): PlacedImage => ({
  index: 0,
  object: `img_${String(++counter)}`,
  shared: false,
  matrix: [x1 - x0, 0, 0, y1 - y0, x0, y0],
  x0,
  y0,
  x1,
  y1,
  pixelWidth: Math.round((x1 - x0) * 2) + counter,
  pixelHeight: Math.round((y1 - y0) * 2),
  ...extra,
});

const page = (images: PlacedImage[], number = 1): PageImages => ({
  page: number,
  width: 600,
  height: 800,
  images: images.map((placed, index) => ({ ...placed, index })),
});

describe("choosePictures", () => {
  it("gives an offer the image above its text", () => {
    const offers = [offer("Quux Kekse", 50, 100), offer("Xyzzy Saft", 350, 100)];
    const [left, right] = choosePictures(
      [page([image(50, 145, 150, 260), image(350, 145, 450, 260)])],
      offers,
    );
    expect(left).toMatchObject({ offer: 0, page: 1, x0: 50, y0: 145, x1: 150, y1: 260 });
    expect(right).toMatchObject({ offer: 1, x0: 350 });
  });

  it("leaves out icons, backgrounds and what stands far from any text", () => {
    const offers = [offer("Quux Kekse", 50, 100)];
    const pictures = choosePictures(
      [
        page([
          image(60, 145, 80, 165), // an icon
          image(0, 0, 600, 500), // the page's background
          image(300, 500, 400, 600), // somewhere else
        ]),
      ],
      offers,
    );
    expect(pictures).toEqual([]);
  });

  it("takes no image that stands between two offers or behind both", () => {
    const offers = [offer("Quux Kekse", 50, 100), offer("Xyzzy Saft", 160, 100)];
    const between = choosePictures([page([image(120, 150, 200, 240)])], offers);
    const behind = choosePictures([page([image(40, 90, 270, 150)])], offers);
    expect(between).toEqual([]);
    expect(behind).toEqual([]);
  });

  it("prefers the image at the text to a larger one beside it", () => {
    const offers = [offer("Quux Braten", 300, 100)];
    const [picture] = choosePictures(
      [page([image(20, 90, 290, 300), image(300, 135, 400, 220)])],
      offers,
    );
    expect(picture).toMatchObject({ x0: 300, y0: 135, x1: 400, y1: 220 });
    expect(picture?.images).toHaveLength(1);
  });

  it("joins the pieces a bottle is drawn in, and the layers of one picture", () => {
    const offers = [offer("Quux Wein", 50, 100)];
    const bottom = image(80, 141, 110, 168);
    const top = image(80, 168, 110, 250);
    const shadow = { ...bottom, object: "img_shadow" };
    const [picture] = choosePictures([page([shadow, bottom, top])], offers);
    expect(picture).toMatchObject({ x0: 80, y0: 141, x1: 110, y1: 250 });
    expect(picture?.images.map((i) => i.index)).toEqual([0, 1, 2]);
  });

  it("keeps a product shown twice, drops a seal shown at two offers", () => {
    const offers = [offer("Quux Bier", 50, 100), offer("Xyzzy Tanne", 350, 100)];
    const crate = image(50, 145, 100, 200, { object: "img_crate" });
    const seal = image(350, 145, 400, 200, { object: "img_seal" });
    const pictures = choosePictures(
      [
        page([
          crate,
          { ...crate, x0: 100, x1: 150, matrix: [50, 0, 0, 55, 100, 145] },
          seal,
          { ...seal, x0: 60, x1: 110, y0: 60, y1: 100, matrix: [50, 0, 0, 40, 60, 60] },
        ]),
      ],
      offers,
    );
    expect(pictures).toHaveLength(1);
    expect(pictures[0]).toMatchObject({ offer: 0, x0: 50, x1: 150 });
  });

  it("drops an image the leaflet uses on several pages", () => {
    const offers = [offer("Quux Kekse", 50, 100), { ...offer("Xyzzy Saft", 50, 100), page: 2 }];
    const mascot = image(50, 145, 150, 260);
    const pictures = choosePictures([page([mascot], 1), page([{ ...mascot }], 2)], offers);
    expect(pictures).toEqual([]);
    const named = choosePictures([page([{ ...image(50, 145, 150, 260), shared: true }])], offers);
    expect(named).toEqual([]);
  });

  it("draws no shared image that lies on a picture", () => {
    const product = image(50, 145, 150, 260);
    const frame = { ...product, object: "g_frame", shared: true, pixelWidth: 999 };
    const [picture] = choosePictures([page([frame, product])], [offer("Quux Kekse", 50, 100)]);
    expect(picture?.images.map((i) => i.object)).toEqual([product.object]);
  });

  it("clips a picture to the page", () => {
    const [picture] = choosePictures(
      [page([image(-20, 145, 150, 260)])],
      [offer("Quux Kekse", 0, 100)],
    );
    expect(picture?.x0).toBe(0);
  });
});

describe("drawing a picture", () => {
  it("scales the longer side to the stored size", () => {
    expect(pictureSize({ x0: 0, y0: 0, x1: 100, y1: 50 })).toEqual({
      width: PICTURE_SIDE,
      height: PICTURE_SIDE / 2,
      scale: PICTURE_SIDE / 100,
    });
  });

  it("puts an image where the page puts it, top row first", () => {
    // 100 x 50 points at (20, 30), from 200 x 100 pixels; the picture is this image alone.
    const placed = image(20, 30, 120, 80, { pixelWidth: 200, pixelHeight: 100 });
    const [a, b, c, d, e, f] = canvasTransform(placed, { x0: 20, y1: 80 }, 2);
    const at = (i: number, j: number) => [a * i + c * j + e, b * i + d * j + f];
    expect(at(0, 0)).toEqual([0, 0]); // the image's top left pixel
    expect(at(200, 100)).toEqual([200, 100]); // its bottom right one
  });

  it("follows a turned image", () => {
    // Turned by 90°: the image's width runs up the page.
    const placed = image(0, 0, 50, 100, {
      matrix: [0, 100, -50, 0, 50, 0],
      pixelWidth: 200,
      pixelHeight: 100,
    });
    const [a, b, c, d, e, f] = canvasTransform(placed, { x0: 0, y1: 100 }, 1);
    const at = (i: number, j: number) => [a * i + c * j + e, b * i + d * j + f];
    // Image point (u, v) = (0, 1) is the page's (0, 0): the canvas's bottom left.
    expect(at(0, 0).map(Math.round)).toEqual([0, 100]);
    expect(at(200, 0).map(Math.round)).toEqual([0, 0]);
  });
});

describe("stored pictures", () => {
  it("are JPEG data of a thumbnail's size, nothing else", () => {
    expect(isPicture(JPEG)).toBe(true);
    expect(isPicture("https://example.org/a.jpg")).toBe(false);
    expect(isPicture("data:image/svg+xml;base64,PHN2Zz4=")).toBe(false);
    expect(isPicture("data:text/html;base64,PHNjcmlwdD4=")).toBe(false);
    expect(isPicture(`data:image/jpeg;base64,${"A".repeat(200_000)}`)).toBe(false);
    expect(isPicture(`${JPEG}" onerror="x`)).toBe(false);
    expect(isPicture(undefined)).toBe(false);
  });

  const leaflet = (picture: string) =>
    toLeaflet(
      {
        retailer: "netto",
        pages: 1,
        offers: [{ ...offer("Quux Kekse", 0, 0), picture }],
        unparsed: [],
        skippedPages: [],
        onlineOnly: 0,
      },
      "a.pdf",
      "2026-12-08",
    );

  it("are read back with the leaflet; a leaflet with anything else is not", () => {
    expect(parseStored(structuredClone(leaflet(JPEG)))?.offers[0]?.picture).toBe(JPEG);
    expect(parseStored(structuredClone(leaflet("javascript:alert(1)")))).toBeUndefined();
  });

  it("show on the offer's tile but are not written into the stored list", () => {
    const [converted] = leafletOffers(leaflet(JPEG));
    expect(converted?.thumbnail).toBe(JPEG);
    if (!converted) return;
    let written = "";
    const stored = saveList(
      { setItem: (_key, value) => void (written = value) },
      addOffer(emptyList(), converted, "a"),
    );
    expect(stored).toBe(true);
    expect(written).toContain("Quux Kekse");
    expect(written).not.toContain("data:image");
  });
});
