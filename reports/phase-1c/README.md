# Manhattan 1c performance report

## Accepted with known open issues

- **OPEN** — Unexplained stall of about 105 ms that coincided with a 91.5 MiB heap drop (possible garbage collection).
- **OPEN** — The old 69.5 ms and 34.7 ms spikes, never traced.

## Verdict on December 17

**Fail. Stage A remains on hold.** Typecheck, the production build and [all 148 tests](checks.txt) passed. All five reloads stayed below 700 MiB. The route did not deliver three valid passes at 33 ms. Windows Modern Standby interrupted passes 1 and 2. The browser reported a visibility change in pass 3. Each run also had intervals over budget apart from its largest gap. None qualifies for a clean performance sign-off. [All 23 slow frames](frames.md) and [raw measurements](2026-12-17T06-08-27-506Z/samples.json) are preserved.

### Three 320 m/s runs at 1920 × 1080

These raw averages and maxima include the interruptions. GPU is the renderer's resource estimate. Tracked peak is the largest same-frame heap plus GPU sum. It excludes unmeasured worker or driver allocations. Units for memory are MiB.

| Pass | Mean FPS | Worst ms | p99 ms | Over 33 | JS peak | GPU peak | Tracked peak | Status |
|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 1 | 58.65 | 1225.0 | 18.0 | 4 | 323.8 | 230.6 | 551.2 | Standby |
| 2 | 23.92 | 214046.6 | 18.0 | 14 | 284.1 | 230.6 | 512.1 | Standby |
| 3 | 57.03 | 7432.5 | 17.2 | 5 | 269.1 | 230.6 | 497.1 | Hidden |
| Budget | ≥60 | ≤33 | — | 0 | <700 | — | ≤1,024 | All three required |

| Pass | Intervals | Hand-offs | Tile p95 ms | Nearest hand-off m | Draw calls | Triangles | Holes | Late | Failed |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 8568 | 1038 | 107.4 | 785.96 | 331 | 571854 | 0 | 0 | 0 |
| 2 | 8569 | 1038 | 111.5 | 787.31 | 330 | 571764 | 0 | 0 | 0 |
| 3 | 8614 | 1039 | 107.4 | 786.55 | 332 | 580850 | 0 | 0 | 0 |
| Budget | — | — | ≤500 | ≥256 | ≤500 | ≤2,000,000 | 0 | 0 | 0 |

All three covered 46,021.85 m. There were zero sweep deviations. Frame timing and average FPS missed their gates. Streaming coverage, tile latency, draw calls, triangles and tracked memory met their numeric limits in these samples. Collision batches finish before gameplay. No overrun spent over 33 ms in collision queries. Four of 23 overruns included a near upload. The longest observed single attach took 14.5 ms, so limiting submissions to one cannot guarantee a 2 ms stage.

### Startup measured separately

| Pass | Ready ms | Largest gap ms | Stage | Peak JS MiB | Map ready ms | Map gap ms |
|---:|---:|---:|---|---:|---:|---:|
| 1 | 6487 | 298.0 | Effects | 293.5 | 4121 | 86.4 |
| 2 | 6419 | 286.7 | First render | 215.7 | 4401 | 85.2 |
| 3 | 8802 | 367.6 | Player model | 213.7 | 6459 | 283.9 |

The original 69.5 and 34.7 ms gaps cannot be assigned a definitive cause from the old recordings. The new measurements show both OS interruptions and independent slow submissions. The temporary wake lock for future tests addresses the standby risk only. The remaining work is a clean awake run with browser tracing and targeted work on draw stalls, heap churn and occasional large attach times.

## December 17 retest protocol

This is the working tree based on `020aa24`. Windows reported 1920 × 1080 at **60 Hz** on the i5-11400H laptop during setup, compared with 144 Hz for the earlier baseline. The browser identified itself as Chromium 159. The backend was WebGPU. GPU model selection is unverified. At 60 Hz a missed refresh can take 33.3 ms. The limit remains **33.0 ms**. All foreground intervals count, including the first two consecutive callbacks after launch. The launch gate covers world and player creation, initial nearby tiles, materials and a GPU queue barrier. No extra frames were trimmed. A tab visibility change invalidates a route.

