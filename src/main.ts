import * as THREE from 'three/webgpu';
import { ChaseRig } from './camera/rig';
import { createForegroundLens } from './camera/foreground';
import { Input } from './core/input';
import { createLoop, TICK_DT } from './core/loop';
import { createTuningPanel, Readout } from './debug/panel';
import { BoostEffects } from './flight/boostEffects';
import { LandingDust } from './flight/landingDust';
import { createCollisionWorld } from './flight/collision';
import { bandOf, stepSuit } from './flight/controller';
import { altitudeOf, createSuitState, type SuitState } from './flight/state';
import { createSuit } from './suit/suit';
import { suitTuning } from './suit/suitTuning';
import { createReflections, createSuitRenderer } from './suit/render';
import { PHYSICS_VERSION, surfaces, tuning } from './flight/tuning';
import { createTestWorld, islandPreview, spawnTower as TOWER } from './world/testWorld';
import { loadIsland } from './world/island';
import { islandReadout, survey } from './debug/island';
import { prepareResident } from './world/resident';
import { readSolids } from './world/solids';
import { loadingScreen } from './debug/loading';
import { CollisionRun, midtownStart, timedQueries } from './debug/collisionRun';
import { streamCity } from './world/stream';
import { preloadTextures } from './core/preload';
import { releaseBuffer, releaseGeometry } from './core/release';
import { Route } from './debug/route';
import { FrameTiming } from './debug/frameTiming';
import { Menu } from './debug/menu';
import { sliceViews } from './debug/sliceViews';
import { createSky } from './world/sky';
import { loadLife } from './world/life';
import { tallRoofs } from './world/packed';
import { createNightLights } from './world/nightLights';
import { createGreenery } from './world/greenery';
import { createTraffic } from './world/traffic';
import { createAmbient } from './world/ambient';
import { createTierControl, pixelRatioFor } from './world/quality';
import { warmUp } from './core/warm';
import type { SkyPreset } from './flight/tuning';

const SKY_COLOR = '#a9c4dc';

function describeMode(suit: SuitState): string {
  if (suit.mode !== 'Flight') return suit.mode;
  if (suit.manoeuvre?.kind === 'u-turn') return 'Flight (U-turn)';
  return `Flight (${bandOf(suit.velocity.length(), tuning.speed) === 'boost' ? 'boost' : 'fast'})`;
}

