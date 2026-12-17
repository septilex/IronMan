import { packTile, buffers, type Tile } from './packed';

export interface Request {
  token: number;
  tile: Tile;
  size: number;
  data: ArrayBuffer;
  styles: ArrayBuffer;
  parapet: number;
  delay: number;
  fail: boolean;
}

const pending = new Map<number,number>();
self.onmessage = ({ data }: MessageEvent<Request | { cancel:number }>) => {
  if ('cancel' in data) {
    clearTimeout(pending.get(data.cancel));
    pending.delete(data.cancel);
    return;
  }
  const { tile, size, token, delay, fail, styles, parapet } = data;
  const records=data.data;
  function respond() {
    pending.delete(token);
    try {
      if (fail) throw Error('Simulated failure');
      const packed = packTile(new DataView(records),{...tile,offset:0},size,true,new Uint8Array(styles),parapet);
      postMessage({token,packed},{transfer:buffers(packed)});
    } catch {
      postMessage({token,failed:true});
    }
  }
  if (delay) pending.set(token,setTimeout(respond,delay));
  else respond();
};
