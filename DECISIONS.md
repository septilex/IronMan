# DECISIONS.md — Iron Man: Manhattan Flight (working title)

Source of truth for design + tech decisions. Claude Code: read this before any work.
Status tags: ✅ locked · 🧪 to validate in prototype · ⏸ deferred to a later phase

## Vision (one line)
Cinematic third-person free-roam flight over Manhattan, launching from Stark Tower. Flying IS the game. No enemies, missions or timers.

## IP rule
Private build may use Iron Man naming. All code uses neutral names (`suit`, `tower`, `aiVoice`, `hud`).
Any public release ships an ORIGINAL suit, tower and AI voice. No Marvel assets, music or sound recordings, ever.

## Design decisions (from 26-question discovery)
| # | Area | Decision | Status |
|---|---|---|---|
| 1 | Experience | Cinematic + skill-based flight | ✅ |
| 2 | Opening | Rooftop launch from Stark Tower | ✅ |
| 3 | Map | Entire Manhattan (long-term) | ⏸ |
| 4 | City look | MCU-inspired cinematic New York | ⏸ |
| 5 | Time of day | Bright daytime + golden hour | ⏸ |
| 6 | Camera | Third-person cinematic | ✅ |
| 7 | Controls | Arcade keyboard + mouse | ✅ |
| 8 | Speed | Hover, cruise, fast, boost | ✅ |
| 9 | Manoeuvres | Full 3D freedom | ✅ |
| 10 | Landing | Automatic + manual | ✅ |
| 11 | Ground | Walk, run, jump, crouch | ⏸ |
| 12 | Suit | Enhanced Mark 50 look (original design for public) | ⏸ |
| 13 | Nanotech | Visual effects only | ⏸ |
| 14 | Abilities | Palm repulsors + chest beam | ⏸ |
| 15 | Enemies | None | ✅ |
| 16 | Tower | Rooftop + workshop | ⏸ |
| 17 | AI voice | Cinematic voice feedback | ⏸ |
| 18 | HUD | Movie-inspired, HTML/CSS overlay | ⏸ |
| 19 | Sound | Full cinematic soundscape | ⏸ |
| 20 | Music | Original orchestral | ⏸ |
| 21 | Graphics | High-quality 3D, scaled per device | ⏸ |
| 22 | Platforms | Desktop first; mobile later | ⏸ |
| 23 | Mobile controls | Dual virtual joysticks | ⏸ |
| 24 | Mode | Pure free roam | ✅ |
| 25 | City life | Traffic, pedestrians, trains | ⏸ |
| 26 | City build | Procedural + handcrafted landmarks | ⏸ |

## Tech decisions (Research Pass 1)
| Area | Decision | Status |
|---|---|---|
| Engine | Three.js, vanilla (no R3F), TypeScript, Vite | ✅ |
| Renderer | WebGPURenderer + TSL (auto WebGL 2 fallback). Re-benchmark vs WebGLRenderer at first city district | 🧪 |
| Flight | Custom arcade controller. No physics engine drives flight | ✅ |
| Collision | Rapier (`@dimforge/rapier3d-compat`) for shape casts only; later ground character controller | 🧪 |
| Orientation | Quaternions only. No Euler angles in flight code | ✅ |
| Sim loop | Fixed 60 Hz timestep + render interpolation; deterministic | ✅ |
| Steering | Mouse-aim reticle + A/D (direct turn), both always active; auto-bank | 🧪 |
| Velocity | Blend velocity toward nose × targetSpeed by `grip` (main feel constant) | 🧪 |
| Collision at speed | Swept capsule every tick; slide < ~25 m/s, Impact state above | 🧪 |
| Camera | Separate rig, critically damped spring, follows velocity in fast flight, up-vector blends to world up, speed FOV 60→80°, sphere-cast anti-clip | 🧪 |
| Tuning | lil-gui panel for every flight constant | ✅ |
| Tests | Vitest for flight maths; scripted "bot pilot" route tests later | ✅ |

## Flight states
`Grounded → Takeoff → Hover ⇄ Flight → Landing → Grounded` (+ `Impact`).
Cruise / Fast / Boost are speed bands inside Flight.

## Speed bands (starting values, tune freely)
Hover 0–8 m/s · Cruise ~40 · Fast ~90 · Boost ~180 m/s

## Ground and landing (physics version 7)
Moves like a huge man in a 300 kg suit. Walk 1.8 m/s · Run 10.5 m/s, built up from the walk; skids to a stop. Touchdown under 8 m/s is soft and can be taken
running; at 8 m/s or more it is a three-point landing.

## Controls
| Input | Ground | Hover | Flight |
|---|---|---|---|
| Mouse | Look | Heading | Aim reticle |
| Arrows | Swing the camera around him, all modes; it stays where you leave it | ← | ← |
| R | Camera back behind him, all modes | ← | ← |
| W/S | Walk | Fwd/back | Throttle / brake (hold S = sudden stop) |
| A/D | Strafe | Strafe | Turn left / right (reticle snaps to nose while held; double-tap = barrel roll) |
| Space | Jump | Ascend | Pitch-up assist |
| C | Crouch | Descend | Descend |
| Shift | Run | Take off | Fast flight (hold) |
| Shift+C | — | Hard drop (three-point landing) | — |
| B | — | — | Boost (hold); release → back to Fast/Cruise |
| Q | — | — | 180° reversal |
| Esc | Pause / release pointer lock | | |
NOTE: Ctrl is never bound (Ctrl+W closes the tab).

## Current phase: Prototype 1 — flight feel
Scope: capsule suit with nose arrow, grid floor, ~50 tall boxes, one tall flat-roof tower.
Out of scope: suit model, animation, city data, audio, HUD art, mobile.
Done when: a friend flies 5 min unprompted and wants more; and tower takeoff → weave at boost → stop → land on roof works without fighting the camera.

## Open questions
1. Original suit design for public release (recommended)?

## Reference
Swingverse (github.com/earthtojake/swingverse): learn from PHYSICS_VERSION pattern, bot-pilot tests, worker city builds + parity test, touch layout. Do NOT copy mechanics, visuals or assets. Note: it is a code-built fictional Brooklyn, NOT NYC data.
