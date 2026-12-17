# Stage E: speed and quality

- `src/world/quality.ts` with `graphicsTiers` in `tuning.ts`:
  - The four tiers are Low, Medium, High and Ultra. Each one sets every quality slider (facades, props, parapets, landmarks, sky, shadows, clouds, haze, reflections, street lights, blinkers, parks, roads, trees, cars, birds, boats, steam and flags). It also sets shadow distance, tree radius, car count, rooftop clutter radius, bloom and render pixel ratio.
  - **Auto (default):** starts at High on WebGPU and Medium on WebGL 2. After loading, it averages the frame rate over 4 s and steps down one tier at a time while it stays under 55 fps. It never steps back up, so the picture does not pump.
  - Pick a tier under Tuning → graphics → graphics tier, or add `?tier=low` (or medium, high, ultra) to the URL.
- `src/core/warm.ts`: during the loading screen, every material in the scene is compiled with `renderer.compileAsync`. This includes objects hidden at load, such as night lights by day and effects that are switched off, so nothing stalls on first use.
- The sun's shadow distance now follows the tier at runtime. The number of cascades is fixed by the tier active at load.

Measured at the tower in headless Chrome on the Intel UHD iGPU. The counts include the shadow passes. Headless fps means nothing.

| Tier | Draw calls | Triangles |
|---|---:|---:|
| Low | 186 | 1.16 M |
| Medium | 255 | 1.95 M |
| High | 234 | 2.02 M (before trimming trees and cars further) |
| Ultra | 279 | 3.21 M |

Checks: typecheck clean, 165/165 tests (2 new: tier ordering and tier application), boots with 0 errors on WebGPU and WebGL 2 with Auto.

Shots in `shots/`: aerial-low, aerial-ultra, webgpu-boot-auto, webgl-boot-auto.
