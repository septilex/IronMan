# CLAUDE.md

Browser flight game prototype. Read `DECISIONS.md` first; it is the source of truth.

## Rules
- Work one milestone at a time (see `DECISIONS.md` → Current phase, and the kickoff prompt). Stop when a milestone is done so I can playtest.
- TypeScript strict. Vanilla Three.js (no React Three Fiber). Vite.
- Neutral names in code: `suit`, `tower`, `aiVoice`, `hud`. No Marvel names in code or assets.
- Quaternions only for orientation. No Euler angles in flight code.
- Fixed 60 Hz simulation, render interpolation. Flight maths must be pure functions where possible so Vitest can test them.
- Every feel constant lives in one `tuning.ts` object and is exposed in the lil-gui panel. No magic numbers in controller code.
- Never bind Ctrl.
- Keep dependencies minimal: three, @dimforge/rapier3d-compat, lil-gui, vitest. Ask before adding anything else.
- Run `npm run typecheck` and `npm test` before saying a milestone is done.
- When you change how flight feels, bump `PHYSICS_VERSION` in `src/flight/tuning.ts` and note why in `CHANGELOG.md`.

## Keys
W fly forward at Fast · A/D turn · S U-turn · B boost (hold) · release W A S D to stop and hover ·
Space up / jump · Shift down / crouch · arrows or mouse orbit the camera · Esc pause. Nothing else is bound.
Full table in `DECISIONS.md`. Keep it, this list and `src/debug/menu.ts` in step.

## Layout
```
src/
  main.ts            bootstrap, renderer, loop
  core/loop.ts       fixed-timestep loop + interpolation
  core/input.ts      keyboard, mouse, pointer lock → InputState
  world/testWorld.ts grid, boxes, tower
  flight/tuning.ts   all constants + PHYSICS_VERSION
  flight/state.ts    state machine
  flight/controller.ts  hover + flight models, speed bands
  flight/manoeuvres.ts  barrel roll, U-turn, stop
  flight/collision.ts   Rapier world, swept capsule, landing probes
  camera/rig.ts      follow camera
  debug/panel.ts     lil-gui + on-screen readout
  debug/menu.ts      key list and pause
test/
  flight.test.ts
```
