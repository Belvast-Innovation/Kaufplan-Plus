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
  /** What the image looks like, where that was looked up: two images alike have the same. */
  print?: string;
  /** Drawn in a group that is multiplied into the page: its white shows what lies below. */
  multiplied?: boolean;
}

export interface PageImages {
  /** 1-based. */
  page: number;
  width: number;
  height: number;
  /** In drawing order. */
  images: PlacedImage[];
}

/** Image objects in drawing order and the area they cover. */
export interface Area {
  images: PlacedImage[];
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** The offer's text is set on it: a photograph like that is a backdrop, not a packet. */
  under?: boolean;
}

/** The picture of one offer. */
export interface Picture extends Area {
  /** Index of the offer in the leaflet's offers. */
  offer: number;
  page: number;
  /**
   * What to take instead where the picture, once drawn, shows no product: only its looks tell
   * a photograph of a scene or a decoration from a product.
   */
  others?: Area[];
}

const MIN_SIDE = 25; // smaller images are icons and seals,
const SLIM_SIDE = 18; // … unless it is this wide at least
const SLIM = 4; // … and so many times as tall as wide: a slim product standing upright
const SAME_SIZE = 1.5; // two products of one offer differ by no more than this in width or height
const LARGE_SHARE = 0.5; // up to this, it may be the photograph of the one offer set on it
const MAX_SHARE = 0.35; // an image over more of the page than this is a background
const REPEATS = 3; // an image drawn in so many places is a logo or a sticker
const REACH = 60; // how far from its offer's text a picture may stand,
const REACH_SHARE = 0.75; // … and not further than this much of its longer side: a logo is small
const CLEAR_MARGIN = 15; // the next offer must be this much further away,
const CLEAR_SHARE = 0.3; // … and this much of the picture's own distance
const OVERLAP_MARGIN = 5; // the margin for an image the offer's text lies on
const UNDER = 0.25; // so much of the text lies on the image: the text is set on it
const COVERED = 0.6; // of two texts on one image, the image belongs to the one it lies behind
const BELOW = 3; // a picture below its text is unusual: such a gap counts this much more,
const BELOW_BASE = 20; // … on top of this
const SIDEWAYS = 1.5;
const DIAGONAL = 15; // a picture stands above its text or beside it, not across the corner
const STEP = 5; // gaps that differ less than this count as the same
const TOUCH = 2; // pieces of one picture lie this close to each other
const INSIDE = 0.9; // so much of a picture lies on the photograph behind it,
const BACKDROP = 0.15; // … of which it is at least this large: smaller, it is a seal on a product
const LYING_ON = 0.5; // so much of one image lies on the other
const TURN = 0.1; // the sine of an angle a layout program does not set by accident
const MAX_OTHERS = 3;
const ORNAMENT = 40; // decorations strewn over the page are smaller than this
const TWIN = 2; // the outer of two of one product stands this much further from the text
const PAIR_REACH = 1.5; // the outer of a pair may stand this much further from its text
const NEXT = 5; // two products of one offer stand this close side by side
const PACK = 10; // … and the bottles of a crate, drawn from one image, this close

/** Gap between an image and an offer's text; 0 where they overlap. */
function gap(image: PlacedImage, box: Box, plain = false): number {
  const dx = Math.max(box.x - image.x1, image.x0 - (box.x + box.width), 0);
  const dy = Math.max(box.y - image.y1, image.y0 - (box.y + box.height), 0);
  // Below its text: the image's middle lies under the text's lower edge. A photograph belongs
  // to the text at its foot, not to the one above that it reaches under. `plain` leaves that
  // out: the distance as it is.
  const below = !plain && dx === 0 && (image.y0 + image.y1) / 2 < box.y;
  return (
    dx * SIDEWAYS +
    (below ? BELOW_BASE + Math.max(0, box.y - image.y1) * BELOW : dy) +
    (dx > 0 && dy > 0 && !below ? DIAGONAL : 0)
  );
}

/** How much of an offer's text lies on the image, 0 to 1. */
function cover(image: PlacedImage, box: Box): number {
  const w = Math.min(image.x1, box.x + box.width) - Math.max(image.x0, box.x);
  const h = Math.min(image.y1, box.y + box.height) - Math.max(image.y0, box.y);
  const whole = box.width * box.height;
  return w > 0 && h > 0 && whole > 0 ? (w * h) / whole : 0;
}

