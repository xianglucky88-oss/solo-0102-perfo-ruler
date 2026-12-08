const mod=(x,m)=>((x%m)+m)%m;
const circ=(d,m)=>{const r=mod(d,m);return Math.min(r,m-r);};
const covered=(windows,a,b)=>{
  let x=a;
  for(const [w0,w1] of [...windows].sort((p,q)=>p[0]-q[0])){
    if(w1<x-1e-9)continue;
    if(w0>x+1e-9)return false;
    x=Math.max(x,w1);
    if(x>=b-1e-9)return true;
  }
  return x>=b-1e-9;
};
const touches=(regions,a,b)=>regions.some(([u0,u1])=>a<=u1+1e-9&&b>=u0-1e-9);
function phaseIntervals(phases,P,tol){
  if(!phases.length)return[[0,P]];
  const cuts=new Set();
  for(const φ of phases){cuts.add(mod(φ-tol,P));cuts.add(mod(φ+tol,P));}
  const pts=[...cuts].sort((a,b)=>a-b);
  const inside=p=>phases.every(φ=>circ(p-φ,P)<=tol+1e-7);
  const spans=[];
  for(let i=0;i<pts.length;i+=1){
    const a=pts[i],len=mod(pts[(i+1)%pts.length]-a,P);
    if(len>1e-9&&inside(a+len/2))spans.push([a,a+len]);
  }
  if(!spans.length)return[];
  spans.sort((x,y)=>x[0]-y[0]);
  const merged=[spans[0]];
  for(const s of spans.slice(1)){
    const last=merged[merged.length-1];
    if(s[0]<=last[1]+1e-7)last[1]=Math.max(last[1],s[1]);else merged.push(s);
  }
  if(merged.length>1){
    const first=merged[0],last=merged[merged.length-1];
    if(last[1]>=P-1e-7&&first[0]<=1e-7){merged.pop();merged[0]=[last[0],first[1]+P];}
  }
  return merged.map(([a,b])=>b-a>=P-1e-7?[0,P]:[mod(a,P),b]);
}
function buildReading(s1,s2,P,phase,phaseRange,holes,ticket,scope){
  const tol=ticket.tolerance,[lo,hi]=scope,teeth=[];
  for(const [row,off] of [['shallow',0],['deep',s1]]){
    const k0=Math.floor((lo-tol-phase-off)/P),k1=Math.ceil((hi+tol-phase-off)/P);
    for(let k=k0;k<=k1;k+=1){
      const position=phase+k*P+off;
      if(position+tol<lo-1e-9||position-tol>hi+1e-9)continue;
      teeth.push({index:k,row,position,status:null,hole:null});
    }
  }
  teeth.sort((a,b)=>a.position-b.position);
  for(const h of holes){
    let best=null,bestD=tol+1e-7;
    for(const t of teeth){
      if(t.row!==h.row)continue;
      const d=Math.abs(t.position-h.position);
      if(d<=bestD){best=t;bestD=d;}
    }
    if(!best||best.hole)return null;
    best.hole=h;
  }
  for(const t of teeth){
    if(t.hole){t.status='实孔';continue;}
    const a=t.position-tol,b=t.position+tol;
    if(covered(ticket.windows,a,b)){t.status='漏冲';continue;}
    t.status='待复核';
    t.note=touches(ticket.unreadable,a,b)?'擦到不可读区':'越出可读范围';
  }
  const at=(row,index)=>teeth.find(t=>t.row===row&&t.index===index);
  const sameWindow=(h1,h2)=>ticket.windows.some(([a,b])=>h1.position>=a-1e-9&&h1.position<=b+1e-9&&h2.position>=a-1e-9&&h2.position<=b+1e-9);
  const shallowToDeep=[],deepToShallow=[];
  for(const t of teeth){
    if(!t.hole)continue;
    if(t.row==='shallow'){
      const d=at('deep',t.index);
      if(d?.hole&&sameWindow(t.hole,d.hole))shallowToDeep.push({from:t.hole,to:d.hole,distance:d.position-t.position});
    }else{
      const s=at('shallow',t.index+1);
      if(s?.hole&&sameWindow(t.hole,s.hole))deepToShallow.push({from:t.hole,to:s.hole,distance:s.position-t.position});
    }
  }
  return {gears:{shallowToDeep:s1,deepToShallow:s2},period:P,phase,phaseRange,teeth,evidence:{shallowToDeep,deepToShallow}};
}
export function fitSequence(holes,ticket){
  const inWindow=holes.filter(h=>ticket.windows.some(([a,b])=>h.position>=a-1e-9&&h.position<=b+1e-9));
  const declared=[...ticket.windows,...ticket.unreadable];
  const scope=[Math.min(...declared.map(r=>r[0])),Math.max(...declared.map(r=>r[1]))];
  const readings=[],rejected=[];
  for(const s1 of ticket.shallowToDeep)for(const s2 of ticket.deepToShallow){
    const P=s1+s2,gears={shallowToDeep:s1,deepToShallow:s2};
    if(2*ticket.tolerance>=P){rejected.push({gears,reason:'容差相对周期过大'});continue;}
    const phases=inWindow.map(h=>mod(h.position-(h.row==='deep'?s1:0),P));
    const intervals=phaseIntervals(phases,P,ticket.tolerance);
    if(!intervals.length){rejected.push({gears,reason:'候选档无法容纳孔窗内实孔'});continue;}
    for(const range of intervals){
      const phase=mod((range[0]+range[1])/2,P);
      const reading=buildReading(s1,s2,P,phase,range,inWindow,ticket,scope);
      if(!reading){rejected.push({gears,phase,reason:'实孔无法一对一容纳'});continue;}
      if(reading.evidence.shallowToDeep.length&&reading.evidence.deepToShallow.length)readings.push(reading);
      else rejected.push({gears,phase,reason:'缺少实见相邻孔证据',teeth:reading.teeth});
    }
  }
  return {readings,rejected};
}
export function hiddenSpan(reading,windows){
  const a=windows[0][1],b=windows[1][0],P=reading.period,s1=reading.gears.shallowToDeep;
  const [lo,hi]=reading.phaseRange;
  const count=p=>{
    let n=0;
    for(const o of [0,s1]){
      const x=(a-p-o)/P,y=(b-p-o)/P;
      n+=Math.max(0,Math.ceil(y-1e-9)-Math.floor(x+1e-9)-1);
    }
    return n;
  };
  const points=[lo,hi];
  for(const o of [0,s1])for(const edge of [a,b]){
    const k0=Math.ceil((edge-hi-o)/P)-1,k1=Math.floor((edge-lo-o)/P)+1;
    for(let k=k0;k<=k1;k+=1){
      const p=edge-o-k*P;
      if(p>lo+1e-9&&p<hi-1e-9)points.push(p-1e-6,p+1e-6);
    }
  }
  let min=Infinity,max=-Infinity;
  for(const q of points){
    const c=count(Math.min(hi,Math.max(lo,q)));
    min=Math.min(min,c);max=Math.max(max,c);
  }
  return {min,max};
}
export function reverseTicket(ticket,size){
  const mirror=([a,b])=>[size-b,size-a];
  return {...ticket,
    shallowToDeep:[...ticket.deepToShallow],
    deepToShallow:[...ticket.shallowToDeep],
    windows:ticket.windows.map(mirror).sort((p,q)=>p[0]-q[0]),
    unreadable:ticket.unreadable.map(mirror).sort((p,q)=>p[0]-q[0])};
}
