import {integer,number,list,requireValue} from '../core/validation.js';
const span=(value,label)=>{
  const [a,b]=list(value,2,2,label).map(v=>number(v,0,384,label));
  requireValue(a<b,`${label}起点须小于终点`);
  return [a,b];
};
export function orderTicket(input){
  requireValue(input&&typeof input==='object','工单须为对象');
  const edge=integer(input.edge,0,3,'工单边向');
  const depths=input.depths??{};
  const shallow=number(depths.shallow,.5,15,'浅排孔深');
  const deep=number(depths.deep,shallow+.5,24,'深排孔深');
  const shallowToDeep=list(input.shallowToDeep,1,6,'浅到深候选档').map(v=>number(v,.5,30,'浅到深候选档'));
  const deepToShallow=list(input.deepToShallow,1,6,'深到浅候选档').map(v=>number(v,.5,30,'深到浅候选档'));
  const tolerance=number(input.tolerance,.05,4,'沿边容差');
  const windows=list(input.windows,1,4,'孔窗').map(v=>span(v,'孔窗')).sort((p,q)=>p[0]-q[0]);
  const unreadable=list(input.unreadable??[],0,6,'不可读区').map(v=>span(v,'不可读区')).sort((p,q)=>p[0]-q[0]);
  return {edge,depths:{shallow,deep},shallowToDeep,deepToShallow,tolerance,windows,unreadable};
}
