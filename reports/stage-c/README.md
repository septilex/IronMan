# Stage C: sky and light

- `src/world/sky.ts`: physical sky (three SkyMesh) that follows the camera, with its built-in high cloud layer, plus a noise cloud dome with two moving layers at 1.5 km and 2.7 km. Sun or moon DirectionalLight with cascaded shadow maps (CSMShadowNode) that follow the player, a sky-and-ground HemisphereLight, and a PMREM sky environment for glass reflections, rebuilt only when the preset changes. The haze is TSL fog in the sky colour that turns sun-coloured toward the sun and thins with height. Filmic (ACES) tone mapping. Stars and a moon at night.
- Presets in `tuning.ts` → `skyPresets`: golden (default), morning, noon, dusk and night. Pick one under Tuning → sky → time of day, or add `?preset=night` to the URL.
- `src/world/nightLights.ts`: red aviation blinkers on every roof ≥ 150 m across the island and on the three landmark tips, about 30 flashes a minute. Street lights every 32 m along the real street centrelines (NYC Open Data, `public/map/life.json`) within 700 m of the player, alternating kerbs; the lamp heads glow at night.
- Bloom (already in the render pipeline) picks up lamp heads, blinkers and lit windows.
- Every effect has a toggle and a quality slider under Tuning → sky.

Checks: typecheck clean, 163/163 tests, boots with 0 errors on WebGPU and WebGL 2 (264 draws, 2.67 M triangles at the tower including the shadow pass).

Shots in `shots/`: golden-esb, golden-canyon, noon-midtown-shadows, night-esb, night-canyon, webgl-boot.
