# FLIGHT_ANIMATION.md — how the suit's body moves

Goal: every movement of the body looks like it is *causing* the flight. The suit flies with thrusters in its palms and boots, so arms and legs act like rudders and engines, not decoration.

Hard rule: animation is visual only. It READS flight data and never changes physics, collision or camera.

## 1. Core idea: thrust drives the pose
The flight controller already knows the acceleration it wants each frame. The animation turns that into body language:

- **Thrust vector** = desired acceleration + gravity compensation.
- **Boots** always push roughly along the thrust vector (main engine).
- **Palms** point *against* the direction the suit wants to go, like small steering jets. Want to go left? Right palm swings out to push. Want to stop? Both palms swing forward.
- **Flame size** on each thruster = how much that thruster is "working".

This one rule makes hover, steering and braking look physically right without hand-animating every case.

## 2. Signals the animation reads (from the controller, read-only)
| Signal | Use |
|---|---|
| state (Grounded, Takeoff, Hover, Flight, Landing, Impact) | Which base pose |
| speed band (Cruise, Fast, Boost) | Arm sweep, tuck amount |
| velocity in body space | Lean, leg trail |
| acceleration in body space | Thrust vector, palm aim, lag |
| angular velocity (pitch, yaw, roll rates) | Turn arms, head lead, secondary springs |
| steer input, throttle, brake | Anticipation before motion happens |
| manoeuvre + progress 0→1 (roll, reversal, stop) | Scripted manoeuvre poses |
| ground distance + normal | Landing approach, foot placement |

## 3. Layers (applied in this order, every frame)
1. **Base pose** per state, blended by state weights (smooth, tunable blend time).
2. **Speed layer**: arms sweep back as speed rises (≈35° from the body at cruise → 10° at boost); legs close together; head lowers slightly at boost.
3. **Thrust layer**: palms and boots aim from the thrust vector (section 1), using 2-bone IK for arms and legs.
4. **Turn layer**: inside arm extends outward as a rudder, outside arm tucks; head leads into the turn by ~15–25°; torso twists slightly.
5. **Pitch layer**: pulling up → palms push down/forward, legs swing under; diving → arms tight, head down, legs straight.
6. **Secondary motion**: each limb has a small angular spring, so limbs lag behind sudden turns and settle after them (overshoot once, then settle).
7. **Micro-motion**: hover bob, tiny hand corrections, slight boost vibration, slow breathing in idle.

## 4. Base poses
| State | Pose |
|---|---|
| Grounded idle | Upright, arms slightly out, elbows soft, weight shifts slowly |
| Walk / run | Procedural stride, opposite arm swing, feet planted with IK on the ground |
| Takeoff | Anticipation crouch (0.15 s) → explosive extend, arms down, palms down, boots ignite |
| Hover | Legs slightly bent and together, arms down and slightly out, palms down/back, constant small corrections |
| Cruise | Body along the velocity, arms ~35° from the body, palms back, legs together |
| Fast | Arms ~20°, body straighter |
| Boost | Arms tight (~10°), head slightly down, legs locked together, all lights at full |
| Braking / sudden stop | Body swings upright, legs swing forward, both arms forward, palms flare hard |
| Landing approach | Legs forward and bent, palms down and pushing, slowing |
| Landing (hard) | Three-point superhero landing: one knee down, one fist on ground, other arm out; hold ~0.6 s; stand |
| Landing (soft) | Feet touch, knees absorb, straighten |
| Impact | Short flail: impulse into every limb spring, then recover over ~0.5 s |

## 5. Manoeuvres
| Manoeuvre | Body |
|---|---|
| Barrel roll | Arms tuck in at the start, body spins, arms extend at the end |
| 180° reversal | Tuck → somersault-style flip → legs push out → arms open into new direction |
| Loop | Palms push down at the bottom, head looks up and back through the loop |
| Sudden stop | Same as braking, with extra palm flare and a small overshoot |

## 6. Anticipation and follow-through
- Inputs move the body slightly **before** the physics responds (e.g. head and inside arm start the turn on key press).
- After a move ends, limbs overshoot once and settle (springs).
- These two rules are most of what makes motion feel "alive".

## 7. Debug tools (required)
- Panel dropdown to **force any pose** for inspection.
- **Slow motion** toggle (0.25× time scale for animation only).
- **Thrust arrows**: show palm and boot thrust vectors as lines.
- Show active layer weights in the debug readout.

## 8. Tests
- Blend weights always sum to 1.
- All joint quaternions stay normalised over 10,000 random input frames; no NaN.
- Arm and leg IK reach targets within 1 cm when reachable.
- Physics output is byte-identical with animation on and off.
