import { PMREMGenerator, RenderPipeline, type Camera, type Scene, type WebGPURenderer } from 'three/webgpu';
import { emissive, mrt, output, pass } from 'three/tsl';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { suitTuning } from './suitTuning';

export function createReflections(renderer: WebGPURenderer) {
  const room = new RoomEnvironment();
  const generator = new PMREMGenerator(renderer);
  const target = generator.fromScene(room);
  generator.dispose();
  room.dispose();
  return target;
}

/** Selective bloom keeps the daytime sky and the tower out of the glow pass. */
export function createSuitRenderer(renderer: WebGPURenderer, scene: Scene, camera: Camera) {
  const settings = suitTuning.bloom;
  const view = pass(scene,camera);
  view.setMRT(mrt({ output, emissive }));
  const glow = bloom(view.getTextureNode('emissive'));
  const pipeline = new RenderPipeline(renderer,view.getTextureNode('output').add(glow));
  return () => {
    if (!settings.enabled) {
      renderer.render(scene,camera);
      return;
    }
    glow.strength.value = settings.strength;
    glow.radius.value = settings.radius;
    glow.threshold.value = settings.threshold;
    pipeline.render();
  };
}
