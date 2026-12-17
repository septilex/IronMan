# Stage D: trees and life

All of it is visual only. Nothing here is solid, and every part has a toggle and a quality slider under Tuning → life.

- `src/world/greenery.ts`
  - **Parks:** green ground for every park polygon on the island, from NYC Open Data. A canopy pattern makes far parks read as wooded.
  - **Roads:** asphalt ribbons on every street centreline outside the detailed Midtown slice.
  - **Trees:** street trees from the 2015 Street Tree Census, sized from trunk diameter, plus park trees spread through the park polygons. They are one instanced draw within 520 m of the player, with wind sway in the shader.
  - **Seasons:** spring, summer, autumn or winter, under Tuning → life → season, or `?season=autumn` in the URL.
- `src/world/traffic.ts`
  - **Moving cars:** about 420 pooled cars drive on the real centreline lanes near the player. One-way streets run the right way. Cars turn onto connected streets at block ends instead of vanishing. A third of them are yellow taxis. Headlights and tail lights glow at night.
  - **Parked cars:** placed along both kerbs, away from corners.
- `src/world/ambient.ts`
  - **Birds:** flocks circling above the roofs, animated fully on the GPU.
  - **Boats and ferries:** they run on lanes in the Hudson and East River, set from the real shoreline, with fading wakes.
  - **Steam:** puffs rise from street vents.
  - **Flags:** they wave in the cloud wind on some roofs 45 m and taller.
- Sky fixes made along the way:
  - The cloud dome draws first, in its own backdrop group, so it never covers the river.
  - Haze reaches full strength before the camera's far plane, so the city's edge never pops.
  - The river reflects the current sky preset.

Checks:
- Typecheck clean; 163/163 tests pass.
- Boots with 0 errors on WebGPU and WebGL 2: 279 draw calls and 3.2 M triangles at the tower, including the shadow pass. Stage E quality tiers bring this down.

Shots in `shots/`:
- park-trees, autumn-park, street-traffic, night-street, river, uptown-central-park, webgl-boot.
