# Frame diagnostics for the December 17 retest

Each row is one animation-frame interval over 33 ms. All 23 are listed, including the two standby interruptions and one pass with a hidden document. The distance is from the preceding callback before the gap. In [the raw data](2026-12-17T06-08-27-506Z/samples.json), `at` is measured after the catch-up ticks. The first 48 overruns per pass are retained. No pass reached that ceiling.

| Pass | Over 33 | With upload | JS >33 | Draw >33 | Query >33 | Heap fell >1 MiB | Pending GPU callbacks |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 4 | 1 | 1 | 1 | 0 | 1 | 2 |
| 2 | 14 | 3 | 3 | 2 | 0 | 1 | 11 |
| 3 | 5 | 0 | 1 | 0 | 0 | 0 | 4 |

The categories overlap. The JS callback includes the draw and stream update. Attach is part of streaming. The callback gap uses actual callback start times. The frame interval uses the browser animation timestamp. CPU times measure wall time, including waits. Draw covers submission of all scene passes. Upload bytes count the near mesh only. Fence measures the last completed WebGPU queue notification, which may belong to an earlier frame. Pending counts callbacks that have not returned. These are not hardware timestamps.

All durations are milliseconds. The last two columns give the pending count and last fence duration.

| Pass | Frame | Metres | Interval | Callback gap | JS | Draw | Stream | Attach | Upload bytes | Queries | Heap Δ MiB | Pending | Fence |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 5 | 16.0 | 916.6 | 913.6 | 10.5 | 9.6 | 0.0 | 0.0 | 0 | 0.1 | 1.7 | 3 | 50.2 |
| 1 | 2234 | 11978.7 | 99.9 | 108.6 | 105.5 | 104.8 | 0.0 | 0.0 | 0 | 0.1 | -91.5 | 2 | 120.4 |
| 1 | 6099 | 32618.7 | 846.3 | 846.2 | 7.5 | 6.8 | 0.1 | 0.0 | 0 | 0.2 | 0.2 | 0 | 836.4 |
| 1 | 6333 | 34026.7 | 1225.0 | 1231.2 | 19.2 | 9.6 | 2.7 | 2.6 | 72000 | 0.2 | 0.4 | 0 | 7.0 |
| 2 | 8058 | 42965.3 | 852.2 | 852.2 | 6.4 | 5.9 | 0.1 | 0.0 | 0 | 0.1 | 0.1 | 0 | 845.4 |
| 2 | 8293 | 44378.7 | 214046.6 | 214054.0 | 39.9 | 38.5 | 0.0 | 0.0 | 0 | 0.1 | -13.5 | 0 | 26.9 |
| 2 | 8294 | 44458.7 | 67.5 | 66.2 | 55.8 | 46.3 | 1.8 | 0.0 | 0 | 1.8 | 0.2 | 1 | 26.9 |
| 2 | 8296 | 44485.3 | 51.7 | 29.6 | 29.0 | 12.3 | 14.6 | 14.5 | 37800 | 0.7 | 0.4 | 3 | 26.9 |
| 2 | 8303 | 44544.0 | 33.5 | 30.6 | 21.4 | 20.6 | 0.0 | 0.0 | 0 | 0.3 | 0.3 | 4 | 87.1 |
| 2 | 8306 | 44565.3 | 33.3 | 24.0 | 12.2 | 11.6 | 0.0 | 0.0 | 0 | 0.1 | -0.3 | 4 | 100.7 |
| 2 | 8308 | 44581.3 | 33.3 | 24.8 | 13.8 | 11.5 | 0.0 | 0.0 | 0 | 0.6 | 0.4 | 5 | 93.9 |
| 2 | 8311 | 44602.7 | 33.2 | 20.2 | 11.9 | 11.4 | 0.0 | 0.0 | 0 | 0.1 | 0.4 | 2 | 53.2 |
| 2 | 8318 | 44645.3 | 33.3 | 24.8 | 21.6 | 20.7 | 0.0 | 0.0 | 0 | 0.1 | 0.0 | 2 | 40.7 |
| 2 | 8346 | 44800.0 | 33.2 | 33.1 | 12.1 | 11.2 | 0.0 | 0.0 | 0 | 0.1 | -0.6 | 0 | 18.9 |
| 2 | 8385 | 45013.3 | 33.3 | 30.9 | 28.7 | 28.2 | 0.0 | 0.0 | 0 | 0.1 | -0.5 | 2 | 49.9 |
| 2 | 8386 | 45024.0 | 33.3 | 38.3 | 35.1 | 28.2 | 6.3 | 0.0 | 0 | 0.2 | 0.0 | 2 | 68.8 |
| 2 | 8387 | 45034.7 | 50.0 | 34.2 | 31.7 | 23.6 | 1.0 | 1.0 | 15600 | 0.2 | 0.4 | 2 | 73.2 |
| 2 | 8446 | 45360.0 | 33.4 | 23.7 | 21.5 | 16.5 | 4.2 | 1.6 | 32400 | 0.1 | 0.0 | 1 | 33.9 |
| 3 | 3 | 5.3 | 33.5 | 36.0 | 33.6 | 30.0 | 0.7 | 0.0 | 0 | 1.0 | 0.0 | 2 | 18.4 |
| 3 | 1864 | 9936.0 | 7432.5 | 7445.8 | 6.6 | 5.9 | 0.1 | 0.0 | 0 | 0.2 | 0.3 | 0 | 21.3 |
| 3 | 1869 | 10037.3 | 33.3 | 33.3 | 8.3 | 7.7 | 0.1 | 0.0 | 0 | 0.1 | 0.0 | 2 | 52.9 |
| 3 | 1877 | 10085.3 | 33.3 | 8.6 | 6.9 | 6.3 | 0.1 | 0.0 | 0 | 0.1 | 0.0 | 1 | 43.5 |
| 3 | 1886 | 10138.7 | 33.4 | 25.8 | 7.6 | 7.0 | 0.1 | 0.0 | 0 | 0.2 | 0.4 | 3 | 62.8 |

