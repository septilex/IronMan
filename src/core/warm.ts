import type * as T from 'three/webgpu';

/**
 * Compiles every material in the scene behind the loading screen, including objects that are
 * hidden right now (night lights by day, effects that are off), so nothing stalls on first use.
 */
export async function warmUp(renderer: T.WebGPURenderer,scene: T.Scene,camera: T.Camera) {
  const hidden: T.Object3D[] = [];
  scene.traverse(o => { if (!o.visible) { hidden.push(o); o.visible = true; } });
  try { await renderer.compileAsync(scene,camera); }
  finally { for (const o of hidden) o.visible = false; }
  return hidden.length;
}
