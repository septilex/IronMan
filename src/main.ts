import * as THREE from 'three/webgpu';
import { OrbitRig } from './camera/rig';
import { Input } from './core/input';
import { createLoop } from './core/loop';
import { createTuningPanel, Readout } from './debug/panel';
import { altitudeOf, copySuitState, createSuitState } from './flight/state';
import { createSuitPlaceholder } from './flight/suitPlaceholder';
import { PHYSICS_VERSION, tuning } from './flight/tuning';
import { createTestWorld, TOWER } from './world/testWorld';

const SKY_COLOR = '#a9c4dc';

async function start(readoutElement: HTMLElement): Promise<void> {
  // Add ?webgl to the URL to test the WebGL 2 fallback on a WebGPU machine.
  const forceWebGL = new URLSearchParams(location.search).has('webgl');
  const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL });
  await renderer.init();
  const backend = 'isWebGPUBackend' in renderer.backend ? 'WebGPU' : 'WebGL 2';
  console.info(`Renderer backend: ${backend}`);
  document.body.append(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY_COLOR);
  scene.fog = new THREE.Fog(SKY_COLOR, 800, 3000);
  scene.add(createTestWorld());

  const suitMesh = createSuitPlaceholder();
  scene.add(suitMesh);

  const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 4000);
  const resize = (): void => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', resize);
  resize();

  const input = new Input(renderer.domElement);
  const rig = new OrbitRig(camera, renderer.domElement);
  const readout = new Readout(readoutElement);
  createTuningPanel(tuning, PHYSICS_VERSION);

  const roof = new THREE.Vector3(TOWER.x, TOWER.height, TOWER.z);
  const suit = createSuitState(roof);
  const previousSuit = createSuitState(roof);

  const frame = createLoop({
    tick() {
      copySuitState(suit, previousSuit);
      rig.tick(input.sample());
      // M2: the flight controller advances `suit` here.
    },
    render(alpha, frameSeconds) {
      suitMesh.position.lerpVectors(previousSuit.position, suit.position, alpha);
      suitMesh.quaternion.slerpQuaternions(previousSuit.orientation, suit.orientation, alpha);
      rig.render(suitMesh.position, alpha);
      readout.update(
        { state: suit.mode, speed: suit.velocity.length(), altitude: altitudeOf(suit), backend },
        frameSeconds,
      );
      renderer.render(scene, camera);
    },
  });
  await renderer.setAnimationLoop(frame);
}

const readoutElement = document.getElementById('readout');
if (!readoutElement) throw new Error('#readout is missing from index.html');

start(readoutElement).catch((error: unknown) => {
  console.error(error);
  readoutElement.textContent = `Could not start: ${String(error)}`;
});
