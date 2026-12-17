import * as T from 'three/webgpu';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';
import {
  cameraPosition, clamp, dot, float, fog, max, mix, mx_fractal_noise_float, normalize, positionWorld, pow,
  rangeFogFactor, smoothstep, step, time, uniform, vec3,
} from 'three/tsl';
import { skyPresets, tuning, type SkyPreset } from '../flight/tuning';
import { facadeUniforms } from './buildingMaterial';

const deg = Math.PI/180;
/** Night factor shared with the tower and other emissive details. */
export const lightState = { night: 0 };
/** Sky colours for other materials (the river reflects these). */
export const skyTint = {
  horizon: uniform(new T.Color(0xe6c3a0)), zenith: uniform(new T.Color(0x9fc3e6)),
  sun: uniform(new T.Color(0xffb06a)), sunDir: uniform(new T.Vector3(0,1,0)), night: uniform(0),
};

// Map frame: x east, z south. Azimuth clockwise from north.
export function skyDirection(elevation: number,azimuth: number,out: T.Vector3) {
  const e = elevation*deg, a = azimuth*deg;
  return out.set(Math.sin(a)*Math.cos(e),Math.sin(e),-Math.cos(a)*Math.cos(e));
}
const MOON = { elevation: 38, azimuth: 140 };

