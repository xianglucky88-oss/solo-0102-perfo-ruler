import {profile} from './strip.js';
import {contrast} from './contrast.js';
import {threshold} from './threshold.js';
import {findHoles} from './holes.js';
import {locate} from './edges.js';
export function rowHoles(scan,edge,ticket,settings){
  const holes=[];
  for(const row of ['shallow','deep']){
    const depth=ticket.depths[row];
    const rows=profile(scan,edge,{inset:depth,halfWidth:settings.halfWidth,margin:settings.margin});
    const tones=contrast(rows);
    if(tones.coverage<.8||tones.range<settings.minimumContrast)continue;
    for(const h of findHoles(rows,threshold(tones,settings.threshold),settings.minWidth,settings.maxWidth))
      holes.push({position:h.position,width:h.width,row,point:locate(edge,h.position,depth)});
  }
  return holes.sort((a,b)=>a.position-b.position);
}
