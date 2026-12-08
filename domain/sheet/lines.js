// 由各票面的有序四角生成有向边，再把反向重合、共线且区间相接的边聚类为冲齿线。
// 一条聚类线 = 一个连续共缝冲齿序列，其区间可跨短票交界（相邻段首尾相接即合并）。
import {orderCorners,quadEdges,atS,sub as subV,dot as dotV,cross as cross2,add as addV,mul as mulV} from './geom.js';
import {bilinear} from './components.js';

export function buildLineClusters(faces,o){
  const edges=[];
  for(const face of faces){
    const corners=orderCorners(face.corners,`票面 ${face.id}`);
    for(const e of quadEdges(corners,{faceId:face.id,role:face.role})) edges.push(e);
  }
  const clusters=[];
  for(const e of edges){
    let target=null;
    for(const cl of clusters){
      // 共线判定（夹角 + 法向距离），区间相接/重叠判定一律在聚类坐标架内进行
      const sin=Math.abs(cross2(e.u,cl.u));
      if(sin>0.06) continue;
      const d=Math.abs(cross2(cl.u,subV(e.a,cl.o)));
      if(d>o.coincidentEps) continue;
      const tA=dotV(subV(e.a,cl.o),cl.u),tB=dotV(subV(e.b,cl.o),cl.u);
      const eLo=Math.min(tA,tB),eHi=Math.max(tA,tB);
      if(eHi < cl.lo-o.mergeGap || eLo > cl.hi+o.mergeGap) continue;
      target={cl,eLo,eHi,tA,tB}; break;
    }
    if(target){
      const cl=target.cl;
      const sLo=target.eLo,sHi=target.eHi;
      cl.members.push({faceId:e.faceId,role:e.role,edgeIndex:e.index,label:e.label,
        sLo:Math.round(sLo*100)/100,sHi:Math.round(sHi*100)/100,
        reversed:dotV(e.u,cl.u)<0,
        a:e.a,b:e.b});
      cl.lo=Math.min(cl.lo,sLo); cl.hi=Math.max(cl.hi,sHi);
      cl.roles.add(e.role); cl.faceIds.add(e.faceId);
    }else{
      clusters.push({u:[...e.u],n:[-e.u[1],e.u[0]],o:[...e.a],lo:0,hi:e.size,
        roles:new Set([e.role]),faceIds:new Set([e.faceId]),
        members:[{faceId:e.faceId,role:e.role,edgeIndex:e.index,label:e.label,sLo:0,sHi:e.size,reversed:false,a:e.a,b:e.b}]});
    }
  }
  // 稳定编号：先对象角色（整版在前），再方向族与法向位置。
  const roleRank=r=>r==='sheet'?0:1;
  const fam=cl=>Math.abs(cl.u[1])<0.12?'H':Math.abs(cl.u[0])<0.12?'V':'D';
  clusters.sort((a,b)=>{
    const ra=Math.min(...[...a.roles].map(roleRank)),rb=Math.min(...[...b.roles].map(roleRank));
    if(ra!==rb)return ra-rb;
    const fa=fam(a),fb=fam(b);
    const fr={H:0,V:1,D:2};
    if(fr[fa]!==fr[fb])return fr[fa]-fr[fb];
    const ma=(a.lo+a.hi)/2,mb=(b.lo+b.hi)/2;
    const pa=atS(a,ma),pb=atS(b,mb);
    // 同方向族按法向偏移排序
    const na=pa[0]*a.n[0]+pa[1]*a.n[1],nb=pb[0]*b.n[0]+pb[1]*b.n[1];
    if(Math.abs(na-nb)>1)return na-nb;
    return pa[0]-pb[0]||pa[1]-pb[1];
  });
  return clusters.map((cl,i)=>{
    const id=`L${String(i+1).padStart(2,'0')}`;
    const mid=atS(cl,(cl.lo+cl.hi)/2);
    const role=[...cl.roles][0]??'unknown';
    const family=fam(cl);
    // 内部共缝：存在不同票面的边在同一区间大幅重合（反向重合边对）；否则为外缘线。
    let internal=false;
    for(let i=0;i<cl.members.length&&!internal;i++)for(let j=i+1;j<cl.members.length;j++){
      const a=cl.members[i],b=cl.members[j];
      if(a.faceId===b.faceId) continue;
      const ov=Math.max(0,Math.min(a.sHi,b.sHi)-Math.max(a.sLo,b.sLo));
      if(ov>=0.5*Math.min(a.sHi-a.sLo,b.sHi-b.sLo)){internal=true;break;}
    }
    const probe=internal||o.edgeInset<=0?null:{
      o:addV(cl.o,mulV(cl.n,o.edgeInset)),u:cl.u,n:cl.n,lo:cl.lo,hi:cl.hi
    };
    let label;
    if(role==='sheet'){
      if(family==='V') label=`整版${internal?'共缝':'外缘'}纵向线 x≈${Math.round(mid[0])}`;
      else if(family==='H') label=`整版${internal?'共缝':'外缘'}横向线 y≈${Math.round(mid[1])}`;
      else label=`整版斜向冲齿线 (${Math.round(mid[0])},${Math.round(mid[1])})`;
    }else{
      const kind=cl.hi-cl.lo>300?'联票长边外缘线':(internal?'联票共缝横缝线':'联票端部外缘线');
      label=`${kind} (${Math.round(mid[0])},${Math.round(mid[1])})`;
    }
    return {id, label, ...cl, roles:[...cl.roles], faceIds:[...cl.faceIds], family, internal,
      edgeInset:internal?0:o.edgeInset, probe,
      midpoint:[Math.round(mid[0]*10)/10,Math.round(mid[1]*10)/10],
      length:Math.round((cl.hi-cl.lo)*100)/100};
  });
}

