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
  private fingerOffsets: { first: number; last: number; knuckle: number; length: number; depth: number; curl: number; across: number }[] = [];
  private thumb?: { first: number; last: number };

  get vertexCount() { return this.positions.length / 3; }

  finger(first: number, knuckle: number, length: number, depth: number, curl: number, across: number) {
    this.fingerOffsets.push({ first, last: this.vertexCount, knuckle, length, depth, curl, across });
  }

  foldThumb(first: number) { this.thumb = { first, last: this.vertexCount }; }

  /** Roll each finger up through its three joints and lay the thumb across them. */
  private fist(positions: number[], normals: number[]) {
    const { joints, bends, softness, thumb } = settings.armour.fist;
    const shape = new Float32Array(positions.length), shading = new Float32Array(positions.length);
    for (const part of this.fingerOffsets) {
      const bendAt = (t: number) => joints.reduce((sum,joint,i) =>
        sum+MathUtils.degToRad(bends[i]!)*MathUtils.smoothstep(t,joint-softness,joint+softness),0);
      for (let i = part.first; i < part.last; i++) {
        const x = positions[3*i]!, y = positions[3*i+1]!;
        const t = (part.knuckle-y)/part.length;
        const steps = 48, d = t/steps;
        let cx = part.across, cy = part.knuckle;
        for (let s = 0; s < steps; s++) {
          const a = bendAt((s+0.5)*d);
          cx -= Math.sin(a)*d*part.length;
          cy -= Math.cos(a)*d*part.length;
        }
        const a = bendAt(t), out = x-(part.across-part.curl*t*t);
        shape[3*i] = cx+out*Math.cos(a)-x;
        shape[3*i+1] = cy-out*Math.sin(a)-y;
        shape[3*i+2] = part.depth*(settings.armour.fingerSpread-1)*t;
        const nx = normals[3*i]!, ny = normals[3*i+1]!;
        shading[3*i] = nx*Math.cos(a)+ny*Math.sin(a)-nx;
        shading[3*i+1] = ny*Math.cos(a)-nx*Math.sin(a)-ny;
      }
    }
    if (this.thumb) for (let i = this.thumb.first; i < this.thumb.last; i++) {
      const t = MathUtils.clamp((thumb.base-positions[3*i+1]!)/thumb.length,0,1)**1.5;
      thumb.move.forEach((move,axis) => { shape[3*i+axis] = move*t; });
    }
    return { shape, shading };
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
      const { shape, shading } = this.fist(this.positions,normals);
      // Vertices split for the UV wrap have to follow the ones they came from.
      for (const [from,to] of split) for (const values of [straight,bend,fan,shape,shading]) {
        values.copyWithin(3*to,3*from,3*from+3);
      }
      const still = new Float32Array(this.positions.length);
      geometry.morphTargetsRelative = true;
      geometry.morphAttributes.position = [straight,bend,fan,shape].map(values => new Float32BufferAttribute(values,3));
      geometry.morphAttributes.normal = [still,still,still,shading].map(values => new Float32BufferAttribute(values,3));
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

  /** Wrap a surface all the way round between two edges that can rise and fall with the angle.
   * The lower edge turns in by `hem` mm, so it reads as thick plate over the part beneath. */
  skin(at: Surface, cols: number, rows: number, low: (angle: number)=>number, high: (angle: number)=>number,
       tone: Tone = 'shell', hem = 6, lift = 0) {
    const turn = [0,0.003,0.012,0.028];
    this.grid(cols,rows,(u,v) => {
      const a = u*360, j = Math.round(v*rows), start = turn.length-1;
      const t = j <= start ? turn[j]! : MathUtils.lerp(turn[start]!,1,(j-start)/(rows-start));
      return at(a,MathUtils.lerp(low(a),high(a),t),lift-hem*(1-MathUtils.smoothstep(Math.min(j,start),0,start)));
    },tone,true);
  }

  /** The surface through asymmetric elliptical sections, without building it. */
  static through(sections: Section[], fullness = 1,
                 sculpt?: (angle: number, y: number, front: number) => number): Surface {
    return (angle, y, lift) => {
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
  }

  /** Loft asymmetric elliptical sections. Return the same surface for fitting armour to it. */
  loft(sections: Section[], cols: number, tone: Tone | ((row:number)=>Tone) = 'shell', fullness = 1,
       sculpt?: (angle: number, y: number, front: number) => number, openBottom = false): Surface {
    const at = Sculpt.through(sections,fullness,sculpt);
    const n = sections.length - 1;
    this.grid(cols, n, (u, v) => at(u * 360, sections[Math.round(v * n)]![0], 0),
      tone, true, false, sections[n]![1] === 0);
    // Close exposed ends with a flat cap, keeping the rim normals separate. A deep bend shows
    // the caps of armour parts, so they look like the inside of a joint.
    for (const end of [0, n]) {
      const [y, radius, , z = 0, x = 0] = sections[end]!;
      if (!radius || (end===0 && openBottom)) continue;
      this.grid(cols, 1, (u, v) => v ? [x, y, z] : at(360 * u, y, 0),
        tone==='shell' || tone==='plate' ? 'joint' : tone, true, end === 0, true);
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

/** A raised ribbon on the right, or mirrored to the left. Rows give [near angle, far angle, height]. */
export function strip(mesh: Sculpt, at: Surface, side: number, rows: [number,number,number][], relief: number,
                      tone: Tone, steps = 12) {
  const along = (v: number, k: 0 | 1 | 2) => {
    const x = v*(rows.length-1), i = Math.min(rows.length-2,Math.floor(x));
    return MathUtils.lerp(rows[i]![k],rows[i+1]![k],x-i);
  };
  mesh.grid(6,steps,(u,v)=>{
    const across = side > 0 ? u : 1-u;
    const edge = Math.min(MathUtils.smoothstep(Math.min(u,1-u),0,0.3),MathUtils.smoothstep(Math.min(v,1-v),0,0.08));
    return at(side*MathUtils.lerp(along(v,0),along(v,1),across),along(v,2),0.4+relief*edge);
  },tone);
}
