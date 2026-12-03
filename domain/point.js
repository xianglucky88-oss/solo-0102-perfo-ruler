import {list,number} from '../core/validation.js';
export function point(values,{width,height}) {
  const [x,y]=list(values,2,2,'坐标');
  return [number(x,0,width-1,'横坐标'),number(y,0,height-1,'纵坐标')];
}
export const length=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1]);
