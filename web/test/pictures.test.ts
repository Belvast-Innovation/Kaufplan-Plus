import { describe, expect, it } from "vitest";
import { toLeaflet, parseStored } from "../src/prospekt/leaflet";
import { leafletOffers } from "../src/prospekt/offers";
import type { LeafletOffer } from "../src/prospekt/parse";
import {
  canvasTransform,
  choosePictures,
  isPicture,
  lookalikes,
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

  it("leaves out what stands beside the text and is not of the product's size", () => {
    const offers = [offer("Quux Trauben", 200, 100), offer("Xyzzy Saft", 450, 600)];
    const grapes = image(190, 145, 330, 260);
    const [seal] = choosePictures([page([grapes, image(130, 120, 189, 250)])], offers);
    expect(seal).toMatchObject({ offer: 0, x0: 190, x1: 330 });
    expect(seal?.images).toHaveLength(1);
    // The second of two packets is of the first one's size: both are the picture.
    const [twins] = choosePictures(
      [page([image(190, 145, 260, 260), image(119, 100, 189, 215)])],
      offers,
    );
    expect(twins).toMatchObject({ offer: 0, x0: 119, x1: 260 });
    // A piece of the product that is only reached by way of what stands beside the text.
    const [bridged] = choosePictures(
      [page([image(200, 139, 320, 260), image(172, 120, 199, 250), image(90, 139, 171, 260)])],
      offers,
    );
    expect(bridged?.images).toHaveLength(3);
  });

  it("gives an offer without a picture the large photograph its text is set on", () => {
    const offers = [offer("Quux Himbeeren", 50, 300), offer("Xyzzy Saft", 460, 100)];
    const photograph = image(0, 280, 450, 700); // 39 % of the page
    const juice = image(460, 145, 560, 260);
    const pictures = choosePictures([page([photograph, juice])], offers);
    expect(pictures).toHaveLength(2);
    expect(pictures.find((p) => p.offer === 0)).toMatchObject({ x0: 0, x1: 450, under: true });
    expect(pictures.find((p) => p.offer === 1)?.under).toBeUndefined();
    // Not when the offer has a packet of its own, nor when two texts are set on it.
    const packet = image(60, 345, 140, 440);
    const own = choosePictures([page([photograph, juice, packet])], offers);
    expect(own.find((p) => p.offer === 0)).toMatchObject({ x0: 60, x1: 140 });
    const both = [...offers, offer("Plugh Kiwi", 250, 300)];
    expect(choosePictures([page([photograph, juice])], both).map((p) => p.offer)).toEqual([1]);
  });

  it("leaves out icons, backgrounds and what stands far from any text", () => {
    const offers = [offer("Quux Kekse", 50, 100), offer("Xyzzy Saft", 450, 700)];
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

  it("takes the photograph of a page with one offer, however large", () => {
    const [picture] = choosePictures(
      [page([image(0, 0, 600, 500)])],
      [offer("Quux Kiwi", 50, 100)],
    );
    expect(picture).toMatchObject({ offer: 0, x1: 600, y1: 500 });
  });

  it("takes no small image from far: a logo, not a product", () => {
    const offers = [offer("Quux Kekse", 50, 100)];
    const logo = choosePictures([page([image(50, 190, 90, 230)])], offers);
    const packet = choosePictures([page([image(50, 190, 150, 300)])], offers);
    expect(logo).toEqual([]);
    expect(packet).toHaveLength(1);
  });

  it("takes no image that stands between two offers or behind both", () => {
    const offers = [offer("Quux Kekse", 50, 100), offer("Xyzzy Saft", 160, 100)];
    const between = choosePictures([page([image(120, 150, 200, 240)])], offers);
    const behind = choosePictures([page([image(40, 90, 270, 150)])], offers);
    expect(between).toEqual([]);
    expect(behind).toEqual([]);
  });

  it("gives a photograph to the text at its foot, not to the one above it reaches under", () => {
    // The photograph of the lower offer reaches up behind most of the upper offer's text.
    const offers = [
      offer("Quux Birnen", 50, 100, 250, 40),
      offer("Xyzzy Pomelo", 50, 300, 250, 40),
    ];
    const pictures = choosePictures([page([image(40, 90, 310, 335)])], offers);
    expect(pictures.map((p) => p.offer)).toEqual([0]);
  });

  it("gives what stands between two offers to the one that has no picture yet", () => {
    const offers = [offer("Quux Kekse", 50, 100), offer("Xyzzy Saft", 160, 100)];
    const pictures = choosePictures(
      [page([image(50, 150, 110, 240), image(120, 150, 200, 240)])],
      offers,
    );
    expect(pictures.map((p) => [p.offer, p.x0])).toEqual([
      [0, 50],
      [1, 120],
    ]);
  });

  it("gives the sizes of an offer its picture, but not two offers of one name", () => {
    const sized = [
      offer("Quux Topf", 50, 100),
      offer("Quux Topf: 16 cm", 50, 80, 60, 6),
      offer("Quux Topf: 20 cm", 50, 70, 60, 6),
    ];
    expect(choosePictures([page([image(50, 145, 150, 260)])], sized).map((p) => p.offer)).toEqual([
      0, 1, 2,
    ]);
    const twins = [offer("Quux Sekt", 50, 100), offer("Quux Sekt", 350, 100)];
    const pictures = choosePictures(
      [page([image(50, 145, 150, 260), image(350, 145, 450, 260)])],
      twins,
    );
    expect(pictures.map((p) => [p.offer, p.x0])).toEqual([
      [0, 50],
      [1, 350],
    ]);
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

  it("takes the bottles of a crate, drawn from one image, as one picture", () => {
    const offers = [offer("Quux Wasser", 200, 100, 60, 130), offer("Xyzzy Saft", 450, 600)];
    const bottle = image(20, 100, 70, 250, { object: "img_bottle" });
    const at = (x: number): PlacedImage => ({
      ...bottle,
      x0: x,
      x1: x + 50,
      matrix: [50, 0, 0, 150, x, 100],
    });
    const [picture] = choosePictures([page([at(20), at(65), at(110)])], offers);
    expect(picture).toMatchObject({ offer: 0, x0: 20, x1: 160 });
    expect(picture?.images).toHaveLength(3);
  });

  it("drops a seal the leaflet shows at several offers, keeps a product shown on two pages", () => {
    const offers = [offer("Quux Kekse", 50, 100), { ...offer("Xyzzy Saft", 50, 100), page: 2 }];
    const drawn = { ...image(50, 145, 150, 260), shared: true };
    const mascot = (): PlacedImage => ({ ...drawn });
    expect(choosePictures([page([mascot()], 1), page([mascot()], 2)], offers)).toEqual([]);
    const again = [offer("Quux Kekse", 50, 100), { ...offer("Quux Kekse", 50, 100), page: 2 }];
    expect(choosePictures([page([mascot()], 1), page([mascot()], 2)], again)).toHaveLength(2);
  });

  it("tells a seal from two products of one size by their looks", () => {
    const offers = [offer("Quux Kekse", 50, 100), { ...offer("Xyzzy Saft", 50, 100), page: 2 }];
    const size = { pixelWidth: 200, pixelHeight: 230 };
    const pages = (first: string, second: string): PageImages[] => [
      page([image(50, 145, 150, 260, { ...size, print: first })], 1),
      page([image(50, 145, 150, 260, { ...size, print: second })], 2),
    ];
    expect(lookalikes(pages("", ""))).toEqual([
      { page: 1, index: 0 },
      { page: 2, index: 0 },
    ]);
    expect(choosePictures(pages("aa", "aa"), offers)).toEqual([]);
    expect(choosePictures(pages("aa", "bb"), offers)).toHaveLength(2);
    // Not looked at, they count as two images.
    expect(lookalikes([page([image(50, 145, 150, 260)])])).toEqual([]);
  });

  it("draws no frame of the leaflet that lies on a picture", () => {
    const product = image(50, 145, 150, 260);
    const frame = { ...product, object: "g_frame", shared: true, pixelWidth: 999 };
    const offers = [1, 2, 3].map((n) => ({ ...offer("Quux Kekse", 50, 100), page: n }));
    const pictures = choosePictures(
      [1, 2, 3].map((n) => page([frame, { ...product }], n)),
      offers,
    );
    expect(pictures).toHaveLength(3);
    expect(pictures[0]?.images.map((i) => i.object)).toEqual([product.object]);
  });

  it("offers the product without the photograph behind it, and what else is near", () => {
    const offers = [offer("Quux Reiniger", 50, 100), offer("Xyzzy Saft", 450, 600)];
    const scene = image(40, 140, 150, 300);
    const product = image(60, 150, 140, 250);
    const aside = image(160, 100, 215, 160);
    const [picture] = choosePictures([page([scene, product, aside])], offers);
    expect(picture?.images.map((i) => i.index)).toEqual([1]);
    expect(picture?.others?.map((other) => other.images.map((i) => i.index))).toEqual([
      [0, 1],
      [2],
    ]);
    // Paper under a roast is drawn first and lies in it: no product on a backdrop.
    const [roast] = choosePictures([page([product, scene])], offers);
    expect(roast?.images.map((i) => i.index)).toEqual([0, 1]);
    expect(roast?.others).toBeUndefined();
  });

  it("prefers an upright image to one strewn at an angle, and takes that one not along", () => {
    const offers = [offer("Quux Wein", 50, 100), offer("Xyzzy Saft", 450, 600)];
    // The ornament overlaps the text; the bottle stands above it and touches the ornament.
    const ornament = image(100, 120, 170, 190, { matrix: [50, -50, 50, 50, 100, 155] });
    const bottle = image(60, 150, 100, 280);
    const [picture] = choosePictures([page([ornament, bottle])], offers);
    expect(picture?.images.map((i) => i.index)).toEqual([1]);
    // A sausage at an angle lies on its paper: both are the picture.
    const paper = image(50, 145, 170, 260);
    const sausage = image(70, 160, 190, 240, { matrix: [60, -50, 50, 60, 70, 200] });
    const [wrapped] = choosePictures([page([paper, sausage])], offers);
    expect(wrapped?.images.map((i) => i.index)).toEqual([0, 1]);
    // Alone, what is drawn at an angle is the picture: fruit is laid out like that.
    expect(choosePictures([page([ornament])], offers)).toHaveLength(1);
  });

  it("takes the packet before the photograph of a page with one offer", () => {
    const packet = image(50, 150, 140, 300);
    // The photograph beside it reaches under the text.
    const room = image(145, 0, 600, 400);
    const [picture] = choosePictures([page([room, packet])], [offer("Quux Kaffee", 50, 100)]);
    expect(picture?.images.map((i) => i.index)).toEqual([1]);
    expect(picture?.others?.map((other) => other.images.map((i) => i.index))).toEqual([[0]]);
  });

  it("clips a picture to the page", () => {
    const [picture] = choosePictures(
      [page([image(-20, 145, 150, 260)])],
      [offer("Quux Kekse", 0, 100)],
    );
    expect(picture?.x0).toBe(0);
  });
});

describe("pictures off the usual place", () => {
  it("takes a slim product standing upright, but no slim seal", () => {
    const offers = [offer("Quux Stehleuchte", 170, 50, 140, 45), offer("Xyzzy Saft", 450, 600)];
    const [lamp, ...rest] = choosePictures([page([image(229, 57, 253, 229)])], offers);
    expect(lamp).toMatchObject({ offer: 0, x0: 229, x1: 253 });
    expect(rest).toEqual([]);
    expect(choosePictures([page([image(229, 57, 253, 110)])], offers)).toEqual([]);
  });

  describe("under the text", () => {
    // Text and price at the top of the tile, the packets below them.
    const chips = offer("Quux Chips", 330, 846, 245, 80);
    const packets = [image(334, 610, 484, 809), image(440, 600, 590, 822)];

    it("gives an offer that has no other picture the images under its text", () => {
      const [picture, ...rest] = choosePictures(
        [page(packets)],
        [chips, offer("Xyzzy Saft", 30, 100)],
      );
      expect(picture).toMatchObject({ offer: 0, x0: 334, x1: 590 });
      expect(picture?.images).toHaveLength(2);
      expect(rest).toEqual([]);
    });

    it("then settles whose the image between that offer and its neighbour is", () => {
      // The flat packet stands over the neighbour's text and beside the chips' text.
      const crispbread = offer("Xyzzy Knäckebrot", 172, 779, 120, 44);
      const flat = image(168, 871, 307, 912);
      const pictures = choosePictures([page([flat, ...packets])], [chips, crispbread]);
      expect(pictures.map((p) => [p.offer, p.x0]).sort()).toEqual([
        [0, 334],
        [1, 168],
      ]);
    });

    it("leaves the image under the text of an offer that has its picture alone", () => {
      const cake = offer("Quux Stollen", 330, 846, 245, 80);
      const own = image(340, 930, 560, 1010);
      const decoration = image(334, 610, 484, 809);
      const pictures = choosePictures(
        [{ ...page([own, decoration]), height: 1100 }],
        [cake, offer("Xyzzy Saft", 30, 100)],
      );
      expect(pictures.map((p) => [p.offer, p.y0])).toEqual([[0, 930]]);
    });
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
        regularPages: [],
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
