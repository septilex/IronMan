import * as THREE from 'three/webgpu';
import { ChaseRig } from './camera/rig';
import { createForegroundLens } from './camera/foreground';
import { Input } from './core/input';
import { createLoop, TICK_DT } from './core/loop';
import { createTuningPanel, Readout } from './debug/panel';
import { Reticle } from './debug/reticle';
import { BoostEffects } from './flight/boostEffects';
import { LandingDust } from './flight/landingDust';
import { createCollisionWorld } from './flight/collision';
import { bandOf, stepSuit } from './flight/controller';
import { altitudeOf, createSuitState, type SuitState } from './flight/state';
import { createSuit } from './suit/suit';
import { suitTuning } from './suit/suitTuning';
import { createReflections, createSuitRenderer } from './suit/render';
import { PHYSICS_VERSION, tuning } from './flight/tuning';
import { createTestWorld, TOWER } from './world/testWorld';

const SKY_COLOR = '#a9c4dc';

function describeMode(suit: SuitState): string {
  if (suit.mode !== 'Flight') return suit.mode;
  return `Flight (${bandOf(suit.velocity.length(), tuning.speed)})`;
}

async function start(readoutElement: HTMLElement, reticleElement: HTMLElement): Promise<void> {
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

  const reflections = createReflections(renderer);
  const { root: suitMesh, stats: suitStats, rebuild, illuminate, animation } = createSuit(reflections.texture);
  scene.add(suitMesh);
  const effects = new BoostEffects(scene, suitMesh, tuning);
  const dust = new LandingDust(scene, tuning);

  const camera = new THREE.PerspectiveCamera(suitTuning.camera.hover.fov, 1, 0.3, 4000);
  const frameSuit = createForegroundLens(suitMesh);
  const draw = createSuitRenderer(renderer, scene, camera);
  const resize = (): void => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', resize);
  resize();

  const collisions = await createCollisionWorld(tuning);
  const input = new Input(renderer.domElement);
  const readout = new Readout(readoutElement);
  const reticle = new Reticle(reticleElement);
  createTuningPanel(tuning, PHYSICS_VERSION, rebuild);

  let suit = createSuitState(new THREE.Vector3(TOWER.x, TOWER.height, TOWER.z));
  let previousSuit = suit;
  const rig = new ChaseRig(camera, tuning, suit);
  const aim = new THREE.Vector3();

  const frame = createLoop({
    tick() {
      previousSuit = suit;
      const controls = input.sample();
      suit = stepSuit(suit, controls, tuning, collisions, TICK_DT);
      animation.tick(suit, controls, TICK_DT);
      rig.tick(suit, TICK_DT, animation.gait.impact, controls);
    },
    render(alpha, frameSeconds) {
      suitMesh.position.lerpVectors(previousSuit.position, suit.position, alpha);
      suitMesh.quaternion.slerpQuaternions(previousSuit.orientation, suit.orientation, alpha);
      animation.render(alpha);
      effects.render(previousSuit, suit, alpha, animation.bootCentre);
      dust.render(suit);
      rig.render(suitMesh.position, alpha);
      frameSuit(rig.suitZoom);
      aim.lerpVectors(previousSuit.aim, suit.aim, alpha).normalize();
      reticle.update(camera, aim, suit.mode === 'Flight');
      illuminate(suit);
      draw();
      // After rendering: the renderer resets these counters at the start of every frame.
      const { drawCalls, triangles } = renderer.info.render;
      readout.update(
        {
          state: describeMode(suit),
          speed: suit.velocity.length(),
          altitude: altitudeOf(suit),
          backend,
          drawCalls,
          triangles,
          suitStats,
          layers: animation.readout(),
        },
        frameSeconds,
      );
    },
  });
  await renderer.setAnimationLoop(frame);
}

const readoutElement = document.getElementById('readout');
const reticleElement = document.getElementById('reticle');
if (!readoutElement || !reticleElement) {
  throw new Error('#readout or #reticle is missing from index.html');
}

start(readoutElement, reticleElement).catch((error: unknown) => {
  console.error(error);
  readoutElement.textContent = `Could not start: ${String(error)}`;
});
