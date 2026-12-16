# Kickoff prompt for Claude Code — Prototype 1 (flight feel)

Paste everything below the line into Claude Code, in a folder that contains `DECISIONS.md` and `CLAUDE.md`.
Do ONE milestone per session. After each: playtest, `git commit`, then `/clear` and paste the "Next session" line at the bottom.

---

Read `DECISIONS.md` and `CLAUDE.md` fully before doing anything.

We are building **Prototype 1: flight feel**. A capsule "suit" flies through a test world of boxes. No character model, city data, audio, HUD art or mobile. The only goal is that flying feels great.

Work in milestones. **Do only the milestone I name, then stop** and tell me: what you built, how to run it, and what I should test by hand. Keep the explanation short.

## Milestone 1 — Skeleton
- Vite + TypeScript (strict) project, `three`, `lil-gui`, `vitest`. Scripts: `dev`, `build`, `typecheck`, `test`.
- `WebGPURenderer` from `three/webgpu` (it falls back to WebGL 2). Log which backend is active.
- Fixed 60 Hz loop with render interpolation (`core/loop.ts`).
- Input manager: keyboard state, mouse delta, pointer lock on click, Esc releases. Never bind Ctrl.
- Test world: 2 km × 2 km grid floor, ~50 boxes 20–250 m tall placed with a seeded random so the layout is the same every run, plus one 300 m tower with a flat 40 m × 40 m roof at the centre (the start point).
- Suit placeholder: capsule ~2 m tall with a cone showing the nose direction. Starts standing on the tower roof.
- Debug readout (top-left text): state, speed m/s, altitude m, fps, renderer backend.
- lil-gui panel wired to an empty `tuning.ts` with `PHYSICS_VERSION = 1`.

## Milestone 2 — Flight controller
Implement exactly what `DECISIONS.md` specifies:
- States: Grounded → Takeoff → Hover ⇄ Flight → Landing → Grounded, plus Impact. Cruise / Fast / Boost are speed bands inside Flight.
- **Hover:** helicopter model. WASD relative to camera heading, Space up, C down. PD controller keeps the body upright, leaning into movement; small overshoot and idle bob so it doesn't feel robotic.
- **Flight:** quaternion orientation driven by target angular rates. Mouse-aim reticle (suit turns toward it at a limited rate) AND arrow keys (direct pitch/turn; reticle snaps to nose while held); both always active. Up arrow = nose up; `invertPitch` option. A/D roll. Auto-bank into turns.
- **Velocity steering:** blend velocity toward `nose × targetSpeed` using a `grip` constant (lower grip at higher bands).
- Speed bands: Hover 0–8, Cruise ~40, Fast ~90 (hold Shift), Boost ~180 m/s (hold B). Separate accel and brake rates; braking is faster.
- Transitions: jump off the roof → Takeoff → Hover. W + Shift from Hover → Flight. Slow down below ~8 m/s → Hover.
- Every constant in `tuning.ts` and the panel. No collision yet (fly through boxes).
- Write pure functions for the maths and add Vitest tests, e.g.: holding Boost from rest for 3 s reaches 170–180 m/s; orientation stays a unit quaternion after 10,000 random steps; full pitch-up for N seconds completes a loop.

## Milestone 3 — Camera rig
- Separate rig, critically damped spring follow.
- Hover/ground: behind and slightly above the body heading.
- Fast flight: behind the **velocity**, not the body, so barrel rolls don't spin the view.
- Camera up blends toward world up; follows suit roll only partially (more during loops).
- FOV 60° → 80° and distance grow with speed; light shake at Boost.
- Anti-clip: sphere-cast from suit to camera, pull in when blocked (can use simple raycast against boxes until M4).

## Milestone 4 — Collision and landing
- `@dimforge/rapier3d-compat`. Boxes and tower as fixed colliders. Suit is a kinematic capsule.
- Every tick: shape-cast the capsule along the velocity for the tick's distance; stop at first hit.
- Below ~25 m/s impact: slide (remove velocity into the surface). Above: Impact state, bounce, ~0.5 s stagger, camera shake. No damage.
- Landing: auto when in Hover/slow, descending, within ~6 m of a surface under ~30° slope (raycast down). Manual: hold C near the ground. Refuse steep surfaces and stay in Hover.
- Use Rapier's kinematic character controller for Grounded walking only.

## Milestone 5 — Manoeuvres and boost feel
- Double-tap A/D: assisted barrel roll (~0.6 s, flight path unchanged).
- Q: 180° reversal (~0.4 s flip, velocity reverses).
- Hold S in Flight: sudden stop → pitch up → Hover.
- Vertical dives gain speed above the band target from gravity.
- Boost: FOV kick, a simple expanding ring effect when Boost starts, thruster glow (emissive sphere at feet) scaling with speed.
- Scripted "bot pilot" test: from a fixed start, fly a fixed list of inputs and assert it reaches a point within a time range (like Swingverse's course tests). Keep it deterministic.

## Done when
I can: take off from the tower, weave between boxes at Boost, do a barrel roll and a 180°, stop sharply, and land back on the tower roof, without fighting the camera.

Start with **Milestone 1**.

---

### Next session (paste after `/clear`)
> Read `DECISIONS.md`, `CLAUDE.md` and `KICKOFF_PROMPT.md`. Milestone N-1 is done and committed. Do Milestone N only, then stop.
