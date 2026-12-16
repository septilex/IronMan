import { BufferGeometry, Float32BufferAttribute, MathUtils, Mesh, MeshPhysicalMaterial, Object3D } from 'three/webgpu';
import { finishUV, lightSlots, type Light, type Tone } from './finish';
import { suitTuning as settings } from './suitTuning';

type Point = [number, number, number, number?];
type UV = [number, number];
export type Surface = (angle: number, height: number, lift: number) => Point;
// Control sections of the sculpt, from sole towards crown. Positive depth faces the viewer.
type Section = [height: number, radius: number, depth: number, forward?: number, lateral?: number];
type Sample = (u: number, v: number) => Point;

export function joint(parent: Object3D, name: string, x: number, y: number, forward = 0) {
  const node = new Object3D();
  node.name = name;
  node.position.set(x, y, -forward);
  parent.add(node);
  return node;
}

/** Accumulate disconnected surfaces directly into one indexed buffer per rigid joint. */
export class Sculpt {
  private positions: number[] = [];
  private indices: number[] = [];
  private uv: number[] = [];
  private lights: number[] = [];
  private angles: number[] = [];
  private part: string;
  private emitter?: Object3D;
  private fingerOffsets: { first: number; last: number; knuckle: number; length: number; depth: number; curl: number }[] = [];

  get vertexCount() { return this.positions.length / 3; }

  finger(first: number, knuckle: number, length: number, depth: number, curl: number) {
    this.fingerOffsets.push({ first, last: this.vertexCount, knuckle, length, depth, curl });
  }

  constructor(private node: Object3D, private originY = 0, private originX = 0) {
    this.part = node.name.replace(/^(left|right)/,'');
  }

  markEmitter([x,y,depth]: Point) {
    this.emitter = new Object3D();
    this.emitter.name = this.node.name + ' emitter';
    this.emitter.position.set(x - this.originX, y - this.originY, -depth);
  }

