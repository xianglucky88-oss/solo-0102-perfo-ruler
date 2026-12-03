export function sample(scan,x,y) {
  if(x<0||y<0||x>scan.width-1||y>scan.height-1) return null;
  const l=Math.floor(x),t=Math.floor(y),r=Math.min(l+1,scan.width-1),b=Math.min(t+1,scan.height-1);
  const at=(cx,cy)=>scan.gray[cy*scan.width+cx];
  const mix=(a,b,k)=>a+(b-a)*k;
  return mix(mix(at(l,t),at(r,t),x-l),mix(at(l,b),at(r,b),x-l),y-t);
}
