import * as THREE from 'three/webgpu';
import { SUIT_HEIGHT, SUIT_RADIUS, type SuitState } from './state';
import type { Tuning } from './tuning';

const RING_NORMAL = new THREE.Vector3(0, 0, 1);

/** A soft radial falloff for the thruster, without a full-screen bloom pass. */
function haloTexture(): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const radius = Math.hypot(2 * x / (size - 1) - 1, 2 * y / (size - 1) - 1);
      const alpha = Math.max(0, 1 - radius) ** 2;
      data.set([255, 255, 255, Math.round(255 * alpha)], (y * size + x) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export class BoostEffects {
  private readonly direction = new THREE.Vector3();
  readonly glow = new THREE.Mesh(
    new THREE.SphereGeometry(1, 16, 12),
    new THREE.MeshStandardMaterial({ color: '#0b80ae', emissive: '#68eaff' }),
  );
  private readonly halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: haloTexture(), color: '#42ceff', blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  readonly ring = new THREE.Mesh(
    new THREE.RingGeometry(0, 1, 64),
    new THREE.MeshBasicMaterial({
      color: '#cefbff', side: THREE.DoubleSide, transparent: true, depthWrite: false,
    }),
  );

  constructor(scene: THREE.Scene, private readonly suit: THREE.Group, private readonly tuning: Tuning) {
    this.glow.position.y = -SUIT_HEIGHT / 2;
    this.halo.position.copy(this.glow.position);
    suit.add(this.glow, this.halo);
    scene.add(this.ring);
  }

  render(previous: SuitState, current: SuitState, alpha: number, bootCentre?: THREE.Vector3): void {
    const fx = this.tuning.boostEffects;
    if (bootCentre) {
      this.glow.position.copy(bootCentre);
      this.halo.position.copy(bootCentre);
    }
    const velocity = this.direction.lerpVectors(previous.velocity, current.velocity, alpha);
    const power = THREE.MathUtils.clamp(velocity.length() / this.tuning.speed.boost, 0, 1);
    const radius = fx.glowRadius * Math.sqrt(power);
    this.glow.visible = this.halo.visible = power > 0 && current.mode !== 'Grounded';
    this.glow.scale.setScalar(radius);
    this.glow.material.emissiveIntensity = fx.glowIntensity * power;
    this.halo.scale.setScalar(radius * fx.haloScale);
    this.halo.material.opacity = power;

    const age = current.boost?.age;
    this.ring.visible = age !== undefined && age < fx.ringDuration && power > 0;
    if (age === undefined || !this.ring.visible) return;

    const inner = 1 - fx.ringWidth;
    if (this.ring.geometry.parameters.innerRadius !== inner) {
      this.ring.geometry.dispose();
      this.ring.geometry = new THREE.RingGeometry(inner, 1, 64);
    }
    // Let the wave trail the suit a short distance so it remains in view at full Boost.
    const elapsed = age === 0 ? 0 : THREE.MathUtils.lerp(previous.boost?.age ?? 0, age, alpha);
    const t = elapsed / fx.ringDuration;
    const travel = velocity.normalize();
    this.ring.position.copy(this.suit.position).addScaledVector(travel, -fx.ringTrail * t);
    this.ring.quaternion.setFromUnitVectors(RING_NORMAL, travel);
    this.ring.scale.setScalar(THREE.MathUtils.lerp(SUIT_RADIUS, fx.ringRadius, t));
    this.ring.material.opacity = 1 - THREE.MathUtils.smoothstep(t, 0, 1);
  }
}
