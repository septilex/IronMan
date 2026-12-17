import { expect, it } from 'vitest';
import { classify, FACADE, hash01, placeProps, styleBytes } from '../src/world/facade';

it('gives every building the same facade and clutter on every run', () => {
  const a = new Uint8Array(8), b = new Uint8Array(8);
  styleBytes(1234567, 'D4', 1928, 15, 48, a, 0);
  styleBytes(1234567, 'D4', 1928, 15, 48, b, 4);
  expect([...a.subarray(0, 4)]).toEqual([...b.subarray(4, 8)]);
  expect(hash01(42)).toBe(hash01(42));
  const roof = { id: 99, x: 10, z: 20, w: 24, d: 30, c: 1, s: 0, h: 60, cls: FACADE.prewarBrick };
  const run = () => { const out: number[] = []; placeProps(roof, (k, p) => out.push(k.length, ...p)); return out; };
  expect(run()).toEqual(run());
  expect(run().length).toBeGreaterThan(0);
});

it('separates eras and building types', () => {
  expect(classify('A1', 1890, 15, 0.2)).toBe(FACADE.brownstone);
  expect(classify('O4', 1931, 300, 0.5)).toBe(FACADE.stone);
  expect(classify('O4', 2010, 260, 0.5)).toBe(FACADE.glass);
  expect(classify('E1', 1910, 30, 0.5)).toBe(FACADE.industrial);
  expect(classify('D1', 1965, 60, 0.5)).toBe(FACADE.postwar);
});
