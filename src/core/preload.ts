import { stageTexturePixels, type buildTexturePixels } from '../suit/finish';
import { releaseBuffer } from './release';

// The normal path transfers the three texture buffers once. If workers are
// unavailable, createFinish can still generate the identical maps at startup.
export async function preloadTextures() {
  let worker: Worker | undefined;
  let timeout: number | undefined;
  try {
    const thread = new Worker(new URL('./texture.worker.ts',import.meta.url),{type:'module'});
    worker = thread;
    await new Promise<void>((resolve,reject) => {
      thread.onmessage = (event: MessageEvent<ReturnType<typeof buildTexturePixels>>) => {
        const pixels=event.data;
        stageTexturePixels(pixels);
        window.addEventListener('pagehide',e=>{
          if (!e.persisted) for (const image of Object.values(pixels)) releaseBuffer(image.buffer);
        });
        resolve();
      };
      thread.onerror = thread.onmessageerror = reject;
      timeout = window.setTimeout(()=>reject(Error('Texture worker timed out')),15000);
    });
  } catch (error) {
    console.warn('Preparing textures on the loading screen',error);
  } finally {
    window.clearTimeout(timeout);
    worker?.terminate();
  }
}
