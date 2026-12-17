import { describe, expect, it } from 'vitest';
import { graphicsTiers, tuning } from '../src/flight/tuning';
import { applyTier } from '../src/world/quality';

describe('graphics tiers', () => {
  it('each step up never lowers quality, distance or counts', () => {
    const order = ['low','medium','high','ultra'] as const;
    for (let i=1;i<order.length;i++) {
      const a = graphicsTiers[order[i-1]!], b = graphicsTiers[order[i]!];
      expect(b.q).toBeGreaterThanOrEqual(a.q);
      expect(b.shadowDistance).toBeGreaterThanOrEqual(a.shadowDistance);
      expect(b.treeRadius).toBeGreaterThanOrEqual(a.treeRadius);
      expect(b.cars).toBeGreaterThanOrEqual(a.cars);
    }
  });
  it('applying a tier writes the shared sliders', () => {
    applyTier('low');
    expect(tuning.sky.shadows.enabled).toBe(false);
    expect(tuning.life.trees.quality).toBe(1);
    applyTier('ultra');
    expect(tuning.sky.shadows.enabled).toBe(true);
    expect(tuning.life.trees.quality).toBe(3);
    expect(tuning.life.trees.radius).toBe(graphicsTiers.ultra.treeRadius);
  });
});
