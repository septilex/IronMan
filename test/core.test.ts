import { describe, expect, it } from 'vitest';
import { FixedStepper, TICK_RATE } from '../src/core/loop';
import { generateBoxes, TOWER, WORLD_SIZE } from '../src/world/testWorld';

describe('FixedStepper', () => {
  it.each([30, 60, 144, 240])('runs 60 ticks per second at %i fps', (fps) => {
    const stepper = new FixedStepper();
    let ticks = 0;
    for (let i = 0; i < fps * 10; i++) {
      ticks += stepper.advance(1 / fps);
      expect(stepper.alpha).toBeGreaterThanOrEqual(0);
      expect(stepper.alpha).toBeLessThanOrEqual(1);
    }
    // Rounding may leave the final tick pending.
    expect(Math.abs(ticks - TICK_RATE * 10)).toBeLessThanOrEqual(1);
  });

  it('drops time after a long hitch instead of catching up', () => {
    expect(new FixedStepper().advance(60)).toBeLessThanOrEqual(TICK_RATE / 4);
  });
});

describe('generateBoxes', () => {
  const boxes = generateBoxes();

  it('gives the same layout every run, and a different one per seed', () => {
    expect(generateBoxes()).toEqual(boxes);
    expect(generateBoxes(2)).not.toEqual(boxes);
  });

  it('places 50 boxes, 20–250 m tall, inside the world', () => {
    expect(boxes).toHaveLength(50);
    for (const box of boxes) {
      expect(box.height).toBeGreaterThanOrEqual(20);
      expect(box.height).toBeLessThanOrEqual(250);
      expect(Math.abs(box.x) + box.width / 2).toBeLessThan(WORLD_SIZE / 2);
      expect(Math.abs(box.z) + box.depth / 2).toBeLessThan(WORLD_SIZE / 2);
    }
  });

  it('never overlaps buildings, including the tower', () => {
    const all = [TOWER, ...boxes];
    all.forEach((a, i) => {
      for (const b of all.slice(i + 1)) {
        const apart =
          Math.abs(a.x - b.x) >= (a.width + b.width) / 2 ||
          Math.abs(a.z - b.z) >= (a.depth + b.depth) / 2;
        expect(apart).toBe(true);
      }
    });
  });
});