const area = (image: PlacedImage): number => (image.x1 - image.x0) * (image.y1 - image.y0);

function touching(a: PlacedImage, b: PlacedImage, by = TOUCH): boolean {
  return a.x0 <= b.x1 + by && b.x0 <= a.x1 + by && a.y0 <= b.y1 + by && b.y0 <= a.y1 + by;
}

/** Standing at one height. */
function level(a: PlacedImage, b: PlacedImage): boolean {
  return Math.abs(a.y0 - b.y0) <= NEXT && Math.abs(a.y1 - b.y1) <= NEXT;
}

/** Side by side at one height, with less than two thirds of their width between them. */
function paired(a: PlacedImage, b: PlacedImage): boolean {
  const width = Math.min(a.x1 - a.x0, b.x1 - b.x0);
  const between = Math.max(a.x0 - b.x1, b.x0 - a.x1);
  return level(a, b) && between <= (width * 2) / 3;
}

const sizeKey = (image: PlacedImage): string =>
  `${String(image.pixelWidth)}x${String(image.pixelHeight)}`;
const placeKey = (image: PlacedImage): string =>
  [image.x0, image.y0, image.x1, image.y1].map((n) => n.toFixed(1)).join(",");

/** The sizes of an offer are listed as offers of their own, under its name: one picture for all. */
const familyName = (offer: LeafletOffer, index: number, names: ReadonlySet<string>): string => {
  const [parent, size] = offer.name.split(": ");
  if (size !== undefined && parent !== undefined) return parent;
  // Two offers of one name are two offers; the one its sizes are listed under is their family.
  return names.has(offer.name) ? offer.name : `${offer.name} #${String(index)}`;
};

/** How much of `inner` lies in `outer`, 0 to 1. */
function within(inner: PlacedImage, outer: PlacedImage): number {
  const w = Math.min(inner.x1, outer.x1) - Math.max(inner.x0, outer.x0);
  const h = Math.min(inner.y1, outer.y1) - Math.max(inner.y0, outer.y0);
  return w > 0 && h > 0 ? (w * h) / area(inner) : 0;
}

/** The offers of a page that share a picture. */
interface Family {
  name: string;
  offers: number[];
  boxes: Box[];
}

/** How an image lies to the texts of a family. */
interface Fit {
  family: Family;
  gap: number;
  cover: number;
}

/** Two images of about the same width and height. */
function sized(a: PlacedImage, b: PlacedImage): boolean {
  const alike = (m: number, n: number): boolean => Math.max(m, n) <= Math.min(m, n) * SAME_SIZE;
  return alike(a.x1 - a.x0, b.x1 - b.x0) && alike(a.y1 - a.y0, b.y1 - b.y0);
}

/** An image an offer may show. */
interface Near {
  image: PlacedImage;
  gap: number;
  /** Wholly to the left or right of the offer's text. */
  beside: boolean;
  /** Lies within the offer's text and price: a seal or a logo set beside the words. */
  sealed: boolean;
}

interface Candidate {
  page: PageImages;
  image: PlacedImage;
  /** Names the image over the whole leaflet. */
  key: string;
  /** How the image lies to the families of its page. */
  fits: Fit[];
  /** The families the image may belong to, nearest first; one where that is clear. */
  claims: Fit[];
  /** Too far from every text. */
  far: boolean;
}

const candidateSize = (image: PlacedImage): boolean => {
  const width = image.x1 - image.x0;
  const height = image.y1 - image.y0;
  // A floor lamp or an umbrella is slim; a seal that narrow is not that tall.
  return Math.min(width, height) >= MIN_SIDE || (width >= SLIM_SIDE && height >= width * SLIM);
};

/**
 * Drawn at an angle. Most products stand upright; what is strewn over the page at an angle is
 * mostly decoration: upright images come first, and take no turned ones along.
 */
function turned(image: PlacedImage): boolean {
  const [a, b, c, d] = image.matrix;
  const straight = Math.hypot(a, d);
  const across = Math.hypot(b, c);
  return Math.min(straight, across) > Math.max(straight, across) * TURN;
}

/** Small and at an angle: a star or a snowflake rather than a product. */
function ornament(image: PlacedImage): boolean {
  return turned(image) && Math.max(image.x1 - image.x0, image.y1 - image.y0) < ORNAMENT;
}

