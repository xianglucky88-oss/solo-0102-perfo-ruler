export function gaps(holes) {return holes.slice(1).map((hole,i)=>({start:holes[i].position,end:hole.position,distance:hole.position-holes[i].position}));}
export function grade(gap,pitch) {
  const step=Math.min(4,Math.max(1,Math.round(gap.distance/pitch)));
  const error=Math.abs(gap.distance-step*pitch);
  return {...gap,step,error,ok:error<=pitch*.18};
}
