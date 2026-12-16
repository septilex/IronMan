import { MathUtils, Vector3 } from 'three/webgpu';
import { blend, headingOf } from '../flight/math';
import type { SuitState } from '../flight/state';
import { tuning } from '../flight/tuning';

const { clamp } = MathUtils;

/** Reconstruct the horizontal command in heading axes. The controller blends
 * previous velocity towards that command before applying its visual lean.
 * Acceleration alone goes to zero even under sustained thrust. */
export class HoverDrive {
  readonly speed = new Vector3();
  readonly demand = new Vector3();
  private readonly change = new Vector3();

  sample(state: SuitState, previous: Vector3, dt: number, continuing: boolean) {
    const { maxSpeed, velocityResponse } = tuning.hover;
    const heading = headingOf(state.aim).invert();
    const response = blend(velocityResponse,dt);
    this.speed.copy(state.velocity).applyQuaternion(heading);
    this.demand.copy(state.velocity);
    if (continuing && response > 0) {
      this.change.subVectors(state.velocity,previous);
      this.demand.addScaledVector(this.change,1/response-1);
    }
    this.demand.applyQuaternion(heading).setY(0);
    if (state.brakeTime > 0 || maxSpeed <= 0) this.demand.setScalar(0);
    else this.demand.divideScalar(maxSpeed).clampLength(0,1);
  }
}

/** Exact damped step, including fractional and slow-motion ticks. */
export function spring(value: number, rate: number, target: number, dt: number,
                       b: { lagSeconds: number; damping: number }) {
  if (b.lagSeconds <= 0) return { value: target, rate: 0 };
  const omega = Math.PI/b.lagSeconds;
  const damping = clamp(b.damping,0,1)*omega;
  const frequency = Math.sqrt(omega*omega-damping*damping);
  const decay = Math.exp(-damping*dt);
  const c = Math.cos(frequency*dt);
  const s = frequency ? Math.sin(frequency*dt)/frequency : dt;
  const offset = value-target;
  return {
    value: target + decay*(offset*c + (rate+damping*offset)*s),
    rate: decay*(rate*c - (omega*omega*offset+damping*rate)*s),
  };
}
