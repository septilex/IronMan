# Milestone 6 MASTER prompt for Astra — build the suit

## Before you paste
1. Commit Milestone 5.
2. Put the new `SUIT_SHEET.md` in the project root.
3. Create `reference/` in the project root, add `reference/` to `.gitignore`, and save the images with these exact names:

| File | Image |
|---|---|
| `colour_front_full.png` | Red/gold full body, front 3/4 |
| `colour_chest.png` | Red/gold chest and helmet close-up (street) |
| `colour_heroic.png` | Red/gold dark heroic shot |
| `shape_front_34.webp` | Grey render, full body front 3/4 |
| `shape_chest.webp` | Grey render, chest and helmet close-up |
| `shape_helmet.webp` | Grey render, helmet close-up |
| `shape_back_34.webp` | Grey render, full body back 3/4 |
| `shape_back_close.webp` | Grey render, back close-up |
| `shape_back_wire.webp` | Grey render, back with wireframe |

4. Open a NEW Astra chat, High effort, IronMan folder attached. Attach all 9 images if Astra allows attachments.
5. Paste everything below the line.

---

Read `DECISIONS.md`, `AGENTS.md`, `KICKOFF_PROMPT.md` and `SUIT_SHEET.md` fully. Then look at every image in `reference/` (and any attached). Milestones 1–5 are done and committed.

Do **Milestone 6: the suit**. Replace the red capsule's visuals with the most accurate suit you can build in code, matching the reference images. Follow every rule in `AGENTS.md`.

## How to use the references
- `shape_*` images (grey, untextured): the source of truth for **geometry** — silhouette, proportions, plate layout, seam lines, helmet shape, and the position of every glowing light. The wireframe shows where the main plate borders run.
- `colour_*` images: the source of truth for **colour and finish** — which areas are red, gold and grey, and how the glows look.
- `SUIT_SHEET.md`: the written spec. Where an image and the sheet disagree, follow the image and tell me what differed.
- Before building, write me a short **reference analysis** (max 20 lines): what you see in the images for proportions, helmet, chest, back, arms, legs, gold areas and light positions. Then build.

## Hard rules
- **Visual only.** The collision capsule, flight controller, camera and every `tuning.ts` speed value stay exactly as they are. The suit follows the capsule's position and orientation. Don't bump `PHYSICS_VERSION`.
- No downloaded or external models or textures. Build all geometry in code (capsules, lathe, extrude, custom `BufferGeometry`, sculpted vertex offsets). Textures may be generated in code (canvas or TSL). No new dependencies without asking.
- Code in `src/suit/`. Every visual constant (colours, sizes, glow strengths, pose angles, blend speeds) goes in `suitTuning.ts` and a "suit" folder in the lil-gui panel.
- Budget: under 80,000 triangles and under 30 draw calls for the whole suit (merge static parts per material). Show both in the debug readout.
- Neutral names in code (`suit`, `reactor`, `accentLight`), no Marvel names.

## Build in stages. Stop after EACH stage and report.

**Stage A — Body shape**
- Joint hierarchy of `Object3D`s: hips → spine → chest → neck → head; shoulders → upper arms → forearms → hands (simple fingers); thighs → shins → feet.
- Sculpt each part to match the `shape_*` images: big deltoids, sculpted pecs, wide lats, narrow waist, strong thighs, rounded boots. Use smooth organic surfaces, not boxes.
- Helmet exactly per `shape_helmet.webp`: dome, V-shaped forehead line, two top vents, recessed brow with angled eye slits, mouth line, separate chin piece, side slots, ribbed V-shaped neck plates.
- Back per `shape_back_*`: two raised shoulder-blade plates, central spine wedge tapering in a V, stacked V-bands on the lower back.
- Reactor: rounded inverted triangle with a raised rim, mid-chest.
- Total height 1.90 m; feet exactly at the capsule bottom.
- Report: triangle count, draw calls, and what still differs from the shape images.

**Stage B — Seams, materials, colour**
- Seam lines: generate a normal map (and roughness/colour masks) in code that draws the flowing, often doubled, seam lines and plate borders seen in the `shape_*` images. Curves and flow matter more than exact count.
- `MeshPhysicalMaterial`: red (#8E0E12, metallic + clearcoat), gold (#C9A24A, metallic, medium roughness), grey seams (#6B6F75, satin), dark gaps (#1E2226, rough). Gold placement exactly as in the `colour_*` images and section 4 of the sheet. Forearms, shins and boots stay red.
- Environment map with `PMREMGenerator` + `RoomEnvironment` so the metals reflect.
- Emissive parts: eyes, reactor, all accent lights (elongated hexagons in raised borders at every position the images show, front and back), palm repulsors, boot soles. There are NO back thrusters.
- Subtle bloom behind a panel toggle if practical with the current renderer; if not, say so.

**Stage C — Poses and effects**
- Procedural poses for every state in section 9 of the sheet, blended smoothly (tunable blend speed). Walk uses procedural leg and arm swing.
- Landing: three-point superhero landing, held briefly, then stand.
- Thruster flames: additive emissive cones on boot soles and palms, per section 8 (scale with throttle and speed band; palms flare on braking).
- Reactor idle pulse; reactor and accent lights brighten at boost.

**Stage D — Inspection mode**
- Press **T** to toggle a turntable: freeze the suit in an A-pose like the reference renders, orbit the camera slowly, plain dark grey background, so I can compare screenshots side by side with `reference/`.
- Press **G** in turntable mode to toggle grey (untextured) material, to compare directly with the `shape_*` images.

## After each stage
Run `npm run typecheck` and `npm test`. Then stop and tell me in short: what you built, triangle and draw-call counts, and what still differs from the references. Don't commit. Wait for me to say "next stage".
