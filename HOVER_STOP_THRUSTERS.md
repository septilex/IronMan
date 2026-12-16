# HOVER_STOP_THRUSTERS.md — static hover, stopping, thruster look

Read with ANIMATION_FIXES.md and FLIGHT_ANIMATION.md. Where they differ, THIS file wins for these three topics.
References in `reference/poses/` (section 5). All poses must respect the joint limits already built.
Visual only: never change flight physics or collision. All values in `suitTuning.ts` and the panel.

## 1. Static hover (not moving, mid-air) — `pose_hover_static_film.png`
- Body upright, chest slightly forward, head slightly down, eyes forward.
- Arms down and 20–30° out from the body, elbows bent 15–25°, palms facing down and slightly back at hip height, fingers relaxed and slightly spread.
- Legs nearly together (feet ~15 cm apart), knees bent 5–15°, toes pointing down ~20°.
- Asymmetry (required): one arm ~5° higher than the other; one knee ~10° more bent; swap sides slowly every 6–10 s.
- Alive, not frozen:
  - Bob 2–4 cm up and down, ~0.3 Hz.
  - Palms make small corrections every 1–3 s (a few degrees), with matching tiny flame changes.
  - Slow breathing in chest and shoulders.
  - Every 6–10 s a small look left/right or a hand flex.
- Thrusters: boots steady and soft, pointing straight down; palms soft glow with a small flame, pointing down.

## 2. Stopping from flight (S / sudden stop / slowing into hover) — `pose_stop_sit.png`, `pose_stop_knee.png`
A 3-phase sequence. Total ~1.0 s from cruise; scale with speed (shorter from slow speed ~0.5 s, longer from boost, cap 1.4 s). Rotate around the centre of mass; never move the physics body.

| Phase | Time (cruise) | Body | Arms | Legs | Thrusters |
|---|---|---|---|---|---|
| 1. Flare | 0–0.25 s | Pitches back from flat toward upright, head comes up | Swing forward-down and out, palms face forward-down, elbows bent ~25° | Start swinging forward | Palms flare to maximum; boots swing to point forward-down |
| 2. Sit-brake | 0.25–0.65 s | Nearly upright, leaning back 15–25° | Out to the sides ~45°, palms down-forward, pushing | Both knees bent 60–90°, thighs forward ("sitting in the air"), boots pointing forward-down | Palms and boots at maximum, pointing forward-down |
| 3. Settle | 0.65–1.0 s | Upright, small overshoot up then settle | Come down to ~30° out, palms down | One knee stays raised 70–90°, the other leg straightens down; then blend into static hover | Flames reduce to hover strength |

- Speed carried into the stop shows as how far the body leans back and how hard the palms flare.
- If the player gives input during the stop, blend out early into hover-moving or flight. Never lock controls.

## 3. Thruster look (palms and boots) — `thruster_night_flight.png`
The glow is the main visual; the flame is short.

| Part | Look |
|---|---|
| Core | Small disc at the palm or sole, almost pure white, very bright (HDR, so bloom picks it up) |
| Halo | Large soft round glow sprite, 3–5× the disc's size, warm white fading to pale orange at the edge. Always faces the camera. This is the main visual |
| Flame | Short additive cone: white at the base, fading to warm orange; soft edges; length by state (table below) |
| Flicker | Small fast noise in brightness (±10%) and flame length (±15%) |
| Light | One soft light per side (left/right, max 2 total) that lights the nearby armour and ground, brightness from thruster strength |
| Ground | Within ~6 m of the ground, a soft glow spot and a faint dust ring below the boots |
| Vapour | Faint thin trail from the boots only in slow hover; none above cruise |

Flame length by state:
| State | Palm flame | Boot flame |
|---|---|---|
| Static hover | 0.15–0.2 m | 0.3–0.5 m |
| Hover moving | 0.2–0.3 m | 0.5–0.7 m |
| Cruise | 0.4 m | 1.0 m |
| Fast | 0.6 m | 1.6 m |
| Boost | 0.8 m | 2.5–3 m |
| Stop phases 1–2 | 0.8–1.0 m (flare) | 1.2 m |

- Flames always come straight out of the palm or sole, aimed by the thrust layer.
- Boots are about 1.5× stronger than palms.
- Budget: thrusters add at most 10 draw calls and stay inside the triangle budget.
- Keep the thrust-arrow debug view working.

## 4. Checks
- Force each pose with forcePose and compare side by side with its reference image.
- Brake from cruise and from boost in slowMotion; all 3 stop phases are visible and no joint turns red.
- In static hover, the suit never looks frozen for more than ~2 s.
- Physics output still byte-identical with animation on and off.

## 5. Reference images
| File | Shows |
|---|---|
| `reference/poses/pose_hover_static_film.png` | Static hover: upright, arms down and out, palms down, short soft boot flames |
| `reference/poses/pose_stop_sit.png` | Stop phase 2: sitting in the air, knees forward, arms out |
| `reference/poses/pose_stop_knee.png` | Stop phase 3: one knee raised, other leg down, arms out |
| `reference/poses/thruster_night_flight.png` | Thruster look: white-hot cores, big soft halos, short flames, light on the armour |
