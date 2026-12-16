# Phase 1a | Manhattan grey preview

[Play from the roof](http://localhost:5173/) · [Spawn and debug grid](spawn.jpg) · [Tower edge](tower.jpg) · [Whole island](above.jpg) · [North](north.jpg) · [South](south.jpg)

The normal game starts on the temporary 300 m roof. Only the tower and existing ground plane are solid. The other four captures use independent static inspection views. Add `?survey=tower`, `?survey=above`, `?survey=north` or `?survey=south` to inspect them. The overview places the Battery on the left and Inwood on the right. Use `?prototype` for the original test world.

## Build and data

On 16 December 2026, `npm run fetch:map` retrieved 31,111,763 bytes of [NYC source responses](../../public/map/ATTRIBUTION.md) into ignored storage. Use `npm run build:map` to rebuild offline. Two runs took 4.884 and 7.660 seconds excluding downloads. All five generated files matched by SHA-256. The [manifest](../../public/map/manifest.json) is 106,502 bytes. The 847 occupied 256 m tiles are indexed inside a single 901,909-byte gzip archive (1,066,512 bytes unpacked). Shoreline data takes 87,281 bytes. Attribution and [audit](../../public/map/audit.json) take 4,773 and 5,217 bytes.

All 847 unpacked tile hashes verified. 45,169 unique source records yielded 44,438 distinct positive-height boxes with nonzero dimensions. One overlaps the tower site, leaving 44,437 visible plus the tower. Excluded 628 off-island records, 62 unknown roof heights, five placeholders and 36 elevated skybridges. Zero unusable fitted rectangles. One retained box has its centre offshore and a footprint vertex on land. 38 accepted records lack ground elevation. The whole preview uses flat land, measured roof heights above ground and one enclosing rectangle per footprint. Irregular buildings can overfill courtyards or streets.

## Verification and limitations

The Midtown origin is 40.76448° N, 73.97447° W. North and south shoreline extrema are 21.06 km apart. The most distant shore is 13.25 km away, 2.25 km beyond the approximate target. Three.js combines local batch transforms with the view in CPU double precision. A 1,000-step translation check at 15 km with a 360 m batch offset had under 0.016 mm maximum float conversion error. This checks matrix precision only. Static images cannot establish motion stability.

[Typecheck and test results](checks.txt) include a transient camera test timeout and the successful unchanged rerun. The WebGPU debug grid added one draw. The overlay reports JavaScript heap when available and geometry buffer sizes separately, without estimating total device memory. The captured worst interval since start was 3,076.3 ms, including startup. Its cause was not isolated. Boost, streaming, collision and frame-budget validation await 1b, with 33 ms desktop and 50 ms mobile worst gameplay limits.
