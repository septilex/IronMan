# ANIMATION_FIXES.md — fixes after Step 1 playtest

Read together with FLIGHT_ANIMATION.md. Where they differ, this file wins.
Pose references: `reference/poses/` (see section 6). Bug screenshots: `reference/bugs/`.

## 1. Joint limits (fixes the impossible arm rotation)
Problem: when braking, the arms twist into angles a human arm can't reach. Joints have no limits.

Fix: after ALL layers run, clamp every joint to human limits using swing–twist decomposition (split each joint rotation into swing and twist, clamp both, recombine). Limits are relative to the rest pose, in degrees; all go in `suitTuning.ts`.

| Joint | Allowed |
|---|---|
| Shoulder | Forward raise 0–170, backward 0–50, sideways out 0–160, across body 0–40, twist ±70 |
| Elbow | Hinge only: bend 0–145. No backward bend, no twist |
| Forearm/wrist | Twist ±80 (forearm), bend up/down ±70, side to side ±25 |
| Spine (total) | Bend forward 0–45, back 0–25, side ±25, twist ±35 |
| Neck/head | Turn ±70, up/down ±45, tilt ±30 |
| Hip | Forward 0–120, backward 0–30, out 0–45, in 0–20, twist ±35 |
| Knee | Hinge only: bend 0–150. No backward bend, no twist |
| Ankle | Up 0–20, down 0–45, side ±15 |

- IK must use pole targets: elbows point down/back, knees point forward. Never let an elbow or knee flip.
- Add a test: 10,000 random input frames, every joint always inside its limits.
- Debug: a panel toggle that colours any joint red when it hits a limit.

## 2. Camera (too far in flight)
Problem: in flight and boost the suit becomes a tiny dot and you can't see its back.

| Setting | Hover | Cruise | Fast | Boost |
|---|---|---|---|---|
| Distance behind | 5.5 m | 6.5 m | 7.5 m | 8.5 m |
| Height above the flight line | 1.2 m | 1.8 m | 2.0 m | 2.2 m |
| FOV | 60° | 66° | 72° | 76° |

- Target framing: the suit fills about 18% of the screen height at cruise and no less than 12% at boost. You should always see the back, shoulders and the top of the helmet.
- Look at a point slightly ahead of the suit (~3 m along the velocity), so the suit sits just below the centre of the screen.
- Distance changes smoothly with speed (the existing spring), never jumps.
- Keep all existing camera features (anti-clip, roll handling, shake). Values go in the panel.

## 3. Pose library (replaces section 4 of FLIGHT_ANIMATION.md)
General rule for every pose: no perfectly symmetric, perfectly straight limbs. Elbows and knees always slightly bent (5–15°), fingers relaxed and curled, left and right sides slightly different, head never perfectly straight.

### Ground
| Pose | Description |
|---|---|
| Idle rest | Weight on one leg, other knee relaxed; arms hang at the sides, elbows soft, hands relaxed and half curled; slow breathing in chest and shoulders; every 6–10 s a small look around or hand flex |
| Walk | Heavy, confident stride; arms swing opposite to legs; slight torso sway |
| Run | Armoured sprint: torso leans forward 10–15°, strong arm drive with elbows bent ~90°, hands half fisted, knees lift high, heavy foot strikes |
| Sudden stop from run | 0.5 s skid: torso leans back 15–20°, front foot plants and slides 1–2 m, both knees bend, arms swing forward and out for balance, then settle to idle |
| Turn on the spot | Step-turn: plant one foot, rotate, step with the other |
| Jump | Crouch 0.15 s → push off → knees tuck slightly in the air → land with knees absorbing |
| Run to takeoff | Sprint → leap → boots ignite mid-air → body tilts forward into flight |

### Hover (from `pose_hover_relaxed` and `pose_hover_moving`)
| Pose | Description |
|---|---|
| Relaxed hover | Body upright; arms down and 15–25° out from the body, elbows slightly bent, palms facing down beside the hips; legs straight and together, toes pointing slightly down; chest slightly forward, head slightly down |
| Hover moving | Lean into the direction of movement up to 15°; one knee lifts 20–40° (alternate sides on direction change); palms angle down and backwards; body loose and uneven |
| Hover rise | Arms push further down, palms flare |
| Hover sink | Arms rise slightly, knees bend |
| Hover idle variation | Every 5–8 s: a small look around, a hand flex, or a small shift of the legs |

### Flight (from `pose_cruise_flight`)
| Pose | Description |
|---|---|
| Cruise | Body flat along the velocity; arms out to the sides and swept back 40–60° from the body, elbows slightly bent, palms facing back and slightly down; legs together behind; head up looking forward |
| Fast | Arms swept further back (~25° from the body) |
| Boost | Arms close to the sides (~10°), palms back, head slightly down, legs locked together |
| Climb | Palms push down, legs trail lower |
| Dive | Arms tight, head down |
| Banked turn | Inside arm extends out further as a rudder, outside arm tucks; head leads the turn |

### Transitions
| Transition | Description |
|---|---|
| Hover → flight | Lean forward, one knee bends then straightens, arms sweep back into the cruise pose over ~0.6 s |
| Braking (flight → hover) | Over ~0.6 s: body pitches up to vertical; legs swing forward; arms come forward and down with palms facing forward-down, elbows slightly bent — shoulders and elbows stay inside the joint limits, palms never twist backwards; palms flare |
| Landing approach | Legs forward and bent, palms down and pushing |
| Soft landing | Feet touch, knees absorb, straighten into idle rest |
| Hard landing | Three-point landing: one knee down, one fist on the ground, other arm out; hold ~0.6 s; stand into idle rest |

## 4. Order of work
Do these before continuing with FLIGHT_ANIMATION.md Step 2:
1. Joint limits + pole targets + limit test + red-joint debug toggle.
2. Camera framing.
3. Rebuild all poses from section 3 (ground poses that need a gait cycle may use a simple placeholder until Step 5, but idle rest must be done now).
4. Then continue Steps 2–5 of FLIGHT_ANIMATION.md, with Step 5 now covering everything in section 3 "Ground".

## 5. Checks before saying a step is done
- Compare each pose with its reference image in `reference/poses/` using forcePose + turntable (T).
- No joint turns red in normal flying, braking, landing or running.
- Physics output still byte-identical with animation on and off.

## 6. Reference images
| File | Shows |
|---|---|
| `reference/poses/pose_cruise_flight.webp` | Cruise flight from above: arms out and back, palms thrusting back |
| `reference/poses/pose_hover_relaxed.webp` | Relaxed vertical hover: arms down, palms down by the hips, legs together |
| `reference/poses/pose_hover_moving.webp` | Moving hover: slight forward lean, one knee lifted, palms pushing down/back |
| `reference/bugs/bug_hover_stiff.png` | Current hover: stiff T-pose look (wrong) |
| `reference/bugs/bug_brake_far_camera.png` | Current braking: arms twisted, camera far (wrong) |