const loading = loadingScreen();
async function start(readoutElement: HTMLElement): Promise<void> {
  const { progress } = loading;
  const params = new URLSearchParams(location.search);
  const pass = Number(params.get('route'));
  const route = islandPreview && [1,2,3].includes(pass) ? new Route(pass) : null;
  const run = islandPreview && !route && params.has('collisionRun') ? new CollisionRun() : null;
  const view = params.get('survey');
  const surveyOnly = islandPreview && view && ['above','north','south','tower','slice'].includes(view);
  const textures = surveyOnly ? null : preloadTextures();
  // Add ?webgl to the URL to test the WebGL 2 fallback on a WebGPU machine.
  const forceWebGL = new URLSearchParams(location.search).has('webgl');
  const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL });
  renderer.highPrecision = islandPreview;
  await renderer.init();
  const backend = 'isWebGPUBackend' in renderer.backend ? 'WebGPU' : 'WebGL 2';
  console.info(`Renderer backend: ${backend}`);
  document.body.append(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(islandPreview ? surfaces.sky : SKY_COLOR);
  await progress('Reading map');
  const prepared = islandPreview ? await prepareResident(
    () => readSolids(progress),
    inventory => loadIsland(inventory,renderer,progress),
    progress, loading.retry,
  ) : null;
  const island = prepared?.island;
  const collisions = prepared?.world ?? await createCollisionWorld(tuning);
  const queries = timedQueries(collisions);
  scene.add(island?.group ?? createTestWorld());
  // ?preset=night picks a time of day from the URL (screenshots and testing).
  const preset = params.get('preset');
  if (preset) tuning.sky.preset = preset as SkyPreset;
  const season = params.get('season');
  if (season) tuning.life.season = season;
  const tier = params.get('tier');
  if (tier) tuning.graphics.tier = tier;
  // The graphics tier sets every quality slider before the sky and city layers are built.
  let onTier = (): void => {};
  const tiers = createTierControl(backend,tier => { console.info(`Graphics tier: ${tier}`); onTier(); });
  const sky = island ? createSky(scene,renderer) : null;
  if (island && sky) {
    await progress('Streets and lights');
    const life = await loadLife();
    const roofs = tallRoofs(new DataView(island.archive),island.manifest.tiles,island.manifest.tileSize,tuning.sky.aviation.minHeight);
    const tips = island.styles.landmarks.flatMap(site => [site.x,site.tip,site.z]);
    const lights = createNightLights(island.decor,Float32Array.from([...roofs,...tips]),life.streets);
    sky.followers.push(focus => lights.update(focus));
    await progress('Parks, trees and traffic');
    const green = createGreenery(island.decor,life);
    const traffic = createTraffic(island.decor,life.streets);
    const flagRoofs = tallRoofs(new DataView(island.archive),island.manifest.tiles,island.manifest.tileSize,tuning.life.flags.minHeight);
    const ambient = createAmbient(island.decor,island.rings,life.streets,flagRoofs);
    sky.followers.push(focus => { green.update(focus); traffic.update(focus); ambient.update(focus); });
  }
  if (island && view && surveyOnly) {
    scene.fog = new THREE.Fog(SKY_COLOR, 3500, 18500);
    if (view === 'above') scene.fog = null;
    loading.finish();
    if(view==='slice') return sliceViews(renderer,scene,island,streamCity(island,renderer),sky ?? undefined);
    return survey(renderer, scene, island, view);
  }
  if (!island) scene.fog = new THREE.Fog(SKY_COLOR, 3500, 18500);
  const stream = island && streamCity(island,renderer,!!route);
  await progress('Reflections');

  const reflections = createReflections(renderer);
  await progress('Preparing textures');
  await textures;
  await progress('Player model');
  const { root: suitMesh, stats: suitStats, rebuild, illuminate, animation } = createSuit(reflections.texture);
  scene.add(suitMesh);
  suitMesh.traverse(o => { o.castShadow = true; });
  await progress('Effects');
  const effects = new BoostEffects(scene, suitMesh, tuning);
  const dust = new LandingDust(scene, tuning);

  const camera = new THREE.PerspectiveCamera(suitTuning.camera.hover.fov, 1, 0.3, 4000);
  const frameSuit = createForegroundLens(suitMesh);
  const draw = createSuitRenderer(renderer, scene, camera);
  const resize = (): void => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    sky?.resize();
    renderer.setPixelRatio(run || route ? 1 : pixelRatioFor(tiers.active));
    renderer.setSize(run || route ? 1920 : window.innerWidth, run || route ? 1080 : window.innerHeight, !run && !route);
    if (run || route) renderer.domElement.style.cssText = 'width:100vw;height:100vh';
  };
  window.addEventListener('resize', resize);
  resize();

  await progress('Interface');
  const readout = new Readout(readoutElement);
  const panel = createTuningPanel(tuning, PHYSICS_VERSION, rebuild);
  if (island) panel.close();
  onTier = () => { resize(); for (const c of panel.controllersRecursive()) c.updateDisplay(); };

  let suit = run ? midtownStart() : createSuitState(new THREE.Vector3(TOWER.x, TOWER.height, TOWER.z));
  let previousSuit = suit;
  const rig = new ChaseRig(camera, tuning, suit);

  let startup = '';
  let queryMs=0;
  let menu: Menu | undefined;
  let mapStats: ReturnType<typeof islandReadout> | undefined;
  const callbacks = {
    tick() {
      previousSuit = suit;
      const keys = input.sample();
      if (menu?.paused) return;
      const controls = run?.running ? run.boost : keys;
      suit = route ? route.tick(suit,queries.measured) : stepSuit(suit, controls, tuning, queries.measured, TICK_DT);
      mapStats?.tick(queries.ms);
      if (route) queryMs+=queries.ms;
      run?.tick(queries.ms,suit);
      animation.tick(suit, controls, TICK_DT);
      rig.tick(suit, TICK_DT, animation.gait.impact, controls);
    },
    render(fraction: number, frameSeconds: number) {
      const alpha = menu?.paused ? 1 : fraction; // hold still between ticks
      if (startup) tiers.frame(frameSeconds);
      suitMesh.position.lerpVectors(previousSuit.position, suit.position, alpha);
      renderer.info.reset();
      const streamStart=route ? performance.now() : 0;
      stream?.update(suitMesh.position,suit.velocity,!!startup);
      if (island) island.updateStage();
      const streamMs=route ? performance.now()-streamStart : 0;
      suitMesh.quaternion.slerpQuaternions(previousSuit.orientation, suit.orientation, alpha);
      animation.render(alpha);
      effects.render(previousSuit, suit, alpha, animation.bootCentre);
      dust.render(suit);
      rig.render(suitMesh.position, alpha);
      frameSuit(rig.suitZoom);
      sky?.update(camera,suitMesh.position);
      illuminate(suit);
      const drawStart=route ? performance.now() : 0;
      draw();
      if (!startup) return;
      if (route && stream) {
        route.frame(frameSeconds,renderer,stream,startup,queryMs,timing,streamMs,performance.now()-drawStart);
        queryMs=0;
      }
      run?.frame(frameSeconds,renderer.domElement,startup);
      // Counters include staging and the visible scene, reset once per frame.
      const { drawCalls, triangles } = renderer.info.render;
      mapStats?.frame(suitMesh.position, timing.intervals.worst, drawCalls, triangles);
      if (readout.due(frameSeconds)) readout.update(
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
      );
    },
  };
  renderer.info.autoReset = false;
  if (stream) {
    const start = performance.now();
    do {
      stream.update(suit.position,suit.velocity,false);
      await progress('Preparing nearby blocks',stream.stats.near,Math.max(60,stream.stats.near));
    } while (!stream.idle && performance.now()-start<3000);
  }
  await progress('First render');
  callbacks.render(0,0);
  await progress('Warming up materials');
  await warmUp(renderer,scene,camera);
  // Warm the boost materials behind the loading screen, without advancing gameplay.
  await progress('Flight materials');
  const warm = { ...suit, mode: 'Flight' as const, velocity: suit.aim.clone().multiplyScalar(tuning.speed.boost),
    boost: { age: 0, held: true } };
  effects.render(warm,warm,0,animation.bootCentre);
  draw();
  await progress('Finishing GPU work');
  callbacks.render(0,0);
  const backendDevice = renderer.backend as { device?: { queue: { onSubmittedWorkDone(): Promise<void> } } };
  await backendDevice.device?.queue.onSubmittedWorkDone();
  if (stream && island) mapStats = islandReadout(island,collisions,stream);
  await progress('Presenting first frame');
  callbacks.render(0,0);
  await progress('Finalizing',1,1);
  const input = new Input(renderer.domElement, tuning.controls);
  if (!run && !route) menu = new Menu(renderer.domElement);
  startup = loading.finish();
  mapStats?.ready(startup);
  if (stream) {
    stream.stats.times.length=0;
    stream.stats.closest=Infinity;
    stream.stats.maxAttachMs=stream.stats.maxUploaded=stream.stats.maxAttached=0;
  }
  const frame = createLoop(callbacks);
  // Track queue completion on diagnostic routes only. Never await it in the game loop.
  const device=backendDevice.device;
  const timing = new FrameTiming(device && (route || params.has('traceRoof'))
    ? ()=>device.queue.onSubmittedWorkDone() : undefined);
  window.addEventListener('pagehide',event=>{
    if (event.persisted) return;
    void renderer.setAnimationLoop(null);
    stream?.dispose();
    collisions.free();
    if (island) releaseBuffer(island.archive);
    releaseGeometry(scene);
    reflections.dispose();
    renderer.dispose();
  });
  window.dispatchEvent(new CustomEvent('game-ready',{detail:{startup,backend}}));
  await renderer.setAnimationLoop(time=>timing.measure(time,frame));
}

const readoutElement = document.getElementById('readout');
if (!readoutElement) {
  throw new Error('#readout or #reticle is missing from index.html');
}

start(readoutElement).catch((error: unknown) => {
  loading.finish();
  console.error(error);
  readoutElement.textContent = `Could not start: ${String(error)}`;
});
