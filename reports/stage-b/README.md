# Midtown · Stage B additions

Checked on 17 December 2026. Typecheck clean. Vitest: 160 tests passed in 11 files.

## 1. Building coverage per block

Run `node tools/map/block-coverage.mjs` (about 2 s). It rasterises the 2,048 m Midtown square at 1 m. A block is land between the city's roadbed polygons. For each block it measures three things:

- **City:** every footprint in the city's current data. The data was fetched on 17 Dec into `data/raw/midtown/footprint-check.json`, with all feature codes.
- **Accepted:** the footprints the bake keeps.
- **Drawn:** the boxes the game actually renders, decoded from the tile archive.

Outputs: [blocks.csv](coverage/blocks.csv), [blocks.json](coverage/blocks.json) and the map [blocks.png](coverage/blocks.png). In the map, grey is drawn, red is a city footprint that is not drawn, yellow is a built-up block under 35%, and green is park, plaza or water.

There are 260 blocks over 1,500 m², and 188 are built-up interior blocks. Median coverage is 67% in city data and 66% drawn. Across the slice, coverage is 51.2% city and 50.9% drawn, weighted by area.

**No data holes found.** Every footprint in the slice has a Manhattan BIN, and the 16 Dec snapshot holds every current record. These blocks are sparse because they really are open:

| Block | Where | City cover | What it is |
|---|---|---:|---|
| 191 | 5th Ave / 59th | 0% | Grand Army Plaza |
| 30, 33 | Broadway / Columbus, 63rd–65th | 0% | Dante Park and Richard Tucker Square triangles |
| 79 | Broadway / Columbus, 62nd | 25% | Plaza triangle (33% mapped open space) |
| 75 | Columbus–Amsterdam, 60th–62nd | 29% | Fordham Lincoln Center plaza and lawn |
| 39, 2 (slice edge) | Lincoln Center | 26–35% | Lincoln Center plazas |

**Excluded buildings.** The bake drops 11 footprints in the slice:

| What | Effect | Fixable from the footprint data? |
|---|---|---|
| Tower plot 241784 (a 269 m building) | Block 324 drawn 43% vs 74%. The 40 × 40 m tower replaces a 3,217 m² footprint. | By design |
| 570955, 800 5th Ave lot, feature code 5110, height 0 | Block 143 drawn 61% vs 75% | No. Height is missing. |
| 1092638, 711 7th Ave lot, built 2026, height 0 | Block 338 drawn 64% vs 68% | No. Height is not surveyed yet. |
| Bethesda Terrace, the zoo building, two sheds | Inside Central Park, height 0 | No, and the terrace has no roof |
| Two skybridges, one 10 m² placeholder | None | Correctly left out |

Nothing was changed in the bake. The tax-lot data (PLUTO) gives a floor count per lot: 33 floors at 800 5th Ave and 32 at 711 7th Ave. But each lot holds several buildings, so that count cannot be tied to the footprint without a height. Using it would be a guess.

## 2. Tower

- `tuning.tower.height` is now **500 m**. It was a fixed 300 m. It shows in the panel under **tower** and applies at startup. Collision, spawn, survey views and the mesh all follow it. The glass texture now repeats every `surfaces.glassHeight` (300 m) instead of stretching.
- **Tallest neighbour within 500 m:** 425.5 m, BIN 1088817 (432 Park Avenue, 56th–57th), 208 m away. The tower stands 74.5 m (17%) above it. A new test fails if the tower is less than 10% above the tallest box within 500 m. The tallest building within 1 km is 472 m at 986 m, so the tower also clears that.
- **Fins:** the bronze and silver side plates are removed. The four corner blades are now the dark trim metal with the cyan inlay.
- **Deck labels:** the edge plates were upside-down or sideways when seen from the pad, in a small monospace font. They now read upright from the pad. They use a larger sans font, are fitted inside their plates, and the deck texture uses 16× anisotropic filtering.

Pictures: [roof](tower/roof.png) · [tower](tower/tower.png) · [aerial](tower/aerial.png). The survey camera for the roof sits outside the south edge, so the near label appears upside down in that view.

Still bronze: thin bands under the deck flare, the lobby frames and the spine pinstripes. Only the fins were changed.

## 3. Whole-island buildings (Stage B proper)

Shots: [Empire State](shots/WebGPU-esb.png) · [rooftops](shots/WebGPU-rooftops.png) · [downtown and One WTC](shots/WebGPU-downtown.png) · [Midtown canyon](shots/WebGPU-canyon.png) · [uptown](shots/WebGPU-uptown.png) · [WebGL 2 gameplay boot](shots/WebGL-boot.png). Lighting is still the Stage A sun; Stage C replaces it.

- **Data.** `node tools/map/fetch-life.mjs` pulls five NYC Open Data sets into `data/raw/life/`: footprint construction years, PLUTO building classes and floor counts, street centerlines, parks and the 2015 street tree census. `node tools/map/build-style.mjs` bakes 4 bytes per building box (class, year, floor height, seed) into `public/map/styles-*.bin`, plus landmark sites, and records every source in `public/map/ATTRIBUTION.md`. A year is known for 132,710 of 134,278 boxes; a PLUTO class for 121,921.
- **Facades.** Ten classes from building class, year and height: brick walk-up, brownstone, stone, prewar brick, postwar, midcentury, glass, concrete, industrial and civic. Each has its own palette, bay width, window size, cornice and floor height ([tuning.ts](../../src/flight/tuning.ts) `facadeLook`). The shader draws window grids, sills, cornices, corner piers, storefront bands, masonry courses, brick grain and fire escapes. Each building gets its own seed, so neighbours differ. Detail blends out by on-screen floor size, so there is no hard LOD switch.
- **LOD.** Near tiles (streamed) add roof parapets and rooftop clutter. Mid and far tiles use the same walls, vertex for vertex, so the handoff never shifts geometry (test). Far tiles are merged 2 × 2 and hidden per tile by a vertex-stage mask when the near tile is ready. Draw calls at spawn went from about 400 to 145–187.
- **Rooftops.** Instanced water tanks on legs, AC units, vents, lift housings, antennas and roof gardens. They are placed deterministically per building, one draw call per kind, and are not solid.
- **Landmarks.** Handmade tops for the Empire State Building (381 m roof, antenna tip 443.2 m), Chrysler Building (spire 318.9 m, terraced crown) and One World Trade Center (eight-triangle prism, spire 541.3 m). Heights are from the CTBUH Skyscraper Center. The city collision boxes underneath are unchanged.
- **Panel.** `city → facades / props / parapets / landmarks`, each with a switch and a 1–3 quality.
