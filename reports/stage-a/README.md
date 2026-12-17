# Midtown · Stage A

**Visual slice implemented. The 33 ms worst-frame budget was missed.** The [comparison gallery](index.html) shows seven views beside the reference photographs. The two pre-existing issues in [the 1c report](../phase-1c/README.md) remain OPEN. No 1c benchmark suite was repeated.

## One valid pass on 17 December 2026

[Raw route record](route.json) · [Capture log](2026-12-17T06-41-33-443Z.jsonl) · [Check results](checks.txt)

The browser identified itself as Chromium 159 on Windows. WebGPU rendered at 1920 × 1080 and pixel ratio 1. Windows reported a 144 Hz display after the pass. The active GPU adapter was not identified. The test used the default effects, the script's real 60 Hz sweep queries, player rendering and 320 m/s route. The 46,021.85 m route went from the tower through Midtown to the Battery, north past Inwood and back. The worker simulates a 50 ms delay plus the packed bytes at 50 Mbit/s per tile. The app uses the resident building archive. There was no external network throttling.

The screen wake lock was granted. One attempt finished in focus, with no hidden document and no gap above 1,000 ms. The test page marks a gap above 1,000 ms as a system suspend. It retries after focus loss, a hidden document or a suspend. Zero retries were needed. No foreground gameplay samples were trimmed. There were 20,592 measured intervals and zero sweep deviations.

| Measure | Result | Desktop target | Verdict |
|---|---:|---:|---|
| Mean FPS | 143.16 | ≥60 | Pass |
| p99 frame | 7.1 ms | Informational | — |
| Worst frame | 222.2 ms | ≤33 ms | **Fail** |
| Frames over 33 ms | 5 | 0 | **Fail** |
| Near tile time p95 | 81.2 ms | ≤500 ms | Pass |
| Closest near handoff | 787.5 m | ≥256 m | Pass |
| Peak draw calls | 405 | ≤500 | Pass |
| Peak triangles | 960,648 | ≤2,000,000 | Pass |
| Peak JS heap | 385.09 MiB | <700 MiB | Pass |
| Peak tracked heap + GPU | 682.59 MiB | ≤1,024 MiB | Pass for tracked resources |

1,038 near handoffs, zero holes, zero late frames and zero failed jobs. The renderer estimated 300.53 MiB peak GPU allocation. Tracked memory uses the largest same-frame sum. Browser heap samples do not cover all worker, driver or native memory. Map ready at 2,606 ms. The loading screen finished at 4,884 ms with a peak JS sample of 270.3 MiB and a longest startup gap of 388.8 ms during GPU completion. These are separate from gameplay.

## The five slow intervals

All times below are in ms. The frame interval uses animation timestamps. The callback gap uses the time the browser actually began each callback. Draw and streaming are included in the preceding JS callback. Pending is the number of outstanding GPU completion notifications. Last fence is the most recent completed notification's latency, not a hardware timer for this exact frame.

| Frame | Interval | Callback gap | Prior JS | Draw | Stream | Attach | Query | Heap Δ MiB | Pending | Last fence |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 34.6 | 33.8 | 31.1 | 7.2 | 0.1 | 0.0 | 0.0 | 0.0 | 1 | 0.0 |
| 4 | 222.2 | 221.9 | 7.5 | 6.8 | 0.3 | 0.0 | 0.2 | 2.2 | 3 | 30.4 |
| 105 | 194.5 | 7.2 | 6.4 | 5.5 | 0.5 | 0.5 | 0.0 | 0.0 | 2 | 6.7 |
| 14055 | 34.7 | 5.5 | 4.1 | 3.0 | 0.0 | 0.0 | 0.3 | 0.0 | 1 | 44.5 |
| 14129 | 34.6 | 38.8 | 2.4 | 2.1 | 0.0 | 0.0 | 0.0 | 0.0 | 3 | 45.4 |

- Frame 1 followed a 31.1 ms first gameplay callback. This accounts for most of the delay. Only 7.2 ms was in draw, and the remaining callback work was not broken down further.
- Frame 4 had a 221.9 ms gap between actual callback starts after only 7.5 ms in the game. Three queue notifications were pending. There was no upload and the sampled heap increased. Browser or GPU scheduling is plausible. The trace cannot determine what held the next callback.
- Frame 105 had a 194.5 ms animation timestamp jump but just 7.2 ms between callback starts. The one 43,200-byte tile submission took 0.5 ms on the CPU. The divergence points to frame delivery timing. It does not establish a 194.5 ms tile build.
- Frames 14,055 and 14,129 had short game callbacks, no tile uploads and recent GPU completion delays of 44.5 and 45.4 ms. The first shows a timestamp jump. The second shows an actual scheduling gap. Both are consistent with delayed presentation, with no direct compositor trace to establish the cause.

No overrun showed a heap decrease over 1 MiB, a collider batch or a 33 ms CPU submission. The evidence does not support attributing these intervals to garbage collection, collision or an individual mesh upload. A synchronized CPU, GPU and compositor trace would be required to narrow the remaining causes. The valid pass was retained as requested.

## What to inspect

Open [the comparison gallery](index.html) locally. Each game image links to the full-size PNG. Switch between WebGPU and WebGL 2 for the same framing. The views are survey renders with an independent lens and all local ground details visible. The flight camera, player and HUD are absent from these images. The actual timed pass includes the player, effects, HUD and streaming.

