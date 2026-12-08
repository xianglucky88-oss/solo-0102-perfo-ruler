import {requireValue} from '../core/validation.js';
import {locate} from './edges.js';
import {rowHoles} from './row-holes.js';
import {fitSequence,hiddenSpan} from './sequence.js';
const overlap=(a,b)=>a[0]<b[1]-1e-9&&b[0]<a[1]-1e-9;
export function readOrder(scan,edge,ticket,settings){
  requireValue(ticket.windows.every(([a,b])=>a>=0&&b<=edge.size+1e-9),'孔窗超出票边');
  requireValue(ticket.unreadable.every(([a,b])=>a>=0&&b<=edge.size+1e-9),'不可读区超出票边');
  requireValue(!ticket.windows.some(w=>ticket.unreadable.some(u=>overlap(w,u))),'孔窗与不可读区重叠');
  const detected=rowHoles(scan,edge,ticket,settings);
  const inWin=h=>ticket.windows.some(([a,b])=>h.position>=a-1e-9&&h.position<=b+1e-9);
  const holes=detected.map(h=>({...h,inWindow:inWin(h)}));
  const {readings,rejected}=fitSequence(detected,ticket);
  const pointOf=t=>locate(edge,t.position,ticket.depths[t.row]);
  const dress=r=>({...r,teeth:r.teeth.map(t=>({...t,point:pointOf(t),hole:t.hole?{position:t.hole.position,row:t.hole.row,point:t.hole.point}:null}))});
  const usable=readings.map(dress);
  const spacings=[],seen=new Set();
  for(const r of usable){
    const key=`${r.gears.shallowToDeep}/${r.gears.deepToShallow}`;
    if(!seen.has(key)){seen.add(key);spacings.push({shallowToDeep:r.gears.shallowToDeep,deepToShallow:r.gears.deepToShallow,period:r.period});}
  }
  const result={edge:edge.label,size:edge.size,ticket,holes,readings:usable,spacings,
    rejected:rejected.map(({gears,reason,phase})=>({gears,reason,phase:phase??null})),
    state:usable.length>1?'多解':usable.length===1?'可用':'缺证'};
  if(ticket.windows.length===2&&usable.length){
    const support=r=>{
      const inW=w=>r.teeth.filter(t=>t.status==='实孔'&&t.position>=w[0]-1e-9&&t.position<=w[1]+1e-9).map(t=>({position:t.position,row:t.row,point:t.point}));
      return {firstWindowHoles:inW(ticket.windows[0]),secondWindowHoles:inW(ticket.windows[1])};
    };
    const entries=usable.flatMap((r,i)=>{const s=hiddenSpan(r,ticket.windows);return[{which:'min',count:s.min,r,i},{which:'max',count:s.max,r,i}];});
    const pick=(which,choose)=>{
      const candidates=entries.filter(e=>e.which===which),best=choose(...candidates.map(e=>e.count));
      const e=candidates.find(x=>x.count===best);
      return {count:best,reading:e.i,gears:e.r.gears,phase:e.r.phase,...support(e.r)};
    };
    result.hiddenTeeth={min:pick('min',Math.min),max:pick('max',Math.max)};
  }
  if(usable.length>1){
    const divergentHoles=holes.filter(h=>h.inWindow).flatMap(h=>{
      const assignments=usable.map((r,i)=>{
        const t=r.teeth.find(t=>t.hole&&t.hole.row===h.row&&Math.abs(t.hole.position-h.position)<1e-9);
        return t?{reading:i,index:t.index,tooth:t.position}:null;
      });
      return new Set(assignments.map(a=>a&&a.index)).size>1?[{position:h.position,row:h.row,point:h.point,assignments}]:[];
    });
    const emptyTeeth=usable.flatMap((r,i)=>r.teeth.filter(t=>t.status!=='实孔').map(t=>({reading:i,index:t.index,row:t.row,position:t.position,status:t.status,note:t.note??null,point:t.point})));
    result.ambiguity={readings:usable.map((r,i)=>({reading:i,gears:r.gears,period:r.period,phase:r.phase})),divergentHoles,emptyTeeth};
  }
  if(!usable.length){
    const unprovenHoles=holes.filter(h=>h.inWindow).map(h=>({position:h.position,row:h.row,point:h.point}));
    const best=rejected.filter(r=>r.teeth).sort((a,b)=>b.teeth.filter(t=>t.hole).length-a.teeth.filter(t=>t.hole).length)[0];
    const emptyTeeth=best?best.teeth.filter(t=>!t.hole).map(t=>({index:t.index,row:t.row,position:t.position,status:t.status,note:t.note??null,point:pointOf(t)})):[];
    result.unproven={holes:unprovenHoles,teeth:emptyTeeth,reasons:rejected.map(({gears,reason})=>({gears,reason}))};
  }
  return result;
}
