import { graphicsTiers, tuning, type GraphicsTier } from '../flight/tuning';
import { suitTuning } from '../suit/suitTuning';

const ORDER: GraphicsTier[] = ['low','medium','high','ultra'];

/** The tier Auto starts from: WebGL 2 machines start one step lower. */
export function autoStart(backend: 'WebGPU' | 'WebGL 2'): GraphicsTier {
  return backend==='WebGPU' ? 'high' : 'medium';
}

/** Writes one tier into every quality slider and switch it owns. Pure data change. */
export function applyTier(name: GraphicsTier) {
  const t = graphicsTiers[name];
  const { city, sky, life } = tuning;
  for (const group of [city.facades,city.props,city.parapets,city.landmarks,
    sky.sky,sky.shadows,sky.clouds,sky.haze,sky.reflections,sky.streetLights,sky.aviation,
    life.parks,life.roads,life.trees,life.cars,life.birds,life.boats,life.steam,life.flags]) group.quality = t.q;
  // Clouds keep their dome above Low; trees and cars get their own radius and count.
  sky.clouds.quality = Math.max(t.q,name==='low' ? 1 : 2);
  sky.shadows.enabled = t.shadows;
  sky.shadows.distance = t.shadowDistance;
  sky.reflections.enabled = t.reflections;
  life.trees.radius = t.treeRadius;
  life.cars.count = t.cars;
  life.steam.enabled = t.steam;
  life.flags.enabled = t.flags;
  city.parapets.enabled = t.parapets;
  city.props.radius = t.propsRadius;
  suitTuning.bloom.enabled = t.bloom;
}

export function pixelRatioFor(name: GraphicsTier) {
  return Math.min(window.devicePixelRatio || 1,graphicsTiers[name].pixelRatio);
}

/**
 * Auto: after startup, average the frame rate over a few seconds of play and step down one tier
 * while it stays under the target. It never steps up, so the picture does not pump.
 */
export function createTierControl(backend: 'WebGPU' | 'WebGL 2',onChange: (tier: GraphicsTier) => void) {
  const g = tuning.graphics;
  let chosen = g.tier, active: GraphicsTier = g.tier==='auto' ? autoStart(backend) : g.tier as GraphicsTier;
  applyTier(active);
  let seconds = 0, frames = 0, settled = false;
  return {
    get active() { return active; },
    frame(dt: number) {
      if (g.tier!==chosen) {
        chosen = g.tier; settled = false; seconds = frames = 0;
        const next = g.tier==='auto' ? autoStart(backend) : g.tier as GraphicsTier;
        if (next!==active && graphicsTiers[next]) { active = next; applyTier(active); onChange(active); }
      }
      if (g.tier!=='auto' || settled || dt<=0) return;
      seconds += Math.min(dt,0.25); frames++;
      if (seconds<g.autoSeconds) return;
      const fps = frames/seconds;
      seconds = frames = 0;
      const index = ORDER.indexOf(active);
      if (fps<g.autoTargetFps && index>0) { active = ORDER[index-1]!; applyTier(active); onChange(active); }
      else settled = true;
    },
  };
}
export type TierControl = ReturnType<typeof createTierControl>;
