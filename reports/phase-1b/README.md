# Manhattan 1b | Resident collision

**Collision verified. The 33 ms gameplay gate remains open.** All four measured 1080p Midtown boost passes met the frame target. A separate post-launch rooftop observation reached 104.1 ms. No visual streaming or eviction is active.

[Play from the roof](http://localhost:5173/) · [Repeat the boost route](http://localhost:5173/?collisionRun) · [Live collider view](colliders.jpg) · [Checks](checks.txt) · [Memory measurement](memory.txt)

## What is solid

- All 44,437 accepted building IDs from 1a, checked against their sorted SHA-256 digest. The original tower-site record 252644 remains replaced by the temporary tower.
- 23,818 footprints use multiple oriented boxes. There are 134,277 city boxes, one tower and one ground half-space, for **134,279 static colliders**. The player capsule is separate. Splitting moved the number of occupied 256 m cells from 847 to 866.
- Both consumers read the same centimetre-encoded records and normalized quaternion orientations. The splitter samples the fitted frame in strips no wider than 1.5 m, subtracts holes and merges similar edges within 0.45 m. This is an approximation. Small recesses, narrow passages and curved walls need local review. No street network was added. The camera retains its earlier clearance inventory as requested.
- The loading gate verifies archive SHA-256, lengths, IDs, dimensions, valid Rapier handles and counts. Registration yields after at most 1,024 boxes or a 5 ms work budget. Missing data blocks launch and retries every two seconds. A visual failure retries against the same registered world. Mesh batches contain up to 1,200 boxes, submitted to a small staging target in groups of up to three. Startup also draws the initial and boost materials and waits for WebGPU submission completion.

## Startup, separately measured

The old preview took 4,069.4 ms from navigation to the frame following the first draw. Its longest observed startup callback gap was 2,429.7 ms. Its old combined overlay showed 2,638.4 ms. The reported nine-second stall did not reproduce locally. The comparison used a temporary animation-frame probe on the old preview, on the same laptop and local Vite server. The baseline was one normal launch, without the island collision inventory.

| 1b launch | Map ready from navigation | Max gap through map stage | Ready from navigation | Max startup gap | Sampled peak JS heap |
|---|---:|---:|---:|---:|---:|
| [Boost 1](run1.txt) | 2,209 ms | 59.0 ms | 5,361 ms | 2,132.8 ms | 703.0 MiB |
| [Boost 2](run2.txt) | 2,021 ms | 40.6 ms | 4,951 ms | 2,004.6 ms | 1,081.9 MiB |
| [Boost 3](run3.txt) | 2,059 ms | 45.5 ms | 4,810 ms | 1,829.4 ms | 1,107.7 MiB |
| [Boost 4](run4.txt) | 2,080 ms | 42.5 ms | 4,809 ms | 1,802.4 ms | 719.3 MiB |
| [Normal roof](roof.txt) | 2,045 ms | 54.2 ms | 5,107 ms | 2,090.2 ms | 1,092.2 MiB |
| [Roof repeat](roof2.txt) | 2,057 ms | 37.9 ms | 4,715 ms | 1,800.1 ms | 886.4 MiB |

Total startup increased compared with 1a. Every longest launch pause above was in the unchanged synchronous player-model creation stage. The map stage includes renderer initialization after module evaluation, validation, registration, query indexing, geometry and staging. The one-time Rapier index update took 36.8–51.5 ms in these runs. The frame-gap sampler starts at bootstrap. Navigation time includes earlier page loading. The JS heap samples use browser performance.memory when available and can include previous reloads. They exclude a reliable accounting of total GPU memory. The 1,024 MiB overall memory budget is unverified and several samples already exceed it. A further reduction in the player-model pause would require separate approval to change its initialization.

## Gameplay

Brave, WebGPU, Windows, i5-11400H laptop, 144 Hz display. The machine lists Intel UHD and NVIDIA RTX 3050 Laptop graphics. Active adapter not verified. The repeatable route sets a 1920 × 1080 drawing buffer, starts at (−100, 270, 0) m, and flies 3.2 km along normalized (−0.484, 0, 0.875) at 320 m/s. It supplies boost input to the original controller for 600 fixed ticks. Rendering, effects and chase rig run normally. Browser cache was not cleared. Each text attachment ends with the frozen 600-tick result. The upper live readout can show later deceleration.

| Pass | FPS | Worst frame | Frames over 33 ms | Collision mean / p95 / max, ms per tick |
|---|---:|---:|---:|---:|
| 1 | 143.4 | 20.9 ms | 0 | 0.0812 / 0.2 / 0.5 |
| 2 | 143.4 | 27.8 ms | 0 | 0.1537 / 0.3 / 0.5 |
| 3 | 143.5 | 20.8 ms | 0 | 0.1665 / 0.3 / 0.9 |
| 4, after retry isolation | 143.5 | 14.5 ms | 0 | 0.1035 / 0.2 / 0.7 |

A preliminary 1919 × 1079 run before GPU warmup reached 534.6 ms with two intervals over 33 ms and a maximum collision time of 0.5 ms. The four full-resolution runs above include warmup. An independent windowed rooftop session after the gate opened still showed 104.1 ms. A fullscreen repeat showed 13.9 ms. The cause is unresolved. Capture a browser main-thread and GPU trace on a repeat before attributing that spike to rendering, garbage collection or Rapier. The boost route covers above-roof travel. Contact and tunnelling are exercised separately in tests.

Rapier is query-only. There is no world.step call. Timings include the controller's landing probe, swept movement, response and capsule placement, with the existing JS wrappers. Browser timing precision is coarse at this scale. An isolated 6,000-tick Node run averaged 0.0075 ms with a 0.0133 ms p95 and a 3.20 ms maximum. Node does not render. No sustained Rapier bottleneck was observed on this route.

## Collision memory

Run `node --expose-gc tools/map/measure.mjs` in a fresh process. The script loads the actual project modules, initializes Rapier, frees an empty world, collects garbage, registers the full inventory, collects again and compares samples. The fixture is already loaded at baseline. The isolated measurement observes WASM memory capacity directly.

| Increment | MiB |
|---|---:|
| Rapier WASM linear memory capacity | 100.38 |
| Retained JS heap change | 28.22 |
| Array buffers including handle table | 1.02 |
| Combined incremental capacity and heap | **129.62** |
| Process RSS change, separate measure | 173.21 |

This is a process-specific allocation measurement. WASM capacity includes allocator slack. RSS also includes unrelated runtime pages. The game overlay separately reports the 1.02 MiB handle array, 69.4 MiB of map geometry buffers and JS heap. Debug lines are generated on demand from registered colliders and add their own cost. If memory or index construction becomes limiting, simplify redundant adjacent strips with street-clearance regression checks or evaluate a prebuilt static index. Keep every accepted ID resident.

## Verification

`npm run typecheck` passed. `npm test` passed 131 tests across eight files. Coverage includes full inventory and handle checks, rendered corners within 2 mm of Rapier boxes, 5 cm rotated walls at positive and negative tile seams, impact at boost, tower and real roof touchdown, missing records, incorrect IDs, hidden and disposed meshes, failed visual upload, and courtyard and street-recess fixtures.

Stop here for playtesting. Streaming remains deferred.
