# SUIT_SHEET.md — Mark 50 (private build)

Reference for building the in-game suit (`suit` in code). Private build only; a public release swaps in an original design.
Visual references in `reference/`:
- Colour: `front.png` (full body), `chest.png`, `heroic.png`.
- Shape (untextured grey renders): front 3/4, back 3/4, back close-up, chest close-up, helmet close-up, back wireframe. Use these for geometry, plate layout and light positions; use the colour images for colour.
Where an image and this sheet disagree, follow the image.

## 1. Identity
Muscular, heroic nanotech armour: deep metallic red with gold accents, flowing grey seam lines like muscle fibres, dozens of small glowing blue slits, and a bright white-blue inverted-triangle reactor in the centre of the chest.

## 2. Proportions
| Part | Spec |
|---|---|
| Height | 1.90 m (matches collision capsule) |
| Build | Muscular and heroic: sculpted pecs, big deltoids, wide lats, strong thighs |
| Shoulders | ~0.60 m wide; large rounded deltoid plates |
| Waist | Narrow; strong V from shoulders to waist |
| Head | Helmet slightly larger than a head, smooth dome, narrow jaw; neck visible and fairly thick |
| Hands | Armoured gloves, gold on knuckles and back of hand, round repulsor in each palm |
| Feet | Rounded boots, flat soles, thruster in each sole |

## 3. Colour palette
| Role | Colour | Hex | Finish |
|---|---|---|---|
| Main armour | Deep metallic red | #8E0E12 | Glossy clear-coat over metallic |
| Accents | Gold | #C9A24A | Brushed metal, warm |
| Seam lines | Grey to silver | #6B6F75 | Satin metal |
| Deep gaps | Dark gunmetal | #1E2226 | Rough, low shine |
| Eyes | White-blue | #DFF6FF | Emissive |
| Reactor | White-blue | #BFEFFF core, #5AC8FA rim | Emissive, brightest point |
| Accent slits | Light blue | #9FE3FF | Emissive, dimmer than reactor |
| Thrusters | Warm white → orange | #FFF1D6 core, #FF9A3C edge | Emissive, scales with thrust |

Surface ratio: ~75% red, 15% gold, 10% grey lines and gaps.

## 4. Gold placement
- Faceplate: whole front of helmet face, forehead to chin.
- Collar: two gold pieces at the base of the neck on top of the trapezius, each with a glowing slit.
- Under the chest: a gold panel each side of the ribs below the pecs, each with an elongated hexagonal glowing slit.
- Waist and hips: gold side panels with small glowing lights.
- Thighs: a long gold strip down the front-inner thigh, hip to above the knee.
- Upper arms: thin gold strips on inner/front biceps with small glowing slits.
- Hands: gold on knuckles and back of hand.

Forearms, shins and boots are RED. Everything else red, crossed by grey seam lines.

## 5. Helmet
- Red dome, top and sides; gold faceplate covering the face from forehead to chin.
- Forehead: dome meets faceplate in a V-shaped line dipping to the forehead centre; two small vents on top of the dome.
- Eyes: two narrow angled slits with short tapered ends, glowing white-blue, in a slightly recessed brow.
- Mouth: thin horizontal line, no opening.
- Chin: separate chin piece below the mouth line; narrow sharp jaw.
- Sides: a long vertical slot on each side where the ear would be.
- Neck: ribbed plates in a V pointing down to the collarbones.

## 6. Chest and reactor
- Reactor mid-chest, between the pecs, just below the collarbones.
- Shape: rounded INVERTED TRIANGLE (point down), about palm width, bright white-blue face with a soft glow around it.
- Always on; slow idle pulse, brighter at boost.
- Chest plates broad and smooth like sculpted pecs; gold under-chest panels just below.

## 7. Segmentation and surface
- Seams: grey/silver lines that curve and flow along the muscles like fibres, not straight plate edges. Many are doubled (two parallel lines).
- Abdomen: stacked bands dipping into shallow V/chevron shapes, ribbed like muscle.
- Arms: big rounded deltoid plate → ribbed upper arm with gold strips → layered elbow → red forearm with grey lines ending in a wrist cuff → gloved hand.
- Legs: red thigh with gold front-inner strip → layered knee plates → segmented calf → red shin with grey lines → rounded red boot with an ankle line.
- Back: two large raised shoulder-blade plates; a central spine wedge tapering down in a V to the lower back; lower back has stacked V-shaped bands like the abdomen; smooth glutes below.
- Surface: light worn/scuffed finish on the red (optional, close-ups only).

## 8. Glow points
| Point | Always on | Scales with |
|---|---|---|
| Eyes | Yes | Steady |
| Reactor | Yes | Idle pulse; brighter at boost |
| Front accent slits (collar x2, under chest x2, hips x2, upper arms, thighs) | Yes | Steady, dimmer than reactor; brighten slightly at boost |
| Back accent slits (top of shoulder blades x2, lats x2, above hips x2) | Yes | Same as front |
| Palm repulsors | Hover, braking | Hover thrust; flare on braking |
| Boot thrusters | Takeoff, hover, flight | Throttle and speed band |

All accent slits are elongated hexagons set in a raised border. NO back thrusters on this suit.

## 9. Poses by flight state
| State | Pose |
|---|---|
| Grounded idle | Upright, arms slightly away from the body, slight elbow bend (as in the full-body reference) |
| Walk/run | Natural stride, arm swing |
| Takeoff | Crouch, push up, boots ignite |
| Hover | Legs slightly bent together; arms down and back; palms down/back; thrusters on |
| Cruise | Body near horizontal; arms at sides slightly out; palms back |
| Fast | Arms pulled back along body; legs straight together |
| Boost | Arms tight to body; head slightly down; all accent slits at full |
| Braking/sudden stop | Body pitches upright; arms forward; palms forward and flaring |
| Landing | Three-point superhero landing: one knee down, one fist on ground, other arm out |
| Barrel roll | Hold current pose; whole body rotates |

## 10. Materials
- Metals need an environment map or they look flat grey.
- Red: metallic + clear-coat (sharp highlight over deep colour).
- Gold: high metalness, medium roughness (soft warm highlights).
- Grey seam lines: metallic, satin. Deep gaps: dark, rough.
- Glows: emissive + bloom if available.
- Seam lines can be done with a normal map or thin raised geometry; flowing curves matter more than exact count.

## 11. Accuracy checks (compare with `reference/`)
1. Front 3/4: muscular silhouette, gold faceplate, triangle reactor, gold collar and under-chest panels, gold thigh strips, red forearms and shins.
2. Chest close-up: reactor shape and size, lens-shaped blue slits in the under-chest gold.
3. Side: big deltoids, wide lats, narrow waist.
3b. Back (compare with the grey back renders): shoulder-blade plates, V-shaped spine wedge, six back accent lights, no thrusters.
4. Cruise flight at 20 m: silhouette still reads as the suit.
5. Golden hour: eyes, reactor and accent slits read clearly.
