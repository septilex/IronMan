import * as THREE from 'three/webgpu';
import { SUIT_HEIGHT, SUIT_RADIUS } from './state';

/** Stand-in suit: a capsule centred on the origin, with a cone pointing along the nose (-Z). */
export function createSuitPlaceholder(): THREE.Group {
  const suit = new THREE.Group();

  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(SUIT_RADIUS, SUIT_HEIGHT - 2 * SUIT_RADIUS, 8, 24),
    new THREE.MeshStandardMaterial({ color: '#b3202a', roughness: 0.4 }),
  );

  const nose = new THREE.Mesh(
    new THREE.ConeGeometry(0.18, 0.6, 20),
    new THREE.MeshStandardMaterial({ color: '#ffd24a', roughness: 0.4 }),
  );
  nose.rotation.x = -Math.PI / 2; // cone's +Y tip → -Z
  nose.position.set(0, 0.45, -(SUIT_RADIUS + 0.25));

  suit.add(body, nose);
  return suit;
}
