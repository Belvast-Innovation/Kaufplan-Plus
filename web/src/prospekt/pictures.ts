/**
 * Which pictures of a leaflet page show which offer. A leaflet draws a product as one or several
 * image objects near the offer's text; the same page also draws backgrounds, logos, stickers and
 * photographs that show no product. A wrong picture is worse than none: an image is only taken
 * where it clearly belongs to one offer. Pure.
 */

import type { Box, LeafletOffer } from "./parse";

/** An image object as the page places it, in PDF points from the page's bottom left corner. */
export interface PlacedImage {
  /** Its place among the page's images, in drawing order. */
  index: number;
  /** Names the image itself: drawn twice, the same image has the same name. */
  object: string;
  /** The leaflet uses this image on several pages. */
  shared: boolean;
  /** Maps the unit square to the page: [a, b, c, d, e, f]. */
  matrix: readonly [number, number, number, number, number, number];
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Size of the image itself, in pixels. */
  pixelWidth: number;
  pixelHeight: number;
}

export interface PageImages {
  /** 1-based. */
  page: number;
  width: number;
  height: number;
  /** In drawing order. */
  images: PlacedImage[];
}

/** The picture of one offer: its image objects in drawing order and the area they cover. */
export interface Picture {
  /** Index of the offer in the leaflet's offers. */
  offer: number;
  page: number;
  images: PlacedImage[];
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const MIN_SIDE = 25; // smaller images are icons and seals
const MAX_SHARE = 0.35; // an image over more of the page than this is a background
const REPEATS = 3; // an image of the same size in so many places is a logo or a sticker
const REACH = 30; // how far from its offer's text a picture may stand
const CLEAR_MARGIN = 15; // the next offer must be this much further away
const OVERLAP_MARGIN = 5; // … or this much, for an image the offer's text lies on
const BELOW = 3; // a picture below its text is unusual: such a gap counts this much more
const SIDEWAYS = 1.5;
const STEP = 5; // gaps that differ less than this count as the same
const TOUCH = 2; // pieces of one picture lie this close to each other

/** Gap between an image and an offer's text; 0 where they overlap. */
function gap(image: PlacedImage, box: Box): number {
  const dx = Math.max(box.x - image.x1, image.x0 - (box.x + box.width), 0);
  const dy = Math.max(box.y - image.y1, image.y0 - (box.y + box.height), 0);
  return dx * SIDEWAYS + dy * (image.y1 < box.y ? BELOW : 1);
}

const area = (image: PlacedImage): number => (image.x1 - image.x0) * (image.y1 - image.y0);

function touching(a: PlacedImage, b: PlacedImage): boolean {
  return (
    a.x0 <= b.x1 + TOUCH && b.x0 <= a.x1 + TOUCH && a.y0 <= b.y1 + TOUCH && b.y0 <= a.y1 + TOUCH
  );
}

const sizeKey = (image: PlacedImage): string =>
  `${String(image.pixelWidth)}x${String(image.pixelHeight)}`;
const placeKey = (image: PlacedImage): string =>
  [image.x0, image.y0, image.x1, image.y1].map((n) => n.toFixed(1)).join(",");

/** The pictures of the offers that have one. */
export function choosePictures(
  pages: readonly PageImages[],
  offers: readonly LeafletOffer[],
): Picture[] {
  // Where images of each size stand, over the whole leaflet, and which sizes are used again:
  // an image is only known to be shared from the second page that draws it.
  const places = new Map<string, Set<string>>();
  const pagesOf = new Map<string, Set<number>>();
  const sharedSizes = new Set<string>();
  for (const page of pages) {
    for (const image of page.images) {
      const key = sizeKey(image);
      const set = places.get(key) ?? new Set<string>();
      set.add(`${String(page.page)}:${placeKey(image)}`);
      places.set(key, set);
      pagesOf.set(key, (pagesOf.get(key) ?? new Set()).add(page.page));
      if (image.shared) sharedSizes.add(key);
    }
  }
  const pictures: Picture[] = [];
  for (const page of pages) {
    const onPage = offers
      .map((offer, index) => ({ offer, index }))
      .filter(({ offer }) => offer.page === page.page);
    if (onPage.length === 0) continue;
    const pageArea = page.width * page.height;
    // A picture with a soft edge is drawn in layers, in the same place: they stay together.
    const layers = new Map<string, PlacedImage[]>();
    for (const image of page.images) {
      const place = placeKey(image);
      layers.set(place, [...(layers.get(place) ?? []), image]);
    }
    const furniture = (image: PlacedImage): boolean =>
      image.shared ||
      sharedSizes.has(sizeKey(image)) ||
      (pagesOf.get(sizeKey(image))?.size ?? 0) > 1 ||
      (places.get(sizeKey(image))?.size ?? 0) >= REPEATS;
    const seen = new Set<string>();
    const near = new Map<number, { image: PlacedImage; gap: number }[]>();
    // Whose each image is, by the image itself: -1 for nobody's.
    const owners = new Map<string, Set<number>>();
    for (const image of page.images) {
      // A frame used on every page may lie on a picture: the picture still counts.
      if (furniture(image)) continue;
      const place = placeKey(image);
      if (seen.has(place)) continue;
      seen.add(place);
      if (Math.min(image.x1 - image.x0, image.y1 - image.y0) < MIN_SIDE) continue;
      if (area(image) > pageArea * MAX_SHARE) continue;
      const gaps = onPage
        .map(({ offer, index }) => ({ index, gap: gap(image, offer.box) }))
        .sort((a, b) => a.gap - b.gap);
      const [first, second] = gaps;
      // Too far, between two offers, or behind both: nobody's picture.
      const margin = first && first.gap > 0 ? CLEAR_MARGIN : OVERLAP_MARGIN;
      const owner =
        !first || first.gap > REACH || (second && second.gap - first.gap < margin)
          ? undefined
          : first;
      owners.set(image.object, (owners.get(image.object) ?? new Set()).add(owner?.index ?? -1));
      if (owner)
        near.set(owner.index, [...(near.get(owner.index) ?? []), { image, gap: owner.gap }]);
    }
    for (const [offer, all] of near) {
      // Two crates are one offer's picture; the same seal next to two offers is nobody's.
      const candidates = all.filter((c) => owners.get(c.image.object)?.size === 1);
      const rank = (c: { gap: number }): number => Math.round(c.gap / STEP);
      const [best, ...rest] = [...candidates].sort(
        (a, b) => rank(a) - rank(b) || area(b.image) - area(a.image),
      );
      if (!best) continue;
      // A bottle may be drawn in pieces: what touches the nearest image is part of the picture.
      const group = [best];
      for (let grew = true; grew;) {
        grew = false;
        for (const candidate of rest) {
          if (group.includes(candidate)) continue;
          if (group.some((member) => touching(member.image, candidate.image))) {
            group.push(candidate);
            grew = true;
          }
        }
      }
      const images = group
        .flatMap((member) => layers.get(placeKey(member.image)) ?? [member.image])
        .filter((image) => !furniture(image))
        .sort((a, b) => a.index - b.index);
      pictures.push({
        offer,
        page: page.page,
        images,
        x0: Math.max(0, Math.min(...images.map((i) => i.x0))),
        y0: Math.max(0, Math.min(...images.map((i) => i.y0))),
        x1: Math.min(page.width, Math.max(...images.map((i) => i.x1))),
        y1: Math.min(page.height, Math.max(...images.map((i) => i.y1))),
      });
    }
  }
  return pictures;
}

/** Longest side of a stored picture, in pixels: twice what a tile shows. */
export const PICTURE_SIDE = 220;

/** Pixel size of a picture's canvas and the scale from PDF points to its pixels. */
export function pictureSize(picture: Pick<Picture, "x0" | "y0" | "x1" | "y1">): {
  width: number;
  height: number;
  scale: number;
} {
  const w = picture.x1 - picture.x0;
  const h = picture.y1 - picture.y0;
  const scale = PICTURE_SIDE / Math.max(w, h);
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
    scale,
  };
}

/**
 * The canvas transform that draws an image of `pixelWidth` × `pixelHeight` where the page places
 * it, on a canvas that shows the picture's area from its top left corner. PDF's y axis points up,
 * an image's rows run down.
 */
export function canvasTransform(
  image: PlacedImage,
  picture: Pick<Picture, "x0" | "y1">,
  scale: number,
): [number, number, number, number, number, number] {
  const [a, b, c, d, e, f] = image.matrix;
  return [
    (scale * a) / image.pixelWidth,
    (-scale * b) / image.pixelWidth,
    (-scale * c) / image.pixelHeight,
    (scale * d) / image.pixelHeight,
    scale * (c + e - picture.x0),
    scale * (picture.y1 - d - f),
  ];
}

/** A stored picture is rendered into `src`: a JPEG as data, of a size a thumbnail can have. */
export function isPicture(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length < 200_000 &&
    /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(value)
  );
}
