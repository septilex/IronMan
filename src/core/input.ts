/** Input for one simulation tick. Keys are `KeyboardEvent.code` values, e.g. "KeyW". */
export interface InputState {
  /** Keys currently down. */
  held: ReadonlySet<string>;
  /** Keys that went down since the last tick, including taps already released. */
  pressed: ReadonlySet<string>;
  /** Mouse movement in pixels since the last tick. Zero unless the pointer is locked. */
  mouseDx: number;
  mouseDy: number;
}

/** The only keys the game listens to. Ctrl must never be added: Ctrl+W closes the tab. */
export const GAME_KEYS: ReadonlySet<string> = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Space', 'KeyB',
  'ShiftLeft', 'ShiftRight',
]);

/** +1, -1 or 0 from a pair of opposing keys. */
export function axis(input: InputState, positive: string, negative: string): number {
  return Number(input.held.has(positive)) - Number(input.held.has(negative));
}

/** True for debug-panel fields, where keys should type rather than fly. */
function isFormField(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLSelectElement;
}

export class Input {
  private readonly held = new Set<string>();
  private pressed = new Set<string>();
  private mouseDx = 0;
  private mouseDy = 0;

  constructor(private readonly canvas: HTMLElement, private readonly controls: { mouseLook: boolean }) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', (e) => this.held.delete(e.code));
    window.addEventListener('blur', () => this.clear());
    document.addEventListener('mousemove', this.onMouseMove);
    // The browser itself releases the lock on Esc.
    document.addEventListener('pointerlockchange', () => this.clear());
    canvas.addEventListener('click', this.onClick);
  }

  get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /** Call exactly once per simulation tick; hands over and resets per-tick input. */
  sample(): InputState {
    const state: InputState = {
      held: new Set(this.held),
      pressed: this.pressed,
      mouseDx: this.mouseDx,
      mouseDy: this.mouseDy,
    };
    this.pressed = new Set();
    this.mouseDx = 0;
    this.mouseDy = 0;
    return state;
  }

  /** Drop everything, so no key stays stuck when its keyup is never delivered. */
  private clear(): void {
    this.held.clear();
    this.pressed.clear();
    this.mouseDx = 0;
    this.mouseDy = 0;
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    // Leave browser shortcuts (Ctrl+C, Cmd+C…) alone.
    if (!GAME_KEYS.has(e.code) || e.ctrlKey || e.metaKey || isFormField(e.target)) return;
    e.preventDefault(); // stop Space and arrows scrolling or pressing panel buttons
    if (e.repeat) return;
    this.held.add(e.code);
    this.pressed.add(e.code);
  };

  private readonly onMouseMove = (e: MouseEvent): void => {
    if (!this.locked) return;
    this.mouseDx += e.movementX;
    this.mouseDy += e.movementY;
  };

  private readonly onClick = async (): Promise<void> => {
    if (this.locked) return;
    // Take focus back from the debug panel so keys fly again.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (!this.controls.mouseLook) return; // the mouse has nothing to do, so leave it free
    try {
      await this.canvas.requestPointerLock();
    } catch {
      // Browsers refuse a re-lock for about a second after Esc; the next click works.
    }
  };
}
