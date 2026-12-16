# Changelog

One entry per `PHYSICS_VERSION` (see `src/flight/tuning.ts`).

## 9 (Keyboard flies, mouse looks)
New control scheme, asked for after playtesting. Any of W, A, S, D flies at Fast, with the same run-up
W + Shift had, and letting go of all four plays the stop. The Cruise band is gone from play. A and D turn and
bank while the camera swings 25 degrees out. S is a U-turn: a wind-up, one full roll while he turns about
over 0.9 s, then a sprung recovery, replacing the old Q reversal. He slows to 45% halfway round to keep it tight.
Space climbs and Shift descends, and the nose finds its own pitch. B is Boost, at the same speed as before.
The mouse no longer steers and the reticle is gone: mouse and arrows both orbit the camera, which returns by
itself. With no mouse pitch there are no loops any more. On the ground W builds from a walk to a run, A and D
turn, Shift crouches. Shift + C's hard drop has no key now. The old drift is kept behind `strafe`, unused.

## 8 (WASD moves, arrows look)
WASD is now the only movement cluster. In Flight, A/D turn and bank instead of holding a roll;
double-tap still barrel rolls, and now also carries him a little that way. The arrow keys no
longer steer: they swing the camera all the way around him, and R returns it. Pitch is mouse,
Space and C, so `lookRate` and `invertPitch` are gone. Levelling now switches off fully at the
hardest mouse pull, which keeps mouse loops straight. Speeds and turn rates are unchanged.

Also in version 8, visual only: a third hover rest appears now and then (every 49 seconds, first
after 14), with one shin folded back, that side's palm open to the front and the other hand a fist. The suit was reproportioned to new front and back references: slimmer upper
arms, thighs and waist, shoulders that slope from the neck, darker crimson metal, paler gold,
silver piping and teal lights. The helmet follows its own close-up reference: deep V on the
forehead, separate eye sockets, split lip and chin, no ear discs, and a plated neck in an open collar.
The torso was then rebuilt as one continuous body measured from the references, so the chest no
longer swells over a pinched waist: stepped belly and lower back folds, angular shoulder blades,
rounder buttocks, legs that run up into the hips, and a wider cheek, lip and jaw. Shoulder plates
now ride up with the arms. Panel lines are cut from a sharper map with shaded valleys.
The back was then traced again, head to heel, from the full-size back reference: helmet edge arched over a
ringed neck, shoulders that taper to a point, one smooth seat plate with hip plates running down the thighs,
arches behind the knees, a calf arch with its pad, and ball-shaped heels. The seat and hip plates now run
level into the thighs with only a cut between them, the seat is nearly flat from the side, and the feet are about half as thick again at the toe.
The hands were rebuilt too: thicker fingers with fuller joints, a deeper palm and thumb base, and one smooth
guard from the wrist over the back of the hand in place of the loose cuff.

## 7 (Running and landing)
Ground and landing only; flying is unchanged. He moves like 300 kg of armour: a slow 1.8 m/s
walk that builds over about 1.6 seconds into a 10.5 m/s sprint, then a 3.4 m skid to stop.
The first try (2.5 and 9 m/s, quick to start) felt too light in playtest. Landing
can be steered and keeps its speed along the ground, so he touches down running. Shift+C in
Hover drops hard. Touching down at 8 m/s or more gives a three-point landing with a 1.2 s
recovery, camera shake and dust; slower descents just bend the knees.

## 6 (Stop feel refinement)
Softened the held-S stop after playtest feedback: the flare now lasts 0.9 seconds,
braking eases in and out, and the smaller 35-degree pitch settles upright before Hover.
This gives momentum more time to bleed away and increases stopping distance.
Later in version 6, saved the playtested Cruise/Fast/Boost targets of 70/160/320 m/s
and scaled acceleration per band to preserve time from rest. Normal tap braking
and steering constants are unchanged.

## 5 (Milestone 5)
Added assisted rolls, a half-turn that reverses travel, and a pitching stop into Hover.
Steep dives gain speed from gravity. Boost adds a brief FOV kick and expanding ring, and
the foot thruster brightens with speed. Existing speed bands and braking rates are unchanged.

## 4 (Milestone 4)
The suit now slides along solid surfaces or bounces and staggers on hard impacts, with
brief camera shake. Slow descents can land automatically on gentle surfaces, and grounded
walking respects walls and roof edges. Free-flight steering and camera follow are unchanged.

## 3 (Milestone 3)
Camera only. Spring follow, velocity tracking, partial roll, speed-based framing and Boost
shake change the sense of speed and turning. The camera pulls in near obstacles. Suit physics
and controls are unchanged.

## 2 (Milestone 2)
First flight controller: hover, flight, speed bands, mouse-aim and arrow steering, auto-bank,
takeoff, and a basic manual landing.

## 1 (Milestone 1)
Skeleton. No flight.
