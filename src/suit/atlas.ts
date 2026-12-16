import type { suitTuning } from './suitTuning';

export type Metal = keyof typeof suitTuning.metals;
export type Pair = [number, number];

// Unwrapped joint surfaces share one atlas. Each tile has padding across the rear meridian.
// Entries are pixel x/y/width/height, followed by bottom and top in sculpt coordinates.
export const size = 2048;
export const tiles = {
  chest: [0,0,2048,400,1230,1660], spine: [0,400,1280,352,1010,1390],
  hips: [1280,400,768,352,885,1140],
  Thigh: [0,752,1024,544,480,1070], Shin: [1024,752,1024,544,55,630],
  UpperArm: [0,1296,1024,368,-380,20], Forearm: [1024,1296,1024,368,-315,62],
  Shoulder: [0,1664,768,256,-150,110], Foot: [768,1664,640,256,-15,170],
  head: [1408,1664,640,256,1640,1920],
} as const;
export type Tile = keyof typeof tiles;
export const metals: Metal[] = ['red','gap','gold','grey'];

export function project(tile: Tile, angle: number, y: number): Pair {
  const [x0,y0,w,h,lo,hi] = tiles[tile];
  return [x0 + w*(0.5+angle/400), y0 + h*(y-lo)/(hi-lo)];
}
