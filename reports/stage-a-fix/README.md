# Stage A · Park Avenue review

[Compare WebGPU and WebGL 2 with the local photos](index.html) · [Original map](shots/WebGPU-before.png) · [Revised map](shots/WebGPU-map.png) · [Labelled comparison](comparisons/map.jpg)

## What the green area was

The old launch site was 54.11 m outside Central Park. The large green area immediately beyond it was the park’s southern end, including the paths and pond. The source geometry and original map show no circular clearance, rail yard or missing tile there. The underlying island surface was grey. The old bake also treated every open-space record as grass, which incorrectly included Grand Army Plaza and the Park Avenue malls. Without tree models the park still reads as open lawn.

The new bake accepts named park boundaries with a park number, feature code 4980 and Flagship, Community or Neighborhood Park land use. Playgrounds, malls and plazas do not qualify. The two parks contributing grass in this slice are Central Park and Damrosch Park. This is a boundary rule, not a survey of individual lawns. Pavement, water and other mapped surfaces draw over the park base. Unclassified spaces use grey jointed concrete.

Before packing the centimetre coordinates, grass is inset 2 cm to avoid rounding edges into streets. The [audit](audit.json) found zero outside vertices, zero outside centroids and zero boundary crossings in 1,378 baked grass triangles.

## Site and streets

The north-up map spans 2,048 m on each side, centred on the unchanged survey origin. The tower is 136 m east and 542 m south of that origin. It occupies the west side of Park Avenue between East 53rd and East 54th. A comparison of accepted IDs with the earlier tile archive shows only one substitution. Footprint 252644 returned and 241784 made way for the tower. There are 23 other building IDs with box centres within 120 m. The island retains 44,437 data buildings.

The tower's four glass tiers step back beneath a flared roof with unequal crown fins. The launch surface is still 300 m above the ground. A single 40 × 40 m resident collision box approximates the tower. Recesses inside it remain solid and the decorative crown above the deck is non-solid. The map position and replaced plot are configured in `src/flight/tuning.ts`. A different plot requires reviewing the accepted inventory and rebuilding the map.

NYC planimetric roadbeds supply the outlines. Centerline supplies the paths for markings. The audit used the length-weighted median bearing of segments with midpoints inside the square. The 246 avenue segments measured 29.00° clockwise from north and the 359 numbered cross-street segments measured 119.01°. East, Center, West and Terrace Drives appear in the source. No procedural road curves were added. The 29° surface setting orients the paving texture only.

## Verification

- [Typecheck and Vitest](checks.txt) passed with 159 tests in 11 files. Added classification, courtyard, production grass and tower-neighbour checks.
- Production build passed. [The capture log](2026-12-17T07-05-22-692Z.jsonl) records both renderers. The survey lens is independent of the gameplay camera. The comparisons use local reference photos only and are gitignored.
- Reproduce with the pinned snapshots using `npm run build:map`, `npm run build:midtown`, `node tools/map/check-midtown.mjs`, `npm run build` and `node tools/map/stage-a.mjs --open --fix`.
- No timed route was run for this visual fix. Earlier performance measurements belong to their original builds. No flight, suit, controls or gameplay camera changes. Stage B has not started.