export function createSky(scene: T.Scene,renderer: T.WebGPURenderer) {
  const cfg = tuning.sky;
  // Remove the flat Stage A lights; this module owns sun, moon and ambient.
  const stale: T.Object3D[] = [];
  scene.traverse(o => { if (o instanceof T.DirectionalLight || o instanceof T.HemisphereLight) stale.push(o); });
  for (const o of stale) o.removeFromParent();

  const sky = new SkyMesh();
  sky.scale.setScalar(3600);
  sky.renderOrder = -200;
  sky.frustumCulled = false;
  // Groups sort before their children's renderOrder: this one draws before every other group.
  const backdrop = new T.Group();
  backdrop.renderOrder = -1000;
  backdrop.name = 'sky backdrop';
  scene.add(backdrop);
  backdrop.add(sky);
  const envScene = new T.Scene();
  const envSky = new SkyMesh();
  envSky.scale.setScalar(50);
  envScene.add(envSky);
  const pmrem = new T.PMREMGenerator(renderer);
  let envTarget: T.RenderTarget | undefined;

  const sun = new T.DirectionalLight(0xffffff,3);
  const hemi = new T.HemisphereLight(0xffffff,0x444444,1);
  scene.add(sun,sun.target,hemi);
  sun.castShadow = cfg.shadows.enabled;
  const q = cfg.shadows.quality;
  sun.shadow.mapSize.setScalar(q>=3 ? 2048 : 1024);
  sun.shadow.bias = cfg.shadows.bias;
  sun.shadow.normalBias = 0.6;
  const csm = new CSMShadowNode(sun,{ cascades: q>=3 ? 3 : q>=2 ? 2 : 1, maxFar: cfg.shadows.distance, mode: 'practical', lightMargin: 400 });
  csm.fade = true;
  sun.shadow.shadowNode = csm;
  renderer.shadowMap.enabled = true;

  // Haze tinted by the sky, brighter toward the sun, thinner with height.
  const U = {
    haze: uniform(new T.Color()), glowColor: uniform(new T.Color()), sunDir: uniform(new T.Vector3(0,1,0)),
    near: uniform(200), far: uniform(5000), glow: uniform(0.6),
    cloud: uniform(new T.Color()), shade: uniform(new T.Color()), cover: uniform(0.5), wind: uniform(new T.Vector2(6,3)),
    layers: uniform(2), opacity: uniform(0.85), night: uniform(0), hazeOn: uniform(1), cloudsOn: uniform(1),
  };
  const view = normalize(positionWorld.sub(cameraPosition));
  const towardSun = pow(max(dot(view,U.sunDir),0),8).mul(U.glow);
  const fogColor = mix(U.haze,U.glowColor,clamp(towardSun,0,1));
  const thin = float(1).sub(smoothstep(80,1400,positionWorld.y).mul(0.4));
  const fogNode = fog(fogColor,pow(rangeFogFactor(U.near,U.far),1.5).mul(thin));

  // Cloud dome: two layers at fixed altitudes, ray-cast to infinite planes.
  const up = max(view.y,0.025);
  const layer = (altitude: number,scale: number,seed: number,speed: number) => {
    const t = float(altitude).sub(cameraPosition.y).div(up);
    const p = cameraPosition.xz.add(view.xz.mul(t)).add(U.wind.mul(time).mul(speed));
    const n = mx_fractal_noise_float(vec3(p.mul(scale),seed),4,2,0.5,1).mul(0.5).add(0.5);
    const density = smoothstep(float(1).sub(U.cover),float(1.32).sub(U.cover),n);
    const fade = smoothstep(0.07,0.3,view.y).mul(float(1).sub(smoothstep(9000,30000,t)));
    const lit = clamp(dot(view,U.sunDir).mul(0.35).add(0.65).sub(density.mul(0.35)),0,1);
    return { a: density.mul(fade), c: mix(U.shade,U.cloud,lit) };
  };
  const low = layer(1500,1/1100,3.1,1), high = layer(2700,1/2300,7.7,0.6);
  const highA = high.a.mul(step(1.5,U.layers)).mul(0.7);
  const alpha = float(1).sub(float(1).sub(low.a).mul(float(1).sub(highA)));
  const cloudColor = low.c.mul(low.a).add(high.c.mul(highA).mul(float(1).sub(low.a))).div(max(alpha,0.001));
  // Drawn among the opaque objects right after the sky (custom blending, no depth write), so the
  // water and ground layers that write no depth still draw over it.
  const cloudMat = new T.MeshBasicNodeMaterial({ depthWrite: false, side: T.BackSide, fog: false,
    blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor });
  // Below and just above the horizon the dome turns into haze, so the sky meets the fogged sea and city.
  const band = float(1).sub(smoothstep(-0.04,0.035,view.y)).mul(U.hazeOn);
  const clouds = alpha.mul(U.opacity).mul(step(0.5,U.layers)).mul(U.cloudsOn);
  cloudMat.colorNode = mix(cloudColor,fogColor,band);
  cloudMat.opacityNode = max(clouds,band);
  const dome = new T.Mesh(new T.SphereGeometry(3850,48,24),cloudMat);
  dome.renderOrder = -150;
  dome.frustumCulled = false;
  backdrop.add(dome);

  // Stars and moon for the night preset.
  const starPositions = new Float32Array(2400*3);
  for (let i=0;i<2400;i++) {
    const a = Math.random()*Math.PI*2, z = Math.random()*0.95+0.05, r = Math.sqrt(1-z*z);
    starPositions.set([Math.cos(a)*r*3500,z*3500,Math.sin(a)*r*3500],i*3);
  }
  const starMat = new T.PointsNodeMaterial({ color: 0xffffff, transparent: true, depthWrite: false, fog: false, sizeAttenuation: false });
  starMat.opacityNode = U.night.mul(0.85);
  const stars = new T.Points(new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(starPositions,3)),starMat);
  stars.renderOrder = -190; stars.frustumCulled = false;
  const moonMat = new T.MeshBasicNodeMaterial({ color: 0xeef0fa, transparent: true, depthWrite: false, fog: false });
  moonMat.opacityNode = U.night;
  const moon = new T.Mesh(new T.CircleGeometry(55,32),moonMat);
  moon.renderOrder = -180; moon.frustumCulled = false;
  backdrop.add(stars,moon);
  const moonDir = skyDirection(MOON.elevation,MOON.azimuth,new T.Vector3());

  const sunDir = new T.Vector3(), lightDir = new T.Vector3(), tmp = new T.Color();
  let applied = '', reflections = '';
  function apply(name: SkyPreset) {
    const p = skyPresets[name] ?? skyPresets.golden;
    skyDirection(p.elevation,p.azimuth,sunDir);
    for (const s of [sky,envSky]) {
      s.turbidity.value = p.turbidity; s.rayleigh.value = p.rayleigh;
      s.mieCoefficient.value = p.mie; s.mieDirectionalG.value = 0.8;
      s.sunPosition.value.copy(sunDir);
      s.cloudCoverage.value = cfg.clouds.enabled ? cfg.clouds.cover*0.6 : 0;
      s.cloudDensity.value = 0.35;
    }
    // Below the horizon the moon lights the city.
    lightDir.copy(p.elevation>2 ? sunDir : moonDir);
    sun.color.setHex(p.sun); sun.intensity = p.sunPower;
    hemi.color.setHex(p.sky); hemi.groundColor.setHex(p.ground); hemi.intensity = p.ambient;
    U.haze.value.setHex(p.haze);
    U.glowColor.value.copy(tmp.setHex(p.sun)).lerp(U.haze.value,0.35);
    U.sunDir.value.copy(sunDir);
    U.cloud.value.setHex(p.cloud); U.shade.value.setHex(p.cloudShade);
    U.night.value = p.night;
    skyTint.horizon.value.setHex(p.haze); skyTint.zenith.value.setHex(p.sky);
    skyTint.sun.value.setHex(p.sun).multiplyScalar(Math.min(1,p.sunPower/3)); skyTint.sunDir.value.copy(lightDir);
    skyTint.night.value = p.night;
    facadeUniforms.night.value = p.night;
    lightState.night = p.night;
    scene.background = new T.Color(p.haze);
    renderer.toneMappingExposure = p.exposure*cfg.tone.exposure;
    applied = name;
  }
  function refreshEnvironment() {
    envTarget?.dispose();
    envTarget = cfg.reflections.enabled ? pmrem.fromScene(envScene,0.04) : undefined;
    scene.environment = envTarget?.texture ?? null;
    scene.environmentIntensity = 0.55;
    reflections = applied+cfg.reflections.enabled+cfg.clouds.cover;
  }
  apply(cfg.preset as SkyPreset);
  refreshEnvironment();

  // Other world layers that follow the player (lights, trees, traffic) hook in here.
  const followers: ((focus: T.Vector3,camera: T.Camera) => void)[] = [];
  return {
    sun, followers,
    update(camera: T.Camera,focus: T.Vector3) {
      for (let i=0;i<followers.length;i++) followers[i]!(focus,camera);
      if (cfg.preset!==applied) apply(cfg.preset as SkyPreset);
      if (reflections!==applied+cfg.reflections.enabled+cfg.clouds.cover) { apply(applied as SkyPreset); refreshEnvironment(); }
      const p = skyPresets[applied as SkyPreset];
      sky.visible = cfg.sky.enabled;
      sky.position.copy(camera.position);
      sky.showSunDisc.value = cfg.sky.quality>=2 ? 1 : 0;
      U.cloudsOn.value = cfg.clouds.enabled && cfg.clouds.quality>=2 ? 1 : 0;
      U.hazeOn.value = cfg.haze.enabled ? 1 : 0;
      dome.visible = U.cloudsOn.value+U.hazeOn.value>0;
      dome.position.copy(camera.position);
      U.layers.value = cfg.clouds.quality>=3 ? 2 : 1;
      U.cover.value = cfg.clouds.cover; U.opacity.value = cfg.clouds.opacity;
      U.wind.value.set(cfg.clouds.wind*0.8,cfg.clouds.wind*0.6);
      stars.visible = moon.visible = p.night>0.5;
      stars.position.copy(camera.position);
      moon.position.copy(camera.position).addScaledVector(moonDir,3300);
      moon.lookAt(camera.position);
      // Haze: preset distances, scaled by density; quality shortens the far plane a little.
      const h = cfg.haze;
      scene.fogNode = h.enabled ? fogNode : null;
      U.near.value = p.hazeNear/h.density;
      // Fully hazed before the camera's far plane, so nothing pops at the edge of view.
      const far = (camera as T.PerspectiveCamera).far ?? 4000;
      U.far.value = Math.min(far*0.92,p.hazeFar/h.density*(0.85+0.05*h.quality));
      U.glow.value = h.glow;
      // The light frame follows the player; CSM fits the cascades to the camera.
      sun.castShadow = cfg.shadows.enabled;
      if (csm.maxFar!==cfg.shadows.distance) { csm.maxFar = cfg.shadows.distance; if (csm.camera) csm.updateFrustums(); }
      sun.position.copy(focus).addScaledVector(lightDir,1500);
      sun.target.position.copy(focus);
      sun.target.updateMatrixWorld();
      renderer.toneMapping = cfg.tone.enabled ? T.ACESFilmicToneMapping : T.NoToneMapping;
      renderer.toneMappingExposure = p.exposure*cfg.tone.exposure;
    },
    resize() { if (csm.camera) csm.updateFrustums(); },
    dispose() { envTarget?.dispose(); pmrem.dispose(); csm.dispose(); },
  };
}
export type Sky = ReturnType<typeof createSky>;
