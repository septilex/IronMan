import { buildTexturePixels } from '../suit/finish';

const pixels = buildTexturePixels();
postMessage(pixels,{ transfer: [pixels.colour.buffer,pixels.finish.buffer,pixels.normal.buffer] });
