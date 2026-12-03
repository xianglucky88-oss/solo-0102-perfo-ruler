import {list,requireValue} from '../core/validation.js';
import {point} from './point.js';
export function corners(values,scan) {
  const points=list(values,4,4,'边角').map(v=>point(v,scan));
  for(let i=0;i<4;i+=1) {
    const a=points[i],b=points[(i+1)%4],c=points[(i+2)%4];
    const cross=(b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]);
    requireValue(cross>4,'边角须按左上、右上、右下、左下围成凸四边形');
  }
  return points;
}
