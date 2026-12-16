import {
  BufferAttribute, BufferGeometry, Color, LineBasicMaterial, LineSegments, Matrix4, Object3D, Vector3,
} from 'three/webgpu';
import { suitTuning } from './suitTuning';

const settings = suitTuning.animation;

/** Show the actual nozzle axes, pointing out of each lens. One optional debug draw. */
export class ThrustArrows {
  private readonly positions = new BufferAttribute(new Float32Array(4 * 6 * 3), 3);
  private readonly colours = new BufferAttribute(new Float32Array(this.positions.array.length), 3);
  private readonly lines = new LineSegments(new BufferGeometry(),
    new LineBasicMaterial({ vertexColors: true, depthTest: false, depthWrite: false }));
  private readonly inverse = new Matrix4();
  private readonly local = new Matrix4();
  private readonly start = new Vector3();
  private readonly tip = new Vector3();
  private readonly direction = new Vector3();
  private readonly wing = new Vector3();
  private readonly point = new Vector3();
  private readonly colour = new Color();
  private emitters: { node: Object3D; palm: boolean }[] = [];

  constructor(private root: Object3D) {
    this.lines.geometry.setAttribute('position',this.positions);
    this.lines.geometry.setAttribute('color',this.colours);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = Infinity;
    this.lines.visible = false;
    root.add(this.lines);
  }

  bind(model: Object3D) {
    this.emitters = [];
    for (const side of ['left','right']) {
      for (const part of ['Hand','Foot']) {
        const node = model.getObjectByName(side + part + ' emitter')!;
        this.emitters.push({ node, palm: part === 'Hand' });
      }
    }
  }

  render() {
    this.lines.visible = settings.thrustArrows;
    if (!this.lines.visible) return;
    this.root.updateWorldMatrix(true,true);
    this.inverse.copy(this.root.matrixWorld).invert();
    let index = 0;
    const vertex = (v: Vector3) => {
      this.positions.setXYZ(index,v.x,v.y,v.z);
      this.colours.setXYZ(index++,this.colour.r,this.colour.g,this.colour.b);
    };
    for (const { node, palm } of this.emitters) {
      this.local.multiplyMatrices(this.inverse,node.matrixWorld);
      this.start.setFromMatrixPosition(this.local);
      // Transform the axis with the full matrix to preserve the mirrored left side.
      this.direction.set(palm ? -1 : 0,palm ? 0 : -1,0).transformDirection(this.local);
      this.wing.set(palm ? 0 : 1,palm ? 1 : 0,0).transformDirection(this.local);
      this.tip.copy(this.start).addScaledVector(this.direction,settings.arrowLength);
      this.colour.set(palm ? settings.palmColour : settings.bootColour);
      vertex(this.start);
      vertex(this.tip);
      for (const sign of [-1,1]) {
        vertex(this.tip);
        vertex(this.point.copy(this.tip).addScaledVector(this.direction,-settings.arrowHead)
          .addScaledVector(this.wing,sign*settings.arrowWidth));
      }
    }
    this.positions.needsUpdate = this.colours.needsUpdate = true;
  }
}
