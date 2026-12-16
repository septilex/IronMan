// Slice in the footprint's fitted frame. The even/odd rule subtracts interior
// rings as well as exterior recesses. Adjacent strips with similar edges merge.
function strips(rings, span, flip) {
  const count = Math.ceil(span / 1.5);
  const step = span / count;
  const boxes = [];
  let active = [];
  for (let k = 0; k < count; k++) {
    const start = k * step - span/2;
    const line = start + step/2;
    const cuts = [];
    for (const ring of rings) {
      for (let i = 1; i < ring.length; i++) {
        const u = flip ? 1 : 0, v = 1-u;
        const a = ring[i-1], b = ring[i];
        if ((a[v] > line) !== (b[v] > line))
          cuts.push(a[u] + (line-a[v])*(b[u]-a[u])/(b[v]-a[v]));
      }
    }
    cuts.sort((a,b) => a-b);
    if (cuts.length % 2) throw Error('Open footprint ring');
    const next = [];
    for (let i = 0; i < cuts.length; i += 2) {
      const l = cuts[i], r = cuts[i+1];
      if (r-l < 0.01) continue;
      let rect = active.find(q => Math.abs(q.l-l) < 0.45 && Math.abs(q.r-r) < 0.45);
      if (rect) {
        active.splice(active.indexOf(rect),1);
        rect.end = start+step;
      } else {
        rect = { l,r,start,end: start+step };
        boxes.push(rect);
      }
      next.push(rect);
    }
    active = next;
  }
  return boxes.map(({l,r,start,end}) => flip
    ? [(start+end)/2,(l+r)/2,end-start,r-l]
    : [(l+r)/2,(start+end)/2,r-l,end-start]);
}

export function splitFootprint(box, polygons) {
  const { x,z,c,s,width,depth } = box;
  const rings = polygons.map(ring => ring.map(([a,b]) =>
    [(a-x)*c+(b-z)*s,(b-z)*c-(a-x)*s]));
  const outer = rings[0];
  let area = 0;
  for (let i = 1; i < outer.length; i++) {
    const [a,b] = outer[i-1], [u,v] = outer[i];
    area += a*v-b*u;
  }
  const excess = width*depth-Math.abs(area)/2;
  // Retain near-rectangles with no holes. Avoid a blanket percentage cutoff
  // on large blocks where even a small percentage can cover a passage.
  if (rings.length === 1 && excess < Math.min(6, width*depth*0.035)) return [box];
  const a = strips(rings, depth, false), b = strips(rings, width, true);
  const chosen = a.length && (!b.length || a.length <= b.length) ? a : b;
  if (!chosen.length) throw Error('Empty footprint');
  return chosen.map(([u,v,width,depth]) =>
    ({ x: x+c*u-s*v, z: z+s*u+c*v, width, depth, c,s }));
}