function median(a){const s=[...a].sort((x,y)=>x-y);const m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2;}

// 沿条带逐列采样跨深剖面，标记不可读列（覆盖不足或跨深中位灰度过低）。
export function sampleStrip(gray,w,h,f,o){
  const pf=f.probe??f; // 外缘条带按 edgeInset 内移后的试探架
  const columns=[];
  for(let s=Math.ceil(f.lo);s<=Math.floor(f.hi);s+=1){
    const vals=[];let outside=0,total=0;
    for(let d=-o.bandHalf;d<=o.bandHalf+1e-9;d+=1){
      total++;
      const p=atS(pf,s,d);
      const v=bilinear(gray,w,h,p[0],p[1]);
      if(v===null)outside++;else vals.push(v);
    }
    const coverage=vals.length/total;
    const med=vals.length?median(vals):null;
    const mean=vals.length?vals.reduce((a,b)=>a+b,0)/vals.length:null;
    const unreadable=coverage<0.6||(med!==null&&med<o.unreadableMean);
    columns.push({s,coverage:Math.round(coverage*100)/100,median:med==null?null:Math.round(med*10)/10,
      mean:mean==null?null:Math.round(mean*10)/10,unreadable});
  }
  const intervals=[];
  let run=null;
  for(const c of columns){
    if(c.unreadable){if(!run)run={s0:c.s,s1:c.s};else run.s1=c.s;}
    else if(run){if(run.s1-run.s0+1>=3)intervals.push(run);run=null;}
  }
  if(run&&run.s1-run.s0+1>=3)intervals.push(run);
  const regions=intervals.map((iv,k)=>({
    id:`${f.id}-U${k+1}`,lineId:f.id,s0:iv.s0,s1:iv.s1,
    reason:'条带跨深中位灰度低于门限或覆盖不足（遮挡/出界）',
    polygon:[atS(pf,iv.s0,-o.bandHalf),atS(pf,iv.s0,o.bandHalf),atS(pf,iv.s1,o.bandHalf),atS(pf,iv.s1,-o.bandHalf)]
      .map(p=>[Math.round(p[0]*10)/10,Math.round(p[1]*10)/10]),
    bbox:bboxOf([atS(pf,iv.s0,-o.bandHalf),atS(pf,iv.s0,o.bandHalf),atS(pf,iv.s1,o.bandHalf),atS(pf,iv.s1,-o.bandHalf)])
  }));
  return {columns,unreadableIntervals:intervals,unreadableRegions:regions};
}
function bboxOf(pts){let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;for(const [x,y] of pts){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}return [Math.round(x0),Math.round(y0),Math.round(x1),Math.round(y1)];}

export function intervalReadable(strip,s0,s1){
  // 槽位邻域 [s0-p/2?, s1...] 是否落入不可读区间
  return !strip.unreadableIntervals.some(iv=>s1>=iv.s0-1&&s0<=iv.s1+1);
}
