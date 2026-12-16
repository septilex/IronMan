import type { suitTuning } from './suitTuning';

export type Metal = keyof typeof suitTuning.metals;
export type Pair = [number, number];

// Unwrapped joint surfaces share one atlas. Each tile has padding across the rear meridian.
// Entries are pixel x/y/width/height, followed by bottom and top in sculpt coordinates.
const scale = 1.5;
export const size = 2048*scale;
/** The bottom strip holds one flat swatch per metal. */
export const swatches = 1920*scale;
const layout = {
  chest: [0,0,2048,400,1192,1660], spine: [0,400,1280,352,1040,1380],
  hips: [1280,400,768,352,880,1200],
  Thigh: [0,752,1024,544,480,1070], Shin: [1024,752,1024,544,55,630],
  UpperArm: [0,1296,1024,368,-380,20], Forearm: [1024,1296,1024,368,-315,62],
  Shoulder: [0,1664,768,256,-175,110], Foot: [768,1664,640,256,-15,170],
  head: [1408,1664,640,256,1640,1920],
} as const;
export type Tile = keyof typeof layout;
type Box = [number,number,number,number,number,number];
export const tiles = Object.fromEntries(Object.entries(layout).map(([tile,[x,y,w,h,low,high]]) =>
  [tile,[x*scale,y*scale,w*scale,h*scale,low,high]])) as Record<Tile,Box>;

/** Typical radius under each tile in mm, to turn degrees into distance along the metal. */
const radius: Record<Tile,number> = {
  chest: 185, spine: 145, hips: 160, Thigh: 95, Shin: 70, UpperArm: 64, Forearm: 55, Shoulder: 92, Foot: 85, head: 90,
};
/** Pixels per mm across and up a tile. */
export function density(tile: Tile): Pair {
  const [,,w,h,lo,hi] = tiles[tile];
  return [w/400/(radius[tile]*Math.PI/180), h/(hi-lo)];
}
export const metals: Metal[] = ['red','gap','gold','grey'];

export function project(tile: Tile, angle: number, y: number): Pair {
  const [x0,y0,w,h,lo,hi] = tiles[tile];
  return [x0 + w*(0.5+angle/400), y0 + h*(y-lo)/(hi-lo)];
}
