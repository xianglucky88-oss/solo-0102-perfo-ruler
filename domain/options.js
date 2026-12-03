import {integer,number} from '../core/validation.js';
export function options(input){
  return {inset:number(input.inset,0,9,'内缩像素'),halfWidth:integer(input.halfWidth,0,4,'条带半宽'),margin:number(input.margin,0,35,'角部跳过'),minimumContrast:number(input.minimumContrast,4,200,'最小灰度差'),threshold:number(input.threshold,.2,.9,'阈值系数'),minWidth:number(input.minWidth,.5,8,'最小孔宽'),maxWidth:number(input.maxWidth,input.minWidth,20,'最大孔宽'),minPitch:number(input.minPitch,2,30,'最小孔距'),maxPitch:number(input.maxPitch,input.minPitch,45,'最大孔距')};
}
