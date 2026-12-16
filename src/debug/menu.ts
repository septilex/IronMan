import { GAME_KEYS } from '../core/input';

const KEYS: [key: string, action: string][] = [
  ['W', 'Fly forward'],
  ['A / D', 'Turn left / right'],
  ['S', 'U-turn'],
  ['B (hold)', 'Boost'],
  ['Space (hold)', 'Fly up · jump from the ground'],
  ['Shift (hold)', 'Fly down and land · crouch on the ground'],
  ['Arrows or mouse', 'Look around him'],
  ['Let go of W A S D', 'Slow down and hover'],
  ['Esc', 'Pause'],
];

/** The keys, shown until the first one is pressed and again whenever the game is paused. */
export class Menu {
  paused = false;
  private readonly panel = document.createElement('div');
  private readonly title = document.createElement('h2');
  private locked = false;
  private unlockedAt = -Infinity;

  constructor(canvas: HTMLElement) {
    const table = document.createElement('table');
    for (const row of KEYS) {
      const line = table.insertRow();
      for (const text of row) line.insertCell().textContent = text;
    }
    const hint = document.createElement('p');
    hint.textContent = 'On the ground W A S D walk, then run. Click, or press Esc, to carry on.';
    this.panel.id = 'menu';
    this.panel.append(this.title, table, hint);
    document.body.append(this.panel);
    this.show('Controls');

    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === canvas;
      if (locked) this.resume();
      else if (this.locked) {
        // The browser takes Esc for itself here, so losing the lock is the only sign of it.
        this.unlockedAt = performance.now();
        this.pause();
      }
      this.locked = locked;
    });
    canvas.addEventListener('click', () => this.resume());
    window.addEventListener('keydown', ({ code, repeat }) => {
      if (code === 'Escape' && !repeat && !this.locked && performance.now() - this.unlockedAt > 200) {
        if (this.paused) this.resume();
        else this.pause();
      } else if (!this.paused && GAME_KEYS.has(code)) this.panel.hidden = true;
    });
  }

  private show(title: string) {
    this.title.textContent = title;
    this.panel.hidden = false;
  }

  private pause() {
    this.paused = true;
    this.show('Paused');
  }

  private resume() {
    this.paused = false;
    this.panel.hidden = true;
  }
}
