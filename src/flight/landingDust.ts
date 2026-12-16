import * as THREE from 'three/webgpu';
import { SUIT_HEIGHT, type SuitState } from './state';
import type { Tuning } from './tuning';

/** Hollow cloud of soft overlapping puffs, thrown outwards and thinning at the rim. */
function dustTexture(): THREE.DataTexture {
  const size = 256, puffs = 110;
  // Fractional multiples scatter the puffs evenly without looking regular.
  const scatter = (i: number, step: number) => (i * step) % 1;
  const cloud = Array.from({ length: puffs }, (_, i) => {
    const angle = 2 * Math.PI * scatter(i, 0.61803), out = scatter(i, 0.75488);
    const radius = 0.4 + 0.38 * out;
    return { x: radius * Math.cos(angle), y: radius * Math.sin(angle),
      width: 0.05 + 0.07 * scatter(i, 0.56984), weight: 0.75 - 0.5 * out };
  });
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = 2 * x / (size - 1) - 1, v = 2 * y / (size - 1) - 1;
      let density = 0;
      for (const puff of cloud) {
        density += puff.weight * Math.exp(-((u - puff.x) ** 2 + (v - puff.y) ** 2) / puff.width ** 2);
      }
      const edge = THREE.MathUtils.smoothstep(1 - Math.hypot(u, v), 0, 0.12);
      data.set([255, 255, 255, Math.round(255 * edge * (1 - Math.exp(-density)))], (y * size + x) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** A ring of dust where the suit last touched down, bigger for a harder landing. */
export class LandingDust {
  readonly ring = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: dustTexture(), transparent: true, depthWrite: false }),
  );
  private shownFor: SuitState['touchdown'] = null;

  constructor(scene: THREE.Scene, private readonly tuning: Tuning) {
    this.ring.visible = false;
    scene.add(this.ring);
  }

  render(suit: SuitState): void {
    const fx = this.tuning.landingDust;
    const { touchdown } = suit;
    this.ring.visible = touchdown !== null && suit.modeTime < fx.duration;
    if (!touchdown || !this.ring.visible) return;
    if (touchdown !== this.shownFor) {
      this.shownFor = touchdown;
      this.ring.position.copy(suit.position).y += fx.lift - SUIT_HEIGHT / 2;
      // Turn each ring by its landing spot, so repeats don't look stamped.
      this.ring.rotation.y = suit.position.x + suit.position.z;
    }
    const strength = Math.min(1, touchdown.speed / this.tuning.landing.dropSpeed);
    const t = suit.modeTime / fx.duration;
    const spread = 1 - (1 - t) ** 3;
    this.ring.scale.setScalar(fx.startRadius + fx.radius * strength * spread);
    this.ring.material.color.set(fx.colour);
    this.ring.material.opacity = fx.opacity * strength * (1 - t) ** 2;
  }
}