/**
 * Images of one size in pixels on several pages: the same image, a seal or a mascot, or two
 * products photographed alike. Only their looks tell, and those the file's reader has to look up.
 */
export function lookalikes(pages: readonly PageImages[]): { page: number; index: number }[] {
  const pagesOf = new Map<string, Set<number>>();
  const shared = new Set<string>();
  for (const page of pages) {
    for (const image of page.images) {
      if (image.shared) shared.add(sizeKey(image));
      if (!candidateSize(image)) continue;
      pagesOf.set(sizeKey(image), (pagesOf.get(sizeKey(image)) ?? new Set()).add(page.page));
    }
  }
  return pages.flatMap((page) =>
    page.images
      .filter(
        (image) =>
          candidateSize(image) &&
          !shared.has(sizeKey(image)) &&
          (pagesOf.get(sizeKey(image))?.size ?? 0) > 1,
      )
      .map((image) => ({ page: page.page, index: image.index })),
  );
}

/** The pictures of the offers that have one. */
export function choosePictures(
  sheets: readonly PageImages[],
  listed: readonly LeafletOffer[],
  /** By how much the pages are larger than printed ones: `LeafletResult.scale`. */
  scale = 1,
): Picture[] {
  // A leaflet made for a screen is measured like a printed one.
  if (scale !== 1) {
    const down = (n: number): number => n / scale;
    const original = new Map<PlacedImage, PlacedImage>();
    const pages = sheets.map((sheet) => ({
      ...sheet,
      width: down(sheet.width),
      height: down(sheet.height),
      images: sheet.images.map((image) => {
        const small = {
          ...image,
          x0: down(image.x0),
          y0: down(image.y0),
          x1: down(image.x1),
          y1: down(image.y1),
        };
        original.set(small, image);
        return small;
      }),
    }));
    const offers = listed.map((offer) => ({
      ...offer,
      box: {
        x: down(offer.box.x),
        y: down(offer.box.y),
        width: down(offer.box.width),
        height: down(offer.box.height),
      },
    }));
    const up = <T extends Area>(area: T): T => ({
      ...area,
      images: area.images.map((image) => original.get(image) ?? image),
      x0: area.x0 * scale,
      y0: area.y0 * scale,
      x1: area.x1 * scale,
      y1: area.y1 * scale,
    });
    return chooseAll(pages, offers).map((picture) => {
      const large = up(picture);
      if (picture.others) large.others = picture.others.map(up);
      return large;
    });
  }
  return chooseAll(sheets, listed);
}

function chooseAll(pages: readonly PageImages[], offers: readonly LeafletOffer[]): Picture[] {
  const first = choose(pages, offers, null);
  // A second look for the offers left without a picture: see `bare` below.
  const pictured = new Set(first.map((picture) => picture.offer));
  const bare = new Set(offers.map((_, index) => index).filter((index) => !pictured.has(index)));
  return bare.size === 0 ? first : choose(pages, offers, bare);
}

/**
 * `bare` names the offers that a first pass left without a picture; only they may then take an
 * image from under their text.
 */
