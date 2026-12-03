import {locate} from './edges.js';
import {sample} from './interpolate.js';
export function profile(scan,edge,{inset,halfWidth,margin}) {
  const rows=[];
  for(let t=margin;t<=edge.size-margin;t+=.5) {
    const samples=[];
    for(let d=-halfWidth;d<=halfWidth;d+=1) {
      const value=sample(scan,...locate(edge,t,inset+d));
      if(value!==null) samples.push(value);
    }
    rows.push({t,value:samples.length===2*halfWidth+1?samples.reduce((a,b)=>a+b)/samples.length:null});
  }
  return rows;
}