| Survey | WebGPU | WebGL 2 | Paired reference |
|---|---|---|---|
| Roof and launch pad | [1920 × 1080](shots/WebGPU-roof.png) | [1920 × 1080](shots/WebGL-roof.png) | rooftop_01 |
| Fifth Avenue · low pass | [1920 × 1080](shots/WebGPU-street.png) | [1920 × 1080](shots/WebGL-street.png) | street_01 |
| Intersection · 200 m | [1920 × 1080](shots/WebGPU-midtown.png) | [1920 × 1080](shots/WebGL-midtown.png) | aerial_03 |
| Midtown · 500 m | [1920 × 1080](shots/WebGPU-aerial.png) | [1920 × 1080](shots/WebGL-aerial.png) | aerial_04 |
| Tower and glass | [1920 × 1080](shots/WebGPU-tower.png) | [1920 × 1080](shots/WebGL-tower.png) | facade-stone_01 |
| East River | [1920 × 1080](shots/WebGPU-river.png) | [1920 × 1080](shots/WebGL-river.png) | water_02 |
| Park and paths | [1920 × 1080](shots/WebGPU-park.png) | [1920 × 1080](shots/WebGL-park.png) | park_01 |

## Reference review

I opened the index, reviewed the 14 top picks first, then the other ten photographs. The street photos show long, straight avenues under tall walls of masonry, narrow side streets, worn pale stripe edges, dark patched asphalt and concrete sidewalks divided into panels. The intersection in aerial_03 shows multiple lanes and paint stopping before the pedestrian bars. Narrow downtown cobbles in street_02 are not a model for the main Midtown avenues.

Brick ranges from rust and ochre to brown, with pale stone bands and heavier carved cornices. Black iron fire escapes and dark storefronts break up repeated windows. Cooler glass towers reflect large blocks of sky. Roofs mix dark tar with pale gravel or membrane surfaces, narrow parapets, vents, small mechanical housings, tanks and occasional steam. The tower and pad are original. There is no reference for an exact launch pad.

The Hudson image shows slate-blue water and a bright turbulent wake. The East River looks greener under clear blue sky. Reflections lighten toward the horizon. In the aerial views distant buildings lose contrast under a pale blue-grey veil. At dusk the sky shifts toward peach with layered pink-grey clouds. Park foliage reads as connected masses of olive, dark green and warmer sunlit crowns around paths and water.

For later work, close oblique views of glass curtain walls and a close water tank with its supports would help Stage B. Street-level night photos would help Stage C. The supplied set does not resolve these details. The 24 JPGs, ZIP and derived comparison sheets are ignored. No reference pixels are used for game textures.

## Scope and data

- The surface archive spans 64 cells of 256 m each, from −1,024 m to +1,024 m on each axis around the original Midtown origin. Seven [NYC Open Data queries](../../public/map/ATTRIBUTION.md) were recorded on 17 December 2026 UTC. Reproduce with `npm run fetch:midtown` then `npm run build:midtown`. Use the pinned snapshot to reproduce the exact hash. A fresh download can reflect city updates.
- Roadbed, sidewalk, median, plaza, open space and hydrography polygons use the footprint projection. Triangles retain holes and clip to tile boundaries. Curbs follow sidewalk edges. Centerline contributes 988 source rows and 854 usable ground-level line parts with width data. Widths and lane counts drive approximate markings. The city datasets do not provide a complete surveyed layer of individual manhole covers or paint here. Positions, wear, stop bars and zebra spacing are derived. Paint is clipped to roadbeds. Park cover is generalized.
- Ground meshes are batched by material and sector and stay resident for this slice. Individual cover meshes follow the corresponding building handoff where one exists. Base ground stays visible when near jobs are late. Island-wide expansion would require streaming additional ground sectors. The fade from existing atmospheric fog applies to the surrounding grey skyline. The square boundary remains visible from altitude.
- The tower uses the existing configurable position and 40 × 40 m, 300 m high box. The glass pattern, metal ribs, asymmetrical fins, inset markings and light strips are generated locally. The deck, curb detail and fins add no colliders. The existing box can be slightly wider than the glass. Decorative tower blades above the deck are pass-through. The rivers use animated slope fields, a reflected sky gradient and shoreline foam. There are no dynamic building reflections. Facades on other buildings, trees, traffic and time of day are outside Stage A.
- In the tuning panel expand **midtown**. Each feature exposes an enabled switch and a 1–3 quality setting. The animation loop reuses meshes, texture buffers and shader uniforms. Offline map settings and surface parameters are grouped in `src/flight/tuning.ts`. The tower position is read at startup.

## Validation

[Typecheck and Vitest output](checks.txt) covers all 148 previous cases and seven new ones. The new tests cover projection and width conversion, malformed and grade-separated records, courtyard holes, four-tile clipping, junction paint, road boundaries, production archive coverage and corrupt ranges. The production Vite build completed with its large-bundle warning. No packages were added.

For a fresh validation session build the project, then run `node tools/map/stage-a.mjs --open --run`. The loopback server captures seven survey views on each backend, waits for focus and starts a single pass. Invalid attempts are logged and retried in the foreground. Startup time is kept separate. The recording server does not serve reference photos.