function choose(
  pages: readonly PageImages[],
  offers: readonly LeafletOffer[],
  bare: ReadonlySet<number> | null,
): Picture[] {
  // An image is only known to be shared from the second page that draws it: on the first one
  // it is told by its size.
  const sharedSizes = new Set<string>();
  for (const page of pages) {
    for (const image of page.images) if (image.shared) sharedSizes.add(sizeKey(image));
  }
  const keyOf = (page: PageImages, image: PlacedImage): string =>
    image.shared || sharedSizes.has(sizeKey(image))
      ? `shared:${sizeKey(image)}`
      : image.print === undefined
        ? `${String(page.page)}:${image.object}`
        : `alike:${sizeKey(image)}:${image.print}`;
  const places = new Map<string, Set<string>>();
  for (const page of pages) {
    for (const image of page.images) {
      const key = keyOf(page, image);
      places.set(
        key,
        (places.get(key) ?? new Set()).add(`${String(page.page)}:${placeKey(image)}`),
      );
    }
  }
  // A frame or a seal of the whole leaflet: on several pages, in many places.
  const frame = (key: string): boolean =>
    !/^\d/.test(key) &&
    (places.get(key)?.size ?? 0) >= REPEATS &&
    new Set([...(places.get(key) ?? [])].map((place) => place.split(":")[0])).size > 1;
  // Whose each image is, over the whole leaflet, and in how many spots it is drawn: a product
  // may be shown on two pages, at the same offer; a seal stands at several.
  const owners = new Map<string, Set<string>>();
  const spots = new Map<string, number>();
  const furniture = (key: string): boolean =>
    frame(key) || (spots.get(key) ?? 0) >= REPEATS || (owners.get(key)?.size ?? 0) > 1;

  const candidates: Candidate[] = [];
  const spare: { page: PageImages; image: PlacedImage; family: Family }[] = [];
  for (const page of pages) {
    const families = new Map<string, Family>();
    const parents = new Set(
      offers.flatMap((offer) =>
        offer.page === page.page && offer.name.includes(": ")
          ? [offer.name.split(": ")[0] ?? ""]
          : [],
      ),
    );
    offers.forEach((offer, index) => {
      if (offer.page !== page.page) return;
      const name = familyName(offer, index, parents);
      const family = families.get(name) ?? {
        name: offer.name.split(": ")[0] ?? offer.name,
        offers: [],
        boxes: [],
      };
      family.offers.push(index);
      family.boxes.push(offer.box);
      families.set(name, family);
    });
    if (families.size === 0) continue;
    const pageArea = page.width * page.height;
    const seen = new Set<string>();
    for (const image of page.images) {
      const key = keyOf(page, image);
      // A frame used on every page may lie on a picture: the picture still counts.
      if (frame(key)) continue;
      const place = placeKey(image);
      if (seen.has(place)) continue;
      seen.add(place);
      if (!candidateSize(image)) continue;
      // The photograph of a page with a single offer is that offer's picture.
      const share = area(image) / pageArea;
      if (families.size > 1 && share > MAX_SHARE) {
        // A photograph over a good part of the page may show the one offer whose text is set
        // on it: kept for an offer that has no other picture.
        const on = [...families.values()].filter((family) =>
          family.boxes.some((box) => cover(image, box) >= COVERED),
        );
        const [only] = on;
        if (share <= LARGE_SHARE && on.length === 1 && only) {
          spare.push({ page, image, family: only });
        }
        continue;
      }
      const fits = [...families.values()]
        .map((family) => ({
          family,
          gap: Math.min(...family.boxes.map((box) => gap(image, box))),
          cover: Math.max(...family.boxes.map((box) => cover(image, box))),
        }))
        .sort((a, b) => a.gap - b.gap || b.cover - a.cover);
      const [first] = fits;
      let claims: Candidate["claims"] = [];
      const longer = Math.max(image.x1 - image.x0, image.y1 - image.y0);
      const far = !first || first.gap > Math.min(REACH, longer * REACH_SHARE);
      if (first && !far) {
        const margin =
          first.gap > 0 ? Math.max(CLEAR_MARGIN, first.gap * CLEAR_SHARE) : OVERLAP_MARGIN;
        const close = fits.filter((fit) => fit.gap - first.gap < margin);
        const second = close[1];
        // Behind two texts, the image is the picture of the one it lies behind; behind both it
        // is a background.
        const clear = !second || (first.cover >= COVERED && second.cover <= first.cover / 2);
        const background = fits.filter((fit) => fit.cover >= COVERED).length > 1;
        claims = clear ? [first] : background ? [] : close;
      }
      candidates.push({ page, image, key, fits, claims, far });
    }
  }
  // A tile with its text at the top has its picture under the text, where a picture is
  // unusual: by the rule above such an image is too far from every text. An offer that got no
  // picture otherwise takes it, where its text stands right over the image and is clearly the
  // nearest.
  for (const candidate of bare ? candidates : []) {
    if (!candidate.far) continue;
    const { image } = candidate;
    const [first, second] = candidate.fits
      .map((fit) => ({
        ...fit,
        gap: Math.min(...fit.family.boxes.map((box) => gap(image, box, true))),
        over: fit.family.boxes.some(
          (box) => image.y1 <= box.y && image.x0 < box.x + box.width && image.x1 > box.x,
        ),
      }))
      .sort((a, b) => a.gap - b.gap);
    if (!first?.over || !first.family.offers.every((index) => bare?.has(index))) continue;
    const longer = Math.max(image.x1 - image.x0, image.y1 - image.y0);
    if (first.gap > Math.min(REACH, longer * REACH_SHARE)) continue;
    if (second && second.gap - first.gap < Math.max(CLEAR_MARGIN, first.gap * CLEAR_SHARE)) {
      continue;
    }
    candidate.claims = [{ family: first.family, gap: first.gap, cover: first.cover }];
    candidate.far = false;
  }
  // The bottles of a crate are one image drawn several times, side by side: one spot, and the
  // picture of the offer any of them belongs to.
  const byKey = new Map<string, Candidate[]>();
  for (const candidate of candidates) {
    const group = `${String(candidate.page.page)} ${candidate.key}`;
    byKey.set(group, [...(byKey.get(group) ?? []), candidate]);
  }
  for (const [group, members] of byKey) {
    const left = [...members];
    for (let spot = 0; left.length > 0; spot++) {
      const pack = left.splice(0, 1);
      for (let grew = true; grew;) {
        grew = false;
        for (const other of [...left]) {
          // Two of one product stand a little apart, the outer one too far from the text to
          // be anybody's on its own; two offers side by side may show the same image.
          const reach = (candidate: Candidate): number =>
            candidate.far ? Infinity : (candidate.claims[0]?.gap ?? Infinity);
          const joins = (member: Candidate): boolean => {
            if (touching(member.image, other.image, PACK)) return true;
            const [nearer, further] = [reach(member), reach(other)].sort((a, b) => a - b);
            return (
              paired(member.image, other.image) &&
              nearer !== undefined &&
              further !== undefined &&
              further >= nearer * TWIN
            );
          };
          if (!pack.some(joins)) continue;
          pack.push(...left.splice(left.indexOf(other), 1));
          grew = true;
        }
      }
      const [first] = pack;
      if (!first) continue;
      const { key } = first;
      spots.set(key, (spots.get(key) ?? 0) + 1);
      const named = new Set(
        pack
          .flatMap((member) => (member.claims.length === 1 ? member.claims : []))
          .map((claim) => claim.family),
      );
      const owned = owners.get(key) ?? new Set<string>();
      owners.set(key, owned);
      if (named.size > 0) {
        // The pack is one picture: of the offer it stands nearest to.
        const [nearest] = pack
          .flatMap((member) => (member.claims.length === 1 ? member.claims : []))
          .sort((a, b) => a.gap - b.gap);
        if (!nearest) continue;
        owned.add(nearest.family.name);
        for (const member of pack) {
          const fit = member.fits.find((f) => f.family === nearest.family);
          if (fit) member.claims = [fit];
        }
      } else if (pack.every((member) => member.far)) {
        // Too far from any text, the image is nobody's: a product is not shown like that.
        owned.add(`nobody at ${group} ${String(spot)}`);
      }
    }
  }
  // Two products of one offer stand side by side, and the first of them nearer to the text of
  // the offer before: where that offer has a picture apart from it, the pair stays together.
  const sole = (candidate: Candidate): Fit | undefined =>
    candidate.claims.length === 1 ? candidate.claims[0] : undefined;
  for (const candidate of candidates) {
    const own = sole(candidate);
    if (!own || turned(candidate.image)) continue;
    const partner = candidates.find((other) => {
      const theirs = sole(other);
      return (
        other.page === candidate.page &&
        theirs !== undefined &&
        theirs.family !== own.family &&
        // … which stands about as near to its text as this one to its own, or nearer
        theirs.gap <= own.gap * PAIR_REACH &&
        other.key !== candidate.key &&
        !turned(other.image) &&
        touching(candidate.image, other.image, NEXT) &&
        paired(candidate.image, other.image) &&
        sized(candidate.image, other.image)
      );
    });
    const theirs = partner && sole(partner);
    const fit = theirs && candidate.fits.find((f) => f.family === theirs.family);
    const apart = candidates.some(
      (other) =>
        other !== candidate &&
        other.page === candidate.page &&
        sole(other)?.family === own.family &&
        (sole(other)?.gap ?? Infinity) <= own.gap &&
        !turned(other.image) &&
        !touching(candidate.image, other.image, NEXT),
    );
    if (fit && apart && fit.gap <= REACH * PAIR_REACH) candidate.claims = [fit];
  }
  // Between two offers, the image is the picture of the one that has none yet.
  const served = new Set<Family>();
  const open = candidates.filter((candidate) => !furniture(candidate.key));
  for (const candidate of open) {
    const [only] = candidate.claims;
    // A decoration strewn over a text is no picture: the offer still has none.
    if (candidate.claims.length === 1 && only && !ornament(candidate.image))
      served.add(only.family);
  }
  for (;;) {
    // The nearest first: what stands further off may be a photograph of the scene.
    let next: { candidate: Candidate; claim: Fit } | undefined;
    for (const candidate of open) {
      if (candidate.claims.length < 2) continue;
      const left = candidate.claims.filter((claim) => !served.has(claim.family));
      const [only] = left;
      if (left.length !== 1 || !only) continue;
      if (!next || only.gap < next.claim.gap) next = { candidate, claim: only };
    }
    if (!next) break;
    next.candidate.claims = [next.claim];
    served.add(next.claim.family);
  }

  // The second of two products stands nearer to the next offer's text than to its own, and is
  // taken for a picture of that offer, which has its own nearer by: an offer left without a
  // picture takes back what is nearer to it than to the offer that holds it.
  for (const candidate of open) {
    const held = sole(candidate);
    if (!held || ornament(candidate.image)) continue;
    const better = candidate.fits.find(
      (fit) => !served.has(fit.family) && fit.gap < held.gap && fit.gap <= REACH,
    );
    const kept = open.some(
      (other) =>
        other.page === candidate.page &&
        other.key !== candidate.key &&
        sole(other)?.family === held.family &&
        (sole(other)?.gap ?? Infinity) <= held.gap &&
        !ornament(other.image),
    );
    if (!better || !kept) continue;
    for (const mate of open) {
      if (mate.page !== candidate.page || mate.key !== candidate.key) continue;
      if (sole(mate)?.family !== held.family) continue;
      const fit = mate.fits.find((f) => f.family === better.family);
      if (fit) mate.claims = [fit];
    }
    served.add(better.family);
  }

  const pictures: Picture[] = [];
  for (const page of pages) {
    // A picture with a soft edge is drawn in layers, in the same place: they stay together.
    const layers = new Map<string, PlacedImage[]>();
    for (const image of page.images) {
      const place = placeKey(image);
      layers.set(place, [...(layers.get(place) ?? []), image]);
    }
    const near = new Map<Family, Near[]>();
    for (const candidate of open) {
      const [only] = candidate.claims;
      if (candidate.page !== page || candidate.claims.length !== 1 || !only) continue;
      const { image } = candidate;
      near.set(only.family, [
        ...(near.get(only.family) ?? []),
        {
          image,
          gap: only.gap,
          beside: only.family.boxes.every(
            (box) => image.x1 <= box.x || image.x0 >= box.x + box.width,
          ),
          sealed: only.family.boxes.some(
            (box) =>
              within(image, {
                ...image,
                x0: box.x,
                y0: box.y,
                x1: box.x + box.width,
                y1: box.y + box.height,
              }) >= INSIDE,
          ),
        },
      ]);
    }
    // On a page with a single offer the page's photograph may be its picture: a packet first.
    const large = (image: PlacedImage): boolean =>
      area(image) > page.width * page.height * MAX_SHARE;
    const rank = (c: Near): number => Math.round(c.gap / STEP);
    /** The nearest of the images and what touches it: a bottle may be drawn in pieces. */
    const grouped = (from: readonly Near[]): Near[] => {
      const [best, ...rest] = [...from].sort(
        (a, b) =>
          Number(turned(a.image)) - Number(turned(b.image)) ||
          Number(a.sealed) - Number(b.sealed) ||
          Number(large(a.image)) - Number(large(b.image)) ||
          rank(a) - rank(b) ||
          area(b.image) - area(a.image),
      );
      if (!best) return [];
      // A decoration at an angle touches a product; a sausage at an angle lies on its paper.
      const grow = (skip: (candidate: Near) => boolean): Near[] => {
        const group = [best];
        for (let grew = true; grew;) {
          grew = false;
          for (const candidate of rest) {
            if (group.includes(candidate) || skip(candidate)) continue;
            const alike = turned(candidate.image) === turned(best.image);
            const joins = (member: Near): boolean =>
              alike
                ? touching(member.image, candidate.image) ||
                  // two of one product, or two products of a size, stand side by side
                  (level(member.image, candidate.image) &&
                    (member.image.object === candidate.image.object ||
                      (sized(member.image, candidate.image) &&
                        touching(member.image, candidate.image, NEXT))))
                : within(candidate.image, member.image) >= LYING_ON;
            if (group.some(joins)) {
              group.push(candidate);
              grew = true;
            }
          }
        }
        return group;
      };
      // Beside the text stands the second of two products, which is of the size of the first,
      // or something else: a seal, or what the next offer sells. That is left out, unless a
      // piece of the product is only reached by way of it.
      const apart = (candidate: Near): boolean =>
        candidate.beside && !best.beside && !sized(candidate.image, best.image);
      const all = grow(() => false);
      const core = grow(apart);
      return all.every((member) => apart(member) || core.includes(member)) ? core : all;
    };
    const drawn = (group: readonly Near[], family: Family): Area | undefined => {
      const images = group
        .flatMap((member) => layers.get(placeKey(member.image)) ?? [member.image])
        .filter((image) => !furniture(keyOf(page, image)))
        .sort((a, b) => a.index - b.index);
      if (images.length === 0) return undefined;
      return {
        images,
        x0: Math.max(0, Math.min(...images.map((i) => i.x0))),
        y0: Math.max(0, Math.min(...images.map((i) => i.y0))),
        x1: Math.min(page.width, Math.max(...images.map((i) => i.x1))),
        y1: Math.min(page.height, Math.max(...images.map((i) => i.y1))),
        ...(images.some((image) => family.boxes.some((box) => cover(image, box) >= UNDER)) && {
          under: true,
        }),
      };
    };
    // What has no picture of its own gets the photograph it is set on.
    for (const { image, family } of spare.filter((kept) => kept.page === page)) {
      // … or only what stands under its text, where a picture is unusual, and off the
      // photograph: a product laid on it is the offer's own.
      const foot = Math.min(...family.boxes.map((box) => box.y));
      const under = (near.get(family) ?? []).every(
        (found) =>
          found.gap >= BELOW_BASE &&
          (found.image.y0 + found.image.y1) / 2 < foot &&
          within(found.image, image) < LYING_ON,
      );
      if (!under || furniture(keyOf(page, image))) continue;
      near.set(family, [{ image, gap: 0, beside: false, sealed: false }]);
    }
    for (const [family, found] of near) {
      // A product stands in front of the photograph it lies on: that one is its backdrop.
      const backdrops = found.filter((back) =>
        found.some(
          (front) =>
            front !== back &&
            // What is drawn first lies behind: paper under a roast is no product on a backdrop.
            front.image.index > back.image.index &&
            area(front.image) < area(back.image) &&
            area(front.image) >= area(back.image) * BACKDROP &&
            within(front.image, back.image) >= INSIDE,
        ),
      );
      // The choices, best first: the nearest image without its backdrop, with it, then what
      // stands further from the text.
      const choices: Near[][] = [];
      const add = (group: Near[]): void => {
        const known = choices.some(
          (choice) =>
            choice.length === group.length && group.every((near) => choice.includes(near)),
        );
        if (group.length > 0 && !known) choices.push(group);
      };
      let left = found.filter((near) => !backdrops.includes(near));
      add(grouped(left));
      add(grouped(found));
      while (left.length > 0 && choices.length <= MAX_OTHERS) {
        const next = grouped(left);
        left = left.filter((near) => !next.includes(near));
        add(next);
      }
      const [first, ...others] = choices.flatMap((choice) => drawn(choice, family) ?? []);
      if (!first) continue;
      for (const offer of family.offers) {
        pictures.push({
          offer,
          page: page.page,
          ...first,
          ...(others.length > 0 && { others }),
        });
      }
    }
  }
  return pictures;
}

/** Longest side of a stored picture, in pixels: twice what a tile shows. */
export const PICTURE_SIDE = 220;

/** Pixel size of a picture's canvas and the scale from PDF points to its pixels. */
export function pictureSize(picture: Pick<Area, "x0" | "y0" | "x1" | "y1">): {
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
  picture: Pick<Area, "x0" | "y1">,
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
