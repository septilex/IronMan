// Offline union area sampled at cell centres. An even/odd scanline preserves
// courtyards, and painting a bit twice never double counts overlapping records.
export function raster(half,pitch) {
  const n=2*half/pitch;
  const pixels=new Uint16Array(n*n);
  const coord=i=>(i+0.5)*pitch-half;
  const start=v=>Math.max(0,Math.min(n,Math.ceil((v+half)/pitch-0.5)));
  function paint(rings,bit,visit) {
    let low=n,high=0;
    for(const [x,z] of rings[0]) {
      low=Math.min(low,start(z));high=Math.max(high,start(z));
    }
    const cuts=[];
    for(let j=low;j<high;j++) {
      const z=coord(j);
      cuts.length=0;
      for(const ring of rings) {
        let [a,b]=ring.at(-1);
        for(const [x,y] of ring) {
          if((b>z)!==(y>z)) cuts.push(a+(x-a)*(z-b)/(y-b));
          a=x;b=y;
        }
      }
      cuts.sort((a,b)=>a-b);
      for(let k=0;k<cuts.length;k+=2) {
        const end=start(cuts[k+1])+n*j;
        for(let i=start(cuts[k])+n*j;i<end;i++) {
          pixels[i]|=bit;
          if(visit) visit(i);
        }
      }
    }
  }
  return {n,pixels,coord,paint};
}

// Four-connected land between the city's roadbed polygons. Components
// touching the square boundary are clipped portions of their original blocks.
export function blocksOf({pixels,n,coord},barrier) {
  const labels=new Int32Array(n*n);
  const queue=new Int32Array(n*n);
  const blocks=[];
  for(let p=0;p<pixels.length;p++) {
    if((pixels[p]&barrier)||labels[p]) continue;
    const id=blocks.length+1;
    let size=0,x=0,z=0,edge=false;
    function add(i) {
      if(!labels[i]&&!(pixels[i]&barrier)) {
        labels[i]=id;
        queue[size++]=i;
      }
    }
    add(p);
    for(let j=0;j<size;j++) {
      const i=queue[j],u=i%n,v=(i-u)/n;
      x+=u;z+=v;
      if(!u||!v||u===n-1||v===n-1) edge=true;
      if(u>0) add(i-1);
      if(v>0) add(i-n);
      if(u<n-1) add(i+1);
      if(v<n-1) add(i+n);
    }
    blocks.push({id,size,x:coord(x/size),z:coord(z/size),edge});
  }
  return {blocks,labels};
}
