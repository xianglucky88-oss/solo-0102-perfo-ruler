import {length} from './point.js';
export const labels=['上边','右边','下边','左边'];
export function edges(points) {
  return points.map((a,i)=>{
    const b=points[(i+1)%4],size=length(a,b);
    const dx=(b[0]-a[0])/size,dy=(b[1]-a[1])/size;
    return {id:i,label:labels[i],a,b,size,unit:[dx,dy],normal:[-dy,dx]};
  });
}
export function locate(edge, t, depth=0) {
  return [edge.a[0]+edge.unit[0]*t+edge.normal[0]*depth,edge.a[1]+edge.unit[1]*t+edge.normal[1]*depth];
}