  finish(material: MeshPhysicalMaterial) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    // Split only the UV wrap, after smoothing so light rolls continuously across the back.
    const normals = Array.from(geometry.getAttribute('normal').array);
    const split = new Map<number,number>();
    for (let i=0;i<this.indices.length;i+=3) {
      const tri = this.indices.slice(i,i+3);
      const a = tri.map(k=>this.angles[k]!);
      if (Math.max(...a)-Math.min(...a)<=180) continue;
      for (let j=0;j<3;j++) {
        const k=tri[j]!;
        if (this.angles[k]! >= 0) continue;
        if (!split.has(k)) {
          split.set(k,this.positions.length/3);
          this.positions.push(...this.positions.slice(k*3,k*3+3));
          normals.push(...normals.slice(k*3,k*3+3));
          this.uv.push(...finishUV(this.part,'shell',Math.min(199,this.angles[k]!+360),
            this.positions[k*3+1]!+this.originY));
          this.lights.push(...this.lights.slice(k*2,k*2+2));
        }
        this.indices[i+j]=split.get(k)!;
      }
    }
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions,3));
    geometry.setAttribute('normal', new Float32BufferAttribute(normals,3));
    geometry.setAttribute('uv', new Float32BufferAttribute(this.uv,2));
    geometry.setAttribute('uv1', new Float32BufferAttribute(this.lights,2));
    geometry.setIndex(this.indices);
    if (this.fingerOffsets.length) {
      // Relative shapes on the same glove draw. An arc's tip slope sets the curl
      // independently of finger length, with each knuckle staying fixed.
      const straight = new Float32Array(this.positions.length);
      const bend = new Float32Array(this.positions.length);
      const fan = new Float32Array(this.positions.length);
      for (const part of this.fingerOffsets) {
        for (let i = part.first; i < part.last; i++) {
          const t = (part.knuckle - this.positions[3*i+1]!) / part.length;
          straight[3*i] = part.curl*t*t;
          bend[3*i] = -part.length*t*t/2;
          fan[3*i+2] = -part.depth*t;
        }
      }
      geometry.morphTargetsRelative = true;
      geometry.morphAttributes.position = [
        new Float32BufferAttribute(straight,3), new Float32BufferAttribute(bend,3), new Float32BufferAttribute(fan,3),
      ];
    }
    const mesh = new Mesh(geometry, material);
    mesh.name = this.node.name + ' shell';
    if (this.emitter) mesh.add(this.emitter);
    this.node.add(mesh);
    return mesh;
  }

  grid(cols: number, rows: number, sample: Sample, paint: Tone | ((row:number)=>Tone), closed = false, flip = false,
       singleTip = false) {
    const start = this.positions.length / 3;
    const stride = closed ? cols : cols + 1;
    for (let j = 0; j <= rows; j++) {
      const tone = typeof paint==='function' ? paint(j) : paint;
      const slot = Math.max(0,lightSlots.indexOf(tone as Light));
      for (let i = 0; i < stride; i++) {
        if (singleTip && j === rows && i > 0) break;
        const [x, y, depth, longitude] = sample(i / cols, j / rows);
        const angle = longitude === undefined || (tone !== 'shell' && tone !== 'plate') ?
          undefined : MathUtils.euclideanModulo(longitude+180,360)-180;
        this.positions.push(x - this.originX, y - this.originY, -depth);
        this.angles.push(angle ?? 0);
        this.uv.push(...finishUV(this.part,tone,angle,y));
        this.lights.push((slot+0.5)/lightSlots.length,0.5);
        if (j === rows || i === cols) continue;
        const a = start + j * stride + i;
        const b = start + j * stride + (i + 1) % stride;
        const c = a + stride, d = b + stride;
        if (singleTip && j === rows - 1) {
          const tip = start + rows * stride;
          if (flip) this.indices.push(a, b, tip);
          else this.indices.push(a, tip, b);
        } else if (flip) this.indices.push(a, b, c, b, d, c);
        else this.indices.push(a, c, b, b, c, d);
      }
    }
  }

  /** Loft asymmetric elliptical sections. Return the same surface for fitting armour to it. */
  loft(sections: Section[], cols: number, tone: Tone | ((row:number)=>Tone) = 'shell', fullness = 1,
       sculpt?: (angle: number, y: number, front: number) => number, openBottom = false): Surface {
    const at: Surface = (angle, y, lift) => {
      let i = 1;
      while (i < sections.length - 1 && sections[i]![0] < y) i++;
      const a = sections[i - 1]!, b = sections[i]!;
      const t = MathUtils.clamp((y - a[0]) / (b[0] - a[0]), 0, 1);
      const mix = (k: number) => MathUtils.lerp(a[k] ?? 0, b[k] ?? 0, t);
      const rad = MathUtils.degToRad(angle);
      const x = Math.sin(rad), z = Math.cos(rad);
      const bulge = sculpt?.(angle, y, z) ?? 0;
      return [
        mix(4) + x * (mix(1) + lift),
        y,
        mix(3) + Math.sign(z) * Math.abs(z) ** fullness * mix(2) + z * (bulge + lift),
        angle,
      ];
    };
    const n = sections.length - 1;
    this.grid(cols, n, (u, v) => at(u * 360, sections[Math.round(v * n)]![0], 0),
      tone, true, false, sections[n]![1] === 0);
    // Close exposed ends with a flat cap, keeping the rim normals separate.
    for (const end of [0, n]) {
      const [y, radius, , z = 0, x = 0] = sections[end]!;
      if (!radius || (end===0 && openBottom)) continue;
      this.grid(cols, 1, (u, v) => v ? [x, y, z] : at(360 * u, y, 0),
        tone==='shell' || tone==='plate' ? 'red' : tone, true, end === 0, true);
    }
    return at;
  }

  /** A swept plate with a rolled lip. The path gives the lower and upper edges in surface space. */
  band(at: Surface, centre: number, span: number, path: (t: number) => UV, relief: number,
       tone: Tone = 'plate', cols = 32) {
    const rim = [0, 0.06, 0.16, 0.45, 0.78, 0.94, 1];
    const profile = [-0.18, 0.58, 0.92, 1, 0.76, 0.38, -0.18];
    this.grid(cols, rim.length - 1, (u, v) => {
      const t = 2 * u - 1;
      const [low, high] = path(t);
      const i = Math.round(v * (rim.length - 1));
      const fade = span === 180 ? 1 : MathUtils.smoothstep(1 - Math.abs(t), 0, 0.16);
      return at(centre + t * span, MathUtils.lerp(low, high, rim[i]!),
        relief * settings.armour.relief * profile[i]! * fade);
    }, tone, span === 180);
  }

  /** Round a perimeter in surface space, then bevel inwards to a slightly convex face. */
  plate(at: Surface, outline: UV[], height: number, tone: Tone = 'plate', base = 0,
        round = 0.16, crown = 0.22) {
    const loop: UV[] = [];
    let cx = 0, cy = 0, area = 0;
    for (let i = 0; i < outline.length; i++) {
      const [x, y] = outline[i]!;
      const [px, py] = outline[(i + outline.length - 1) % outline.length]!;
      const [nx, ny] = outline[(i + 1) % outline.length]!;
      cx += x; cy += y; area += x * ny - y * nx;
      const a = (px - x) * round, b = (py - y) * round;
      const c = (nx - x) * round, d = (ny - y) * round;
      loop.push([x + a, y + b], [x + (a + c) / 4, y + (b + d) / 4], [x + c, y + d]);
      loop.push([(x + nx) / 2, (y + ny) / 2]);
    }
    cx /= outline.length; cy /= outline.length;
    const rings = [0, 0.045, 0.12, 0.32, 0.58, 0.8, 1];
    const lift = [-0.12, 0.53, 0.85, 1, 1 + crown * 0.65, 1 + crown, 1 + crown];
    this.grid(loop.length, rings.length - 1, (u, v) => {
      const [x, y] = loop[Math.round(u * loop.length)]!;
      const j = Math.round(v * (rings.length - 1));
      // Return the perimeter to the underlying surface even when stacking two raised pieces.
      const elevation = (j === 0 ? 0 : base) + height * lift[j]!;
      return at(MathUtils.lerp(x, cx, rings[j]!), MathUtils.lerp(y, cy, rings[j]!),
        settings.armour.relief * elevation);
    }, tone, true, area < 0, true);
  }
}
