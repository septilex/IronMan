import { Group, Mesh, MeshPhysicalMaterial, Object3D, type Texture } from 'three/webgpu';
import { createFinish } from './finish';
import { PoseSystem, type LimbChain, type PoseRig } from './poses';
import { SUIT_HEIGHT } from '../flight/state';
import { helmet } from './helmet';
import { boot, forearm, hand, shin, shoulder, stanceOffset, thigh, upperArm } from './limbs';
import { joint, Sculpt } from './sculpt';
import { suitTuning } from './suitTuning';
import { abdomen, chest, collar, pelvis } from './torso';

/** The sculpt uses millimetres from the floor. Keep the simulation pivot at capsule centre. */
function assemble(material: MeshPhysicalMaterial): PoseRig {
  const { proportions: p, pivots } = suitTuning;
  const model = new Group();
  model.name = 'suit';
  model.scale.setScalar(p.heightMetres / 1900);
  model.position.y = -SUIT_HEIGHT / 2;

  function part(node: Object3D, build: (mesh: Sculpt)=>void, origin = 0, width = 1, depth = width,
                length = 1, lateral = 0) {
    const mesh = new Sculpt(node, origin, lateral);
    build(mesh);
    const shell = mesh.finish(material);
    shell.scale.set(width,length,depth);
    return shell;
  }
  const hips = joint(model,'hips',0,pivots.hips);
  const spine = joint(hips,'spine',0,pivots.spine-pivots.hips);
  const torso = joint(spine,'chest',0,pivots.chest-pivots.spine);
  const neck = joint(torso,'neck',0,pivots.neck-pivots.chest);
  // A taller helmet sits lower on the neck, so the crown and his height stay put.
  const seat = (p.helmetHeight-1)*(1900-pivots.head);
  const head = joint(neck,'head',0,pivots.head-seat-pivots.neck,p.helmetForward);
  part(hips,pelvis,pivots.hips,p.hips);
  part(spine,abdomen,pivots.spine,p.waist);
  part(torso,chest,pivots.chest,p.chestWidth,p.chestDepth);
  part(neck,collar,pivots.neck,p.neck);
  part(head,helmet,pivots.head,p.helmetWidth,p.helmetDepth,p.helmetHeight);

  const limbs: LimbChain[] = [];
  for (const sign of [-1,1]) {
    const side = sign < 0 ? 'left' : 'right';
    const collarbone = joint(torso,side+'Collarbone',0,p.shoulderHeight-pivots.chest);
    collarbone.scale.x = sign;
    const cap = joint(collarbone,side+'Shoulder',p.shoulderSpacing/2,0);
    const arm = joint(cap,side+'UpperArm',0,0);
    const elbow = joint(arm,side+'Elbow',0,-p.upperArmLength);
    const lowerArm = joint(elbow,side+'Forearm',0,0);
    const wrist = joint(lowerArm,side+'Hand',0,-p.forearmLength);
    const guard = part(cap,shoulder,0,p.deltoid);
    part(arm,upperArm,0,p.upperArm,p.upperArm,p.upperArmLength/326);
    part(lowerArm,forearm,0,p.forearm,p.forearm,p.forearmLength/272);
    part(wrist,hand,0,p.glove);

    // Mirror the parent, leaving identical right-handed joint coordinates on both sides.
    const socket = joint(hips,side+'Hip',sign*p.hipSpacing/2,0);
    socket.scale.x = sign;
    const hip = joint(socket,side+'Thigh',0,0);
    const shift = stanceOffset(pivots.knee);
    const knee = joint(hip,side+'Shin',shift,pivots.knee-pivots.hips);
    const ankle = joint(knee,side+'Foot',(p.ankleSpacing-p.hipSpacing)/2-shift,pivots.ankle-pivots.knee);
    part(hip,thigh,pivots.hips,p.thigh);
    part(knee,shin,pivots.knee,p.calf,p.calf,1,shift);
    part(ankle,boot,pivots.ankle,p.boot);
    limbs.push({ sign,collarbone,guard,arm,elbow,lowerArm,wrist,socket,hip,knee,ankle });
  }
  return { model,hips,spine,torso,neck,head,limbs };
}

export function createSuit(environment?: Texture) {
  const root = new Group();
  const animation = new PoseSystem(root);
  let finish = createFinish(environment);
  let triangles = 0, drawCalls = 0;
  const stats = {
    get triangles() { return triangles + animation.hover.jetTriangles; },
    get drawCalls() { return drawCalls + animation.hover.jetDrawCalls; },
  };
  let model: Object3D | undefined;
  function rebuild(group?: object) {
    if (model) {
      root.remove(model);
      model.traverse(node => { if (node instanceof Mesh) node.geometry.dispose(); });
      if (!group || group === suitTuning.finish || group === suitTuning.lights ||
          Object.values(suitTuning.metals).some(m => m === group)) {
        finish.dispose();
        finish = createFinish(environment);
      }
    }
    const rig = assemble(finish.material);
    model = rig.model;
    root.add(model);
    animation.bind(rig);
    triangles = drawCalls = 0;
    model.traverse(node => {
      if (node instanceof Mesh) {
        triangles += node.geometry.index.count / 3;
        drawCalls++;
      }
    });
  }
  rebuild();
  const illuminate: typeof finish.illuminate = state => finish.illuminate(state);
  return { root, stats, rebuild, illuminate, animation };
}
