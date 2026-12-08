export function findHoles(rows, threshold, minimum, maximum, step = 0.5) {
  let start=-1, sum=0, mass=0, clipped=false;
  const holes=[];
  for(let i=0;i<=rows.length;i+=1) {
    const row=rows[i];
    if(row && row.value!==null && row.value>threshold) {
      if(start<0) {start=i;clipped=i===0||rows[i-1].value===null;}
      const weight=row.value-threshold;
      sum+=row.t*weight; mass+=weight;
    } else if(start>=0) {
      const width=(i-start)*step;
      if(!clipped&&row&&row.value!==null&&width>=minimum&&width<=maximum) holes.push({position:sum/mass,width});
      start=-1; sum=0; mass=0;
    }
  }
  return holes;
}
