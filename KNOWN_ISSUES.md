# Known issues

## Buildings (Stage B)
- Collision stays the city's simple boxes. Landmark tops are visual only: the Empire State setbacks, the Chrysler crown and the One WTC taper sit inside or on top of their original collision boxes, so you can touch an invisible box edge beside the visible setbacks.
- The footprint data has one roof height per footprint, so ordinary buildings have no setbacks beyond what the city split into separate footprints.
- Parapets are added only to buildings that are a single box in their tile, so split footprints do not get walls across their roofs.
- In headless Chrome on an Intel UHD integrated GPU (ANGLE D3D11), WebGL 2 lost the device when far chunks were merged 4 × 4. Chunks are 2 × 2 to stay safe, at the cost of about 40 extra draw calls.
