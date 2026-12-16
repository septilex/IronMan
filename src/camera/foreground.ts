import { Line, Mesh, Sprite, type Object3D } from 'three/webgpu';
import { cameraProjectionMatrix, positionView, uniform, vec4 } from 'three/tsl';

/** A second lens for the pilot in the same depth-tested draw. Only clip X/Y
 * change, leaving the world FOV, reticle, depth, rig and emitter coordinates intact.
 * The renderer copies vertexNode when converting regular materials to node materials. */
export function createForegroundLens(root: Object3D) {
  const zoom = uniform(1);
  const projection = cameraProjectionMatrix.mul(vec4(positionView, 1)).mul(vec4(zoom, zoom, 1, 1));
  const bind = (node: Object3D) => {
    if (!(node instanceof Mesh || node instanceof Line || node instanceof Sprite)) return;
    const material = node.material;
    if (material.vertexNode !== projection) {
      material.vertexNode = projection;
      material.needsUpdate = true;
    }
  };
  return (magnification: number) => {
    zoom.value = magnification;
    // A rebuild or joint warning can replace materials while the game is running.
    root.traverseVisible(bind);
  };
}
