// Index roadbed triangles so generated paint cannot run across plazas or sidewalks.
export function roadMask(size,halfTiles) {
  const buckets=new Map();
  const pitch=size/8,extent=size*halfTiles;
  function cells(poly,fn) {
    const x=poly.map(p=>p[0]),z=poly.map(p=>p[1]);
    const x1=Math.min(extent,Math.max(...x)),z1=Math.min(extent,Math.max(...z));
    for(let i=Math.floor(Math.max(-extent,Math.min(...x))/pitch);i<=Math.floor(x1/pitch);i++)
      for(let j=Math.floor(Math.max(-extent,Math.min(...z))/pitch);j<=Math.floor(z1/pitch);j++)
        fn(i+','+j);
  }
  function add(tri) {
    cells(tri,key=>{
      const bucket=buckets.get(key)??[];
      bucket.push(tri);
      buckets.set(key,bucket);
    });
  }
  function area(poly) {
    const [x,z]=poly[0];
    let sum=0;
    for(let i=2;i<poly.length;i++) {
      const [a,b]=poly[i-1],[c,d]=poly[i];
      sum+=(a-x)*(d-z)-(b-z)*(c-x);
    }
    return Math.abs(sum)/2;
  }
  function paint(poly,emit) {
    const seen=new Set();
    const parts=[];
    cells(poly,key=>{
      for(const tri of buckets.get(key)??[]) {
        if(seen.has(tri)) continue;
        seen.add(tri);
        let points=poly;
        for(let k=0;k<3&&points.length;k++) {
          const [x,z]=tri[k],[x1,z1]=tri[(k+1)%3],dx=x1-x,dz=z1-z;
          const side=([u,v])=>dx*(v-z)-dz*(u-x);
          const sign=Math.sign(side(tri[(k+2)%3]));
          if(!sign) {points=[];break;}
          const next=[];
          let prev=points.at(-1),a=side(prev)*sign;
          for(const curr of points) {
            const b=side(curr)*sign;
            if((a>=0)!==(b>=0)) {
              const t=a/(a-b);
              next.push([prev[0]+t*(curr[0]-prev[0]),prev[1]+t*(curr[1]-prev[1])]);
            }
            if(b>=0) next.push(curr);
            a=b;
            prev=curr;
          }
          points=next;
        }
        if(points.length>=3) parts.push(points);
      }
    });
    if(!parts.length) return;
    // Preserve an uncut quad over internal triangulation edges.
    if(Math.abs(parts.reduce((sum,p)=>sum+area(p),0)-area(poly))<1e-6) emit(poly);
    else for(const part of parts) emit(part);
  }
  return {add,paint};
}