Run `npm run build`, then `node tools/map/benchmark.mjs`. Open [the loopback benchmark](http://127.0.0.1:4197/) once and keep the page visible. The server adds a recorder to the production page and writes [timestamped samples](2026-12-17T06-08-27-506Z/samples.json) to a new directory on each invocation. The page takes an initial rooftop sample, calls `location.reload()` five times in the same tab, then starts `?route=1` through `?route=3`. Game and route settings stay at their defaults. The recorder uses the browser's existing cache policy. No forced garbage collection, display overrides or artificial FPS caps.

### Heap on five reloads

The first navigation took 13,896 ms. Its largest startup gap was 1,092.6 ms during city upload. Its on-roof peak was 215.8 MiB. It is excluded from the five reloads below. Each foreground trial ran for at least six seconds on the roof. Peak includes loading and gameplay. End is the final rooftop reading before the next navigation. All heap figures are in MiB.

| Reload | Ready in ms | Startup peak | At launch | Roof peak | End | Combined peak |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | 6402 | 268.1 | 203.5 | 210.5 | 205.2 | 268.1 |
| 2 | 5964 | 245.8 | 206.8 | 213.8 | 210.1 | 245.8 |
| 3 | 5926 | 229.7 | 211.4 | 214.6 | 214.6 | 229.7 |
| 4 | 6060 | 268.3 | 264.0 | 272.4 | 266.8 | 272.4 |
| 5 | 6259 | 236.7 | 231.6 | 240.7 | 240.7 | 240.7 |

**Pass for the sampled reloads.** Peak was 272.4 MiB against the 700 MiB target. End readings rose through reload four, then fell by 26.1 MiB. The fifth ended 35.4 MiB above the first. This series does not establish a permanent plateau or rule out a slower leak. Browser `performance.memory` sampling may miss transients, can include other same-process documents, and cannot isolate all worker, native or GPU memory. The 16 December trials also include a [714.1 MiB reading](before-cleanup.txt) and [776.9 MiB on transition](reload1.txt). Those older trials had different conditions.

Final page teardown already stops rendering, terminates the tile worker, frees Rapier, detaches geometry, texture and map arrays, and disposes renderer resources. A page retained by the browser back-forward cache keeps its live state. The validated [isolated collision probe](rapier.json) measured 129.62 MiB incremental capacity and heap. The [texture probe](textures.json) observed 319.81 MiB peak allocation delta in a separate Node process and 108 MiB transferred with matching content hashes. These isolated figures are not additive browser heap measurements.

### What changed

- The two timeout failures occurred during full procedural model construction. Both suit tests and the camera projection test now have 15 s each. Their assertions and fixtures are unchanged. [Validation log](checks.txt).
- The streamer rejects out-of-range inactive cells before computing priorities. Tile transforms are static. One near mesh can upload per frame. Time to contact, prefetch and retention use the existing distances. HUD text is formatted at most ten times per second, while FPS and worst-frame sampling still count every frame.
- The route records the preceding callback, query, stream update, upload, draw submission, heap change, outstanding queue callbacks and most recent GPU fence latency. Counters cover every overrun. To fit the local beacon size limit the first 48 detailed overruns plus the worst are retained per pass. Queue latency includes notification scheduling. A heap drop alone does not establish the length of a GC pause. No flight, suit, camera or control logic changed.

## Earlier runs and cause investigation

The [original data](runs.json) contains 61,334 frames, with one overrun in each of the first two passes. The three means were 141.53, 142.30 and 142.59 FPS. Worst intervals were 69.5, 34.7 and 20.9 ms. These are historical values only.

| Original interval | Evidence and limits |
|---|---|
| 69.5 ms at 37.33 m | The live readout showed 9.6 ms of preceding callback time and a 17.7 MiB heap drop. Heap reclamation is plausible. The route reached tick 7 after this gap, so it began after tick 2 or 3. The first newly eligible tile in the replay enters at tick 3. The worker's simulated delay alone is at least 50 ms. A newly requested in-flight tile upload is therefore unlikely to have initiated the gap. |
| 34.7 ms at 14,341.33 m | The preceding callback read 6.4 ms with no sampled heap drop. Four tiles entered eligibility around ticks 2678–2682 and one exited at 2683. A handoff around ticks 2686–2687 is plausible. There is no record tying a particular GPU submission, GC event or scheduling delay to this interval. |

The callback and heap readings above were observed on the live HUD in the original session. The archived summary only retained pass totals and maxima. Both historical gaps remain **unattributed** beyond these bounds. Collider creation had finished before either run. Maximum measured main-thread attach times were 2.5 and 2.4 ms, and maximum query samples were 3.8 and 1.2 ms. Neither measurement accounts for the full gap. The [eligibility replay](eligibility.txt) uses [the route and planner](../../tools/map/replay-hitches.mjs) at each fixed tick. Render interpolation, 16 m replanning cadence and actual worker completion times can change exact scheduling. A synchronized browser trace is required to distinguish GPU work, GC and OS scheduling conclusively.

## Route controls and original test settings

Run `npm run build`, then `./node_modules/.bin/vite preview --host localhost`. Open `/?route=1` on the preview origin and keep the tab in the foreground. Passes two and three use fresh page loads in the same tab. The last page displays the JSON saved in session storage under `island.route.v1`. A hidden pass is flagged and automatic advancement stops. For manual testing use `/`. In **Near tiles**, **slow** adds 1,800 ms to replies and **failed** returns a failure for every requested tile. Both reset near meshes so the effect is immediate. Choose **normal** to recover.

- Measured on 16 December 2026 on Windows 11 Home, Core i5-11400H, 8 GB installed RAM, 144 Hz, Brave executable 159.1.101.63, WebGPU. The laptop lists Intel UHD and NVIDIA RTX 3050 Laptop graphics. Active adapter unverified. Production Vite bundle, local preview, pixel ratio 1, 1920 × 1080 drawing buffer, antialiasing on, default effects and HUD. Working tree based on `714176e`, uncommitted. Archive SHA-256 `dd05671a0ba3c1569cf6431327a42b4feee868201b9b3024ef258082f601c5a8`.
- The route follows a 46.02 km arc-length spline from the tower across Midtown to the Battery, north past Inwood and back. It dives over the water and reverses at both tips. The scripted position advances 320 m per simulated second at 60 Hz. The harness runs real landing probes and capsule sweeps, animation, effects and the chase rig. It follows the prescribed trajectory even on contact. Contact counts measure deviations between the sweep and prescribed position. This is a streaming stress test. Manual controls and the flight integrator remain available in ordinary play.
- Three consecutive launches per the 1c request, with browser caches left in place. These are not separate cold and warm suites. The real tile source is the validated resident archive. For the harness each worker job adds a simulated 50 ms plus its packed bytes at 50 Mbit/s. Parallel jobs have independent timers. No shared network throttling or external CDN was measured.
- FPS uses rendered intervals per elapsed second. Worst is the largest foreground animation-frame interval, including outliers. Counters reset once per frame before staging and scene rendering. Tile timing includes queue, delay, worker preparation, delivery and GPU acknowledgement. Minimum horizontal distance is measured to the tile bounds at handoff using the most recent player position. Already prewarmed start tiles are excluded. Holes count live tiles lacking either visible representation. This checks mesh visibility flags. It cannot detect pixel-level rendering defects.

## Resident geometry and collision

The validated 24-byte records serve all three consumers. Far meshes use eight shared corners per building box, indexed faces and flat shading. The [1b baseline](../phase-1b/README.md) used twenty vertices with normals. Resident map geometry dropped from 69.4 to 20.2 MiB. A worker gets just the requested record range, adds a second grey section to the sides and transfers the finished typed arrays back. There is no second full-island worker copy. The tower, water and shoreline stay resident. The debug collider lines are optional and were off during the runs.

The [pair audit](../../tools/map/audit-solids.mjs) compares same-ID rectangles in their packed orientation. Of 543,674 pairs, zero passed containment or exact alignment and overlap for a rectangular union. It does not prove global minimality under a different decomposition. Count before and after remains 134,277 building boxes for 44,437 IDs plus the tower and ground. The resident Rapier setup already uses streamed record decoding and a 1.02 MiB handle array. Rapier retains its own JS wrappers. Removing those or merging approximately would risk breaking queries or changing occupied space.

## Streaming decisions

The near radius is 768 m. Predict motion up to 2 s or 640 m ahead, retain an extra 256 m, and replan on 16 m of movement or projected velocity change. The immediate 256 m disk has priority, then projected time to contact. A radial reserve helps with reversals. Distances and upload settings are in `src/flight/tuning.ts`.

At most eight jobs are queued to the worker or awaiting attachment at once. The current limits are one mesh and 400,000 bytes per frame. The prior tests allowed two meshes. The 2 ms attach budget prevents starting another job after the deadline. A single renderer call can overrun it. The near mesh is submitted to a 1 × 1 staging target. WebGPU waits for queue completion. WebGL uses ordered submission on the same context. Near becomes visible before far is hidden. Eviction restores far before disposal. Generation checks discard stale worker and GPU replies. A worker crash, reported failure or timeout leaves the resident geometry in place and schedules a retry. The streamer never owns a collision handle.
