# Known issues

## Buildings (Stage B)
- Collision stays the city's simple boxes. Landmark tops are visual only: the Empire State setbacks, the Chrysler crown and the One WTC taper sit inside or on top of their original collision boxes, so you can touch an invisible box edge beside the visible setbacks.
- The footprint data has one roof height per footprint, so ordinary buildings have no setbacks beyond what the city split into separate footprints.
- Parapets are added only to buildings that are a single box in their tile, so split footprints do not get walls across their roofs.
- In headless Chrome on an Intel UHD integrated GPU (ANGLE D3D11), WebGL 2 lost the device when far chunks were merged 4 × 4. Chunks are 2 × 2 to stay safe, at the cost of about 40 extra draw calls.

## Sky and light (Stage C)
- Light shafts are faked with the haze: fog colour brightens toward the sun. There is no screen-space god-ray pass, because it would add a full-screen pass on every quality tier.
- Street lights glow (emissive plus bloom), but they do not cast real light on the road. A real light for every lamp would cost far too much.
- The sun's shadows add the whole near city again to the triangle count: the readout shows about 2.7 M triangles at the tower with shadows on, against the 2 M target. Stage E quality tiers cut the shadow cascades and distance to bring this down.
- At golden hour the sun is 7° high, so most streets sit in building shadow, as they do in real Manhattan at that hour.

## Trees and life (Stage D)
- Cars do not avoid each other. Each street has a single speed, so cars in a lane keep their spacing, but turns can make two cars overlap for a moment. They do not stop at junctions.
- Cars drive on the flat ground. Elevated roads (parts of the FDR Drive and ramps) are driven at street level.
- Some paths inside parks are in the centreline data, so a few cars drive and park inside Central Park.
- Boat lanes are set a fixed distance from the shore. Boats pass through bridge piers, and in the north of the East River they keep to the southern two thirds only.
- Tree positions inside parks are spread evenly through the park polygons. The data has no real park tree positions.

## Speed and quality (Stage E)
- Ultra goes over the 2 M triangle target (about 3.2 M at the tower), mostly from 3 shadow cascades and tree shadows. Ultra is never chosen automatically: Auto starts at High on WebGPU and Medium on WebGL 2.
- Changing the tier in the panel changes shadow distance but not the number of cascades or the shadow map size. Those are set when the game loads; reload with `?tier=…` to change them.
- Auto only steps down. A machine that could hold Ultra stays on High unless you pick Ultra yourself.