### What the traces show

- **Pass 1.** The 1,225 ms interval at frame 6,333 coincides with 1.20 s of Windows Modern Standby. The prior 19.2 ms callback included 2.6 ms of tile staging. The 916.6 ms gap at frame 5 occurred after launch with no tile activity, 10.5 ms in the game callback and three queue callbacks outstanding. Frame 2,234 took 99.9 ms, with 104.8 ms wall time in the preceding scene draw and a 91.5 MiB heap reduction. This is consistent with collection during rendering but does not prove GC duration. Frame 6,099 had an 846.3 ms interval and an 836.4 ms queue notification delay. There was no tile upload on either of those frames.
- **Pass 2.** The 214,046.6 ms interval at frame 8,293 overlaps two consecutive standby periods totaling 214.0 s. The previous callback was 39.9 ms, of which 38.5 ms was scene submission. No tile was uploaded. An earlier 852.2 ms interval followed a 6.4 ms callback with an 845.4 ms queue notification delay and no tile upload. Twelve other overruns occurred after resume. One included 14.5 ms submitting 37,800 bytes. Scene draw and browser scheduling also contributed. The first two passes each had a long queue notification delay a few seconds before standby, at different route locations.
- **Pass 3.** The browser reported a hidden document. The 7,432.5 ms gap followed 6.6 ms of callback time with no tile submission. Visibility changed during the run, but the recorder did not timestamp that event, so the exact link is unproven. There was no matching standby event. Frame 3 exceeded 33 ms early in the run with a 33.6 ms callback, including 30 ms in draw. Three further overruns occurred shortly after the longest gap. No overrun coincided with a near upload on this pass.

[Windows power events](standby.csv) are local System log entries 506 and 507. The pass 1 event spans 06:13:37.016–06:13:38.216 UTC. Pass 2 spans 06:16:41.243–06:20:15.227 UTC with a 3 ms wake between sessions. Browser visibility remained foreground throughout these two passes. Standby durations and locations match the measured gaps when compared with route completion time and distance left at 320 m/s. The fixed stepper advances at most 250 ms of simulation per callback, while the interval counter retains the full elapsed delay. No corresponding events were returned for the previous day's 22:18–22:32 local interval.

[System counters](2026-12-17T06-08-27-506Z/system.csv) were sampled about once per second from partway through pass 2. Available physical memory reached 282 MiB on resume. The counters are machine-wide and do not identify which process was paging. These samples cannot explain the previous day's spikes.

The local recorder now requests a temporary screen wake lock on future benchmark pages. This was added after the interrupted runs began. It was not active for these measurements. A platform can decline or revoke a wake lock. A fresh run with confirmed wake lock and a synchronized browser CPU, GC and GPU timeline is still needed for unresolved delays. No power settings were changed.
