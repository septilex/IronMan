// Pure facade logic shared by the offline bake, the tile worker and tests.
// No three.js imports: Node runs this file directly through the bake tools.
import { facadeLook, propLook } from '../flight/tuning.ts';

export const FACADE = {
  brick: 0, brownstone: 1, stone: 2, prewarBrick: 3, postwar: 4,
  midcentury: 5, glass: 6, concrete: 7, industrial: 8, civic: 9,
} as const;
/** Style class for a landmark footprint whose box is replaced by a handmade model. */
export const HIDDEN = 255;
export const STYLE_BYTES = 4;

/** Integer hash to [0,1). Stable across Node, workers and browsers. */
export function hash01(n: number): number {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Facade class from the PLUTO building class letter, construction year and roof height. */
export function classify(buildingClass: string, year: number, height: number, seed: number): number {
  const look = facadeLook.unknownYear;
  const y = year > 1700 ? year : height >= look.tallFrom ? look.tall : look.low;
  const letter = buildingClass.charAt(0).toUpperCase();
  const tall = height >= 150;
  if (tall && y >= 1975) return FACADE.glass;
  switch (letter) {
    case 'E': case 'F': return y < 1960 ? FACADE.industrial : FACADE.concrete;
    case 'G': case 'T': case 'U': return FACADE.concrete;
    case 'M': case 'P': case 'Q': case 'W': case 'Y': case 'I': case 'J': case 'N':
      return y < 1950 ? FACADE.civic : y < 1990 ? FACADE.concrete : FACADE.glass;
    case 'O':
      if (y < 1935) return height > 45 ? FACADE.stone : FACADE.prewarBrick;
      if (y < 1975) return seed < 0.7 ? FACADE.midcentury : FACADE.concrete;
      return seed < 0.8 ? FACADE.glass : FACADE.stone;
    case 'H':
      if (y < 1935) return FACADE.stone;
      return y < 1985 ? FACADE.postwar : FACADE.glass;
    case 'D': case 'R':
      if (y < 1940) return height < 32 ? FACADE.brick : seed < 0.45 ? FACADE.stone : FACADE.prewarBrick;
      if (y < 1985) return FACADE.postwar;
      return seed < 0.55 ? FACADE.glass : FACADE.postwar;
    case 'A': case 'B': case 'C': case 'S':
      if (y < 1900 && height < 22) return seed < 0.55 ? FACADE.brownstone : FACADE.brick;
      return y < 1945 ? FACADE.brick : FACADE.postwar;
    case 'K':
      if (height < 25) return y < 1940 ? FACADE.brick : FACADE.concrete;
      return y < 1935 ? FACADE.stone : y < 1980 ? FACADE.midcentury : FACADE.glass;
    default:
      if (y < 1940) return height > 45 ? FACADE.stone : FACADE.brick;
      return y < 1980 ? FACADE.postwar : FACADE.glass;
  }
}

/** Four style bytes per box: class, year after 1800, floor height ×20, seed. */
export function styleBytes(id: number, buildingClass: string, year: number, floors: number,
  height: number, out: Uint8Array, at: number) {
  const seed = hash01(id);
  const cls = classify(buildingClass, year, height, seed);
  const look = facadeLook.classes[cls]!;
  const [low, high] = facadeLook.floorRange;
  let floor = floors > 0 ? height / floors : look.floor;
  if (!(floor >= low && floor <= high)) floor = look.floor;
  out[at] = cls;
  out[at + 1] = year > 1800 ? Math.min(255, year - 1800) : 0;
  out[at + 2] = Math.round(floor * 20);
  out[at + 3] = Math.floor(seed * 256);
}

export type PropKind = keyof typeof propLook.capacity;
export const PROP_KINDS: PropKind[] = ['tank', 'ac', 'vent', 'bulkhead', 'antenna', 'garden'];
/** One placed prop: centre on the roof, yaw and three scales. Eight floats. */
export const PROP_FLOATS = 8;

export interface Roof { id: number; x: number; z: number; w: number; d: number; c: number; s: number; h: number; cls: number }

/** Deterministic clutter for one roof. Emits x, y, z, yaw, sx, sy, sz, variant. */
export function placeProps(roof: Roof, emit: (kind: PropKind, p: number[]) => void) {
  const area = roof.w * roof.d;
  if (area < propLook.minArea || roof.cls === HIDDEN) return;
  let n = 0;
  const rand = () => hash01(roof.id * 31 + n++);
  const yaw = Math.atan2(roof.s, roof.c);
  // Random point inside the roof, inset from the parapet by margin.
  const spot = (margin: number) => {
    const u = (rand() - 0.5) * Math.max(0, roof.w - 2 * margin);
    const v = (rand() - 0.5) * Math.max(0, roof.d - 2 * margin);
    return [roof.x + roof.c * u - roof.s * v, roof.z + roof.s * u + roof.c * v];
  };
  const put = (kind: PropKind, margin: number, sx: number, sy: number, sz: number, turn = 0) => {
    const [x, z] = spot(margin);
    emit(kind, [x!, roof.h, z!, yaw + turn, sx, sy, sz, rand()]);
  };
  const old = roof.cls <= 4 || roof.cls === 8;
  const t = propLook.tank;
  if (old && roof.h >= t.minHeight && roof.h <= t.maxHeight && rand() < t.chance) {
    for (let k = rand() < t.second ? 2 : 1; k > 0; k--) {
      const r = t.radius[0] + rand() * (t.radius[1] - t.radius[0]);
      const h = t.height[0] + rand() * (t.height[1] - t.height[0]);
      put('tank', r + 1, r, h, r);
    }
  }
  const b = propLook.bulkhead;
  if (roof.h >= b.minHeight && area > 120) put('bulkhead', 4, b.size[0] * (0.7 + rand() * 0.6), b.size[2] * (0.8 + rand() * 0.4), b.size[1] * (0.7 + rand() * 0.6));
  const ac = propLook.ac;
  for (let k = Math.min(ac.max, Math.floor(area * ac.perArea * (0.5 + rand()))); k > 0; k--)
    put('ac', 1.5, ac.size[0], ac.size[1], ac.size[2], rand() < 0.5 ? 0 : Math.PI / 2);
  const vent = propLook.vent;
  for (let k = Math.min(vent.max, Math.floor(area * vent.perArea * (0.5 + rand()))); k > 0; k--)
    put('vent', 1, vent.radius, vent.height * (0.6 + rand() * 0.8), vent.radius);
  const a = propLook.antenna;
  if (roof.h >= a.minHeight && rand() < a.chance) put('antenna', 3, 1, a.height[0] + rand() * (a.height[1] - a.height[0]), 1);
  const g = propLook.garden;
  if (area >= g.minArea && (roof.cls === FACADE.postwar || roof.cls === FACADE.glass || roof.cls === FACADE.prewarBrick) && rand() < g.chance)
    put('garden', 3, Math.min(roof.w * 0.45, 14), 1, Math.min(roof.d * 0.45, 10));
}
