// Handmade tops for the tallest landmarks. Heights in metres above ground, from the CTBUH
// Skyscraper Center (skyscrapercenter.com): Empire State Building 381 m architectural,
// 443.2 m to the antenna tip; Chrysler Building 318.9 m to the spire; One World Trade
// Center 417 m roof, 541.3 m architectural (spire). Positions are WGS84 lon/lat.
export const LANDMARKS = [
  { key: 'esb', lon: -73.985664, lat: 40.748441, roof: 381, tip: 443.2 },
  { key: 'chrysler', lon: -73.975311, lat: 40.751652, roof: 282, tip: 318.9 },
  { key: 'wtc', lon: -74.013382, lat: 40.712742, roof: 417, tip: 541.3 },
] as const;
export type LandmarkKey = typeof LANDMARKS[number]['key'];

/** Baked placement: the replaced footprint box in map metres. */
export interface LandmarkSite {
  key: LandmarkKey; id: number; x: number; z: number; width: number; depth: number;
  c: number; s: number; height: number; roof: number; tip: number;
}
