import { BufferGeometry, type Object3D } from 'three/webgpu';

// Only call on final page teardown. A disposed Three.js resource may still
// retain its typed arrays until the browser collects the previous document.
export function releaseBuffer(buffer: ArrayBufferLike) {
  if (!(buffer instanceof ArrayBuffer) || !buffer.byteLength) return;
  const transferable=buffer as ArrayBuffer & { transfer?: (size:number)=>ArrayBuffer };
  if (transferable.transfer) transferable.transfer(0);
  else structuredClone(null,{transfer:[buffer]});
}

export function releaseGeometry(root: Object3D) {
  const geometries=new Set<BufferGeometry>();
  root.traverse(obj=>{
    if ('geometry' in obj && obj.geometry instanceof BufferGeometry) geometries.add(obj.geometry);
  });
  for (const geometry of geometries) {
    geometry.dispose();
    if (geometry.index) releaseBuffer(geometry.index.array.buffer);
    for (const attribute of Object.values(geometry.attributes)) releaseBuffer(attribute.array.buffer);
  }
}
