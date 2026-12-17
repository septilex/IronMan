<div align="center">

# IronMan · Manhattan Flight Simulator

**Fly an armoured suit over a real, full-scale Manhattan, in your browser.**

Every building from Inwood to the Battery · golden-hour sky · living streets · WebGPU with a WebGL 2 fallback

![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![Three.js](https://img.shields.io/badge/three.js-r187%20WebGPU-000000?logo=three.js&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-dev%20server-646cff?logo=vite&logoColor=white)
![Rapier](https://img.shields.io/badge/Rapier-collision-ff6b35)
![Vitest](https://img.shields.io/badge/tests-165%20passing-2ea44f?logo=vitest&logoColor=white)

![Boosting north over the Upper West Side and Central Park](docs/screenshots/hero-boost-over-central-park.jpg)

</div>

---

## Overview

This is a third-person flight game prototype. You take off from an original launch tower in Midtown and fly anywhere over Manhattan: hover between skyscrapers, run down avenues at street level, or boost across the island at 320 m/s.

The city is built from real NYC Open Data. Every building uses its real footprint and height, and its look comes from its construction year and building class. Street trees come from the city's tree census, traffic follows the real street centrelines, and the parks are the real park polygons. Detailed blocks stream in around you, while the rest of the island stays as hazy silhouettes, so nothing pops in.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/launch-pad.jpg" alt="The suit on launch pad 01"><br><sub><b>Launch pad 01</b>: the start of every flight, 500 m above Midtown.</sub></td>
    <td width="50%"><img src="docs/screenshots/flight-over-upper-west-side.jpg" alt="Hovering above the Upper West Side"><br><sub><b>Free flight</b>: hovering over the Upper West Side, with the Hudson on the left.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/golden-hour-midtown.jpg" alt="Golden hour over Midtown and the Empire State Building"><br><sub><b>Golden hour</b>: the default sky, with warm haze and a handmade Empire State top.</sub></td>
    <td><img src="docs/screenshots/night-skyline.jpg" alt="Midtown at night"><br><sub><b>Night</b>: lit windows, stars and red aviation blinkers on every roof above 150 m.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/street-level-traffic.jpg" alt="Street level with taxis and traffic"><br><sub><b>Street level</b>: taxis and traffic on real lanes, street trees, lamps and steam vents.</sub></td>
    <td><img src="docs/screenshots/central-park-trees.jpg" alt="Trees in Central Park"><br><sub><b>Central Park</b>: tens of thousands of trees swaying in the wind, with a season setting.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/east-river.jpg" alt="The East River waterfront"><br><sub><b>Waterfront</b>: animated water that reflects the sky, with foam along the real shoreline.</sub></td>
    <td><img src="docs/screenshots/night-canyon.jpg" alt="A Midtown street canyon at night"><br><sub><b>Street canyons</b>: Midtown towers at night, with lit windows and glowing tower trim.</sub></td>
  </tr>
</table>

## Features

### Flight
- **Hover and fly models** with separate speed bands: walk, run, hover, fast flight and boost.
- **Cannonball U-turn:** a tight reversal on a single key.
- **Fixed 60 Hz simulation** with smooth render interpolation. Orientation uses quaternions only, and the flight maths is unit-tested.
- **Chase camera** that follows the suit and orbits freely, with boost trails and landing dust.
- **Rapier collision** against every building on the island. You can land on any roof.

### The city
- **About 44,000 real buildings** from NYC footprint data. Each gets a procedural facade (brick, stone, concrete, glass curtain wall or metal panel) based on its year and building class, so no two neighbours match.
- **Rooftop detail:** wooden water tanks, AC units, vents, stair housings, antennas and roof gardens, all instanced.
- **Handmade landmark tops** for the Empire State Building, the Chrysler Building and One World Trade Center, with tip heights from the CTBUH (Council on Tall Buildings and Urban Habitat).
- **An original launch tower** with deck markings, glass and cyan accent lighting.

### Sky and light
- **Physical sky** with sun, moon, stars and two layers of moving clouds.
- **Cascaded sun shadows** near the player, haze tinted by the sky, sky reflections on glass, bloom and filmic tone mapping.
- **Five times of day:** golden hour (default), morning, noon, dusk and night.

### A living city
- Street trees from the 2015 Street Tree Census, plus park trees, with wind sway and four seasons.
- Pooled traffic that drives the real lanes (one-way streets included), plus parked cars along the kerbs.
- Bird flocks, boats and ferries with wakes, steam vents, roof flags and street lights.

### Performance
- **Graphics tiers** Low, Medium, High and Ultra, plus **Auto**. Auto starts from the renderer type and steps down while the frame rate stays under target.
- Merged far-city chunks, instanced props, and near-block streaming in a web worker.
- Every material is compiled behind the loading screen, so effects don't stutter the first time they appear.

## Controls

| Key | Action |
|---|---|
| **W** | Fly forward |
| **A / D** | Turn left / right |
| **S** | U-turn |
| **B** (hold) | Boost |
| **Space** (hold) | Fly up · jump from the ground |
| **Shift** (hold) | Fly down and land · crouch on the ground |
| **Arrows / mouse** | Orbit the camera |
| *release W A S D* | Slow down and hover |
| **Esc** | Pause |

On the ground, W A S D walk, then run.

## Getting started

You need [Node.js](https://nodejs.org/) 20 or newer and a browser with WebGPU (Chrome or Edge 113+). Other browsers use the WebGL 2 fallback automatically.

```bash
git clone https://github.com/septilex/IronMan.git
cd IronMan
npm install
npm run dev
```

Open the address Vite prints, usually http://localhost:5173, and click the page to start.

### Useful URL options

| Option | Effect |
|---|---|
| `?tier=low` / `medium` / `high` / `ultra` | Force a graphics tier (the default is Auto) |
| `?preset=night` | Time of day: `golden`, `morning`, `noon`, `dusk` or `night` |
| `?season=autumn` | Tree colours: `spring`, `summer`, `autumn` or `winter` |
| `?webgl` | Force the WebGL 2 renderer |

Every feel and look constant is also live in the **Tuning** panel (top right).

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the Vite dev server |
| `npm run build` | Typecheck, then build for production |
| `npm run typecheck` | Run the TypeScript strict check |
| `npm test` | Run the Vitest suite (165 tests) |

## Tech stack

- **[three.js](https://threejs.org/) r187**, using the WebGPU renderer and TSL node materials. No React Three Fiber.
- **[Rapier](https://rapier.rs/)** (`@dimforge/rapier3d-compat`) for collision against the whole city.
- **[lil-gui](https://lil-gui.georgealways.com/)** for the live tuning panel.
- **TypeScript (strict)**, **Vite** and **Vitest**.

That's the whole runtime dependency list.

## Project layout

```
src/
  main.ts              bootstrap, renderer, game loop
  core/                fixed-timestep loop, input, warm-up
  flight/              tuning, state machine, controller, manoeuvres, collision
  camera/              chase camera rig
  suit/                procedural suit model, animation and rendering
  world/               island, streaming, facades, landmarks, sky, trees, traffic, quality tiers
  debug/               tuning panel, readouts, survey views
tools/map/             NYC Open Data fetch and bake scripts
public/map/            baked map data and ATTRIBUTION.md
test/                  Vitest suites
```

The design source of truth is [DECISIONS.md](DECISIONS.md). Current limitations are listed in [KNOWN_ISSUES.md](KNOWN_ISSUES.md), and stage-by-stage notes are in [reports/](reports/).

## Data and credits

- Map data: **City of New York via [NYC Open Data](https://opendata.cityofnewyork.us/)**. This covers building footprints, PLUTO, the street centreline, planimetric parks and hydrography, and the 2015 Street Tree Census. Each dataset and query is recorded in [public/map/ATTRIBUTION.md](public/map/ATTRIBUTION.md).
- Landmark heights: [CTBUH Skyscraper Center](https://www.skyscrapercenter.com/).
- All models, textures and the launch tower are original and procedurally generated in code. No third-party art assets are used.

## Disclaimer

This is a personal, non-commercial fan project and technical prototype. It is not affiliated with, endorsed by or connected to Marvel or The Walt Disney Company. Character names and likenesses belong to their respective owners.
