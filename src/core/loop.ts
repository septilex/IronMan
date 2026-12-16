export const TICK_RATE = 60;
export const TICK_DT = 1 / TICK_RATE;

/** Longest frame we try to catch up on. Beyond this (hidden tab, hitch) time is dropped. */
const MAX_FRAME_SECONDS = 0.25;

/** Turns variable frame times into a whole number of fixed ticks plus a leftover fraction. */
export class FixedStepper {
  private accumulator = 0;

  /** Returns how many ticks to simulate for this frame. */
  advance(frameSeconds: number): number {
    this.accumulator += Math.min(Math.max(frameSeconds, 0), MAX_FRAME_SECONDS);
    const ticks = Math.floor(this.accumulator / TICK_DT);
    this.accumulator = Math.max(0, this.accumulator - ticks * TICK_DT);
    return ticks;
  }

  /** How far we are between the last tick and the next one, 0..1. */
  get alpha(): number {
    return Math.min(this.accumulator / TICK_DT, 1);
  }
}

export interface LoopCallbacks {
  /** One fixed simulation step of TICK_DT seconds. */
  tick(): void;
  /** Draw, blending the previous and current tick by `alpha`. */
  render(alpha: number, frameSeconds: number): void;
}

/** Returns a frame callback to hand to `renderer.setAnimationLoop`. */
export function createLoop({ tick, render }: LoopCallbacks): (timeMs: number) => void {
  const stepper = new FixedStepper();
  let lastMs: number | undefined;

  return (timeMs) => {
    const frameSeconds = lastMs === undefined ? 0 : (timeMs - lastMs) / 1000;
    lastMs = timeMs;
    const ticks = stepper.advance(frameSeconds);
    for (let i = 0; i < ticks; i++) tick();
    render(stepper.alpha, frameSeconds);
  };
}
