import { expect, it } from 'vitest';
import { splitFootprint } from '../tools/map/split.mjs';

const box = { x:0,z:0,width:30,depth:30,c:1,s:0 };
const outer = [[-15,-15],[15,-15],[15,15],[-15,15],[-15,-15]];
const court = [[-5,-5],[5,-5],[5,5],[-5,5],[-5,-5]];
const covers = (boxes,x,z) => boxes.some(b =>
  Math.abs(x-b.x) <= b.width/2 && Math.abs(z-b.z) <= b.depth/2);

it('leaves the interior of a courtyard open while retaining all four walls', () => {
  const parts = splitFootprint(box,[outer,court]);
  expect(covers(parts,0,0)).toBe(false);
  for (const [x,z] of [[10,0],[-10,0],[0,10],[0,-10]]) expect(covers(parts,x,z)).toBe(true);
});

it('preserves an L-shaped street recess', () => {
  const parts = splitFootprint(box,[[[-15,-15],[15,-15],[15,0],[0,0],[0,15],[-15,15],[-15,-15]]]);
  expect(covers(parts,8,8)).toBe(false);
  expect(covers(parts,-8,8)).toBe(true);
  expect(covers(parts,8,-8)).toBe(true);
});
