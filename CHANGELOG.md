# Changelog

One entry per `PHYSICS_VERSION` (see `src/flight/tuning.ts`).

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
