// 全版冲齿归属优化（邻票与整版共用同一解释）。
// 流程：
//  1) 每条线枚举有限节距/起齿相位/容差假设，并在线内做线性最优匹配；
//  2) 取各线在全候选下的最优网格（并列假设少量组合），把全部合格“亮片→齿位”边汇入
//     全局一对一最小费用最大流，字典序最大化可解释实孔数、再最小化沿线偏差平方和；
//  3) 对竞争/交会原子做“剔除该边”重解：最优值变差 ⇒ 该归属为所有最优解共有；
//     最优值不变 ⇒ 存在替代最优归属，收集为歧义证据代表解；
//  4) 汇总公共原子、歧义亮片两组证据、各线参数投票，供读数层只报共同确定的读数。
import {pitchCandidates,mod} from './geom.js';
import {toleranceFor} from './options.js';
import {solveGlobalMatching} from './matching.js';

const SS_EPS=1e-7;
const round3=v=>Math.round(v*1000)/1000;
const round6=v=>Math.round(v*1e6)/1e6;
function median(a){const s=[...a].sort((x,y)=>x-y);const m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2;}

export function makeSlots(f,p,first){
  const slots=[];let n=1;
  for(let s=first;s<=f.hi+1e-9;s+=p,n++){
    if(s>=f.lo-1e-6) slots.push({ord:n,s:round3(s)});
  }
  return slots;
}

function clusterValues(values,tol){
  const clusters=[];
  for(const v of values){
    const c=clusters.find(c=>Math.abs(c.mean-v)<=tol);
    if(c){c.vs.push(v);c.mean=c.vs.reduce((a,b)=>a+b,0)/c.vs.length;}
    else clusters.push({mean:v,vs:[v]});
  }
  return clusters.map(c=>round3(median(c.vs)))
    .sort((a,b)=>{const sa=values.filter(v=>Math.abs(v-a)<=tol).length,sb=values.filter(v=>Math.abs(v-b)<=tol).length;return sb-sa||a-b;});
}

export function lineHypotheses(f,candidates,o){
  const cand=candidates.filter(c=>c.lineId===f.id&&c.penetrates);
  const positions=cand.map(c=>c.s).sort((a,b)=>a-b);
  let pitches=pitchCandidates(positions,o.minPitch,o.maxPitch,{minSupport:2,maxCount:6}).map(c=>c.p);
  if(pitches.length===0){for(let p=o.minPitch;p<=o.maxPitch+1e-9;p+=0.5) pitches.push(round3(p));}
  pitches=[...new Set(pitches)].slice(0,6);
  // 齿列证据范围：不超出最外侧候选亮片约半个节距，避免把角部晶格端点当成空齿位
  const sEnd=positions.length?Math.max(...positions)+(pitches[0]??o.maxPitch)*0.5:f.hi;
  const frameForSlots={...f,hi:Math.min(f.hi,sEnd)};
  const hyps=[];
  for(const p of pitches){
    const tau=Math.min(toleranceFor(p,o),p*0.45);
    const firstList=[];
    for(const s of positions){const fv=round3(s);if(!firstList.some(q=>Math.abs(q-fv)<0.2))firstList.push(fv);if(firstList.length>=20)break;}
    if(firstList.length===0)firstList.push(round3(f.lo));
    for(const first of firstList){
      hyps.push({lineId:f.id,p:round3(p),q:round3(mod(first-f.lo,p)),first,tau:round3(tau),slots:makeSlots(frameForSlots,p,first)});
    }
  }
  const seen=new Set(),out=[];
  for(const h of hyps){const k=`${h.p}|${h.first}`;if(!seen.has(k)){seen.add(k);out.push(h);}}
  return {hypotheses:out,candidateCount:cand.length};
}

// 线内线性匹配（诊断/单元测试用；全局求解走 matching.js）。
export function matchHypothesis(h,avail){
  const bestByOrd=new Map();const tieByOrd=new Map();
  for(const [pid,c] of avail){
    const k=Math.round((c.s-h.first)/h.p);const slot=h.slots[k];
    if(!slot)continue;
    const d=Math.abs(c.s-slot.s);if(d>h.tau+1e-9)continue;
    const d2=round6(d*d);const cur=bestByOrd.get(slot.ord);
    if(!cur||d2<cur.d2-1e-7){bestByOrd.set(slot.ord,{patchId:pid,d2});tieByOrd.set(slot.ord,[pid]);}
    else if(Math.abs(d2-cur.d2)<=1e-7){const arr=tieByOrd.get(slot.ord);if(!arr.includes(pid))arr.push(pid);}
  }
  const count=bestByOrd.size;
  const ss=round6([...bestByOrd.values()].reduce((s,a)=>s+a.d2,0));
  const ords=[...bestByOrd.keys()].sort((a,b)=>a-b);
  let mappings=[[]];
  for(const ord of ords){
    const opts=tieByOrd.get(ord).map(pid=>({patchId:pid,ord,s:h.slots[ord-1].s,d2:bestByOrd.get(ord).d2,lineId:h.lineId}));
    const next=[];
    for(const m of mappings)for(const t of opts){if(next.length>48)break;next.push([...m,t]);}
    mappings=next;if(mappings.length>48)break;
  }
  return {count,ss,mappings};
}

function fingerprint(assignments,params){
  const a=assignments.map(x=>`${x.patchId}>${x.lineId}:${x.ord}`).sort().join('|');
  const p=params.map(x=>`${x.lineId}:${x.p}@${x.first}`).sort().join('|');
  return a+'#'+p;
}
function solutionFromMatch(G,params){
  const assignments=[...G.matching.values()].map(e=>({patchId:e.patchId,lineId:e.lineId,ord:e.ord,s:e.s,d2:e.d2}));
  return {assignments,params,count:G.count,ss:G.ss,fingerprint:fingerprint(assignments,params)};
}

export function solveSheet(lines,incidences,o){
  const lineById=new Map(lines.map(f=>[f.id,f]));
  const incByLine=new Map(lines.map(f=>[f.id,[]]));
  const patchInfo=new Map();const patchLines=new Map();
  const pen=incidences.filter(i=>i.penetrates);
  for(const inc of pen){
    incByLine.get(inc.lineId)?.push(inc);
    if(!patchInfo.has(inc.patchId))patchInfo.set(inc.patchId,{s:inc.s,centroid:inc.centroid,area:inc.area});
    if(!patchLines.has(inc.patchId))patchLines.set(inc.patchId,new Set());
    patchLines.get(inc.patchId).add(inc.lineId);
  }
  const hypByLine=new Map();
  for(const f of lines) hypByLine.set(f.id,lineHypotheses(f,incidences,o).hypotheses);

  // 每条线的最优网格假设（全候选下线内字典序最优；收集并列假设）
  const bestHyps=new Map();
  for(const f of lines){
    const avail=new Map();
    for(const i of incByLine.get(f.id)) if(!avail.has(i.patchId)) avail.set(i.patchId,{s:i.s});
    let best=null;const ties=[];
    for(const h of hypByLine.get(f.id)){
      const r=matchHypothesis(h,avail);
      const cand={h,count:r.count,ss:r.ss};
      if(!best||cand.count>best.count||(cand.count===best.count&&cand.ss<best.ss)){best=cand;ties.length=0;ties.push(cand);}
      else if(cand.count===best.count&&Math.abs(cand.ss-best.ss)<=SS_EPS)ties.push(cand);
    }
    bestHyps.set(f.id,ties.slice(0,3).map(c=>c.h));
  }
  // 并列网格组合（通常每线唯一）
  const combos=[new Map()];
  for(const f of lines){
    const hs=bestHyps.get(f.id);const next=[];
    for(const cm of combos)for(const h of hs){const m=new Map(cm);m.set(f.id,h);next.push(m);if(next.length>=8)break;}
    combos.length=0;combos.push(...next);if(combos.length>=8)break;
  }

  const patchIds=[...patchInfo.keys()].sort((a,b)=>a-b);
  let best=null; // {G,combo,edges,slotKeys,params}
  for(const combo of combos){
    const slotKeys=[];const params=[];
    for(const f of lines){const h=combo.get(f.id);slotKeys.push(...h.slots.map(s=>`${f.id}#${s.ord}`));
      params.push({lineId:f.id,p:h.p,first:h.first,tau:h.tau,hi:h.slots.length?h.slots[h.slots.length-1].s:f.hi});}
    const edges=[];
    for(const f of lines){
      const h=combo.get(f.id);
      for(const inc of incByLine.get(f.id)){
        const k=Math.round((inc.s-h.first)/h.p);const slot=h.slots[k];
        if(!slot)continue;const d=Math.abs(inc.s-slot.s);
        if(d>h.tau+1e-9)continue;
        edges.push({patchId:inc.patchId,lineId:f.id,ord:slot.ord,s:slot.s,d2:round6(d*d)});
      }
    }
    const G=solveGlobalMatching(edges,patchIds,slotKeys);
    const cand={G,combo,edges,slotKeys,params};
    if(!best||G.count>best.G.count||(G.count===best.G.count&&G.ss<best.G.ss))best=cand;
  }

  const {G,edges,slotKeys,params}=best;
  const baseline=solutionFromMatch(G,params);
  const reps=[baseline];const seenFp=new Set([baseline.fingerprint]);

  // 边/点竞争度
  const patchDegree=new Map(),slotDegree=new Map();
  for(const e of edges){patchDegree.set(e.patchId,(patchDegree.get(e.patchId)??0)+1);
    const sk=`${e.lineId}#${e.ord}`;slotDegree.set(sk,(slotDegree.get(sk)??0)+1);}
  const contestedPatch=new Set();
  for(const [pid,d] of patchDegree) if(d>=2) contestedPatch.add(pid);
  const blockedBaseline=new Set();
  let exclusionRuns=0;
  for(const e of G.matching.values()){
    const sk=`${e.lineId}#${e.ord}`;
    const contested=patchDegree.get(e.patchId)>=2||slotDegree.get(sk)>=2;
    if(!contested)continue;
    if(exclusionRuns>=60)break;
    exclusionRuns++;
    const key=`${e.patchId}|${e.lineId}|${e.ord}`;
    const G2=solveGlobalMatching(edges,patchIds,slotKeys,{blockEdgeKey:new Set([key])});
    const worse=G2.count<G.count||(G2.count===G.count&&G2.ss>G.ss+(o.ssTol??0.5));
    if(!worse){
      blockedBaseline.add(key);
      const sol2=solutionFromMatch(G2,params);
      if(!seenFp.has(sol2.fingerprint)){seenFp.add(sol2.fingerprint);reps.push(sol2);}
    }
  }
  // 同时剔除所有“非强制”基线原子，给出另一组全局替代（平衡严格平局的证据票数）
  if(blockedBaseline.size){
    const G3=solveGlobalMatching(edges,patchIds,slotKeys,{blockEdgeKey:blockedBaseline});
    if(G3.count===G.count&&Math.abs(G3.ss-G.ss)<=(o.ssTol??0.5)){
      const sol3=solutionFromMatch(G3,params);
      if(!seenFp.has(sol3.fingerprint)){seenFp.add(sol3.fingerprint);reps.push(sol3);}
    }
  }

  const result=summarize({reps,lines,hypByLine,patchInfo,patchLines,contestedPatch,incidences,
    bestCount:G.count,bestSS:G.ss,exclusionRuns});
  result.matching=G;result.edges=edges;result.params=params;
  return result;
}

function summarize(ctx){
  const {reps,lines,hypByLine,patchInfo,patchLines,contestedPatch,incidences,bestCount,bestSS}=ctx;
  const atomVotes=new Map();const patchAtoms=new Map();const paramVotes=new Map();
  for(const sol of reps){
    for(const a of sol.assignments){
      const key=`${a.patchId}|${a.lineId}|${a.ord}`;
      if(!atomVotes.has(key))atomVotes.set(key,{...a,votes:0});
      atomVotes.get(key).votes++;
      if(!patchAtoms.has(a.patchId))patchAtoms.set(a.patchId,new Set());
      patchAtoms.get(a.patchId).add(key);
    }
    for(const p of sol.params){
      if(!paramVotes.has(p.lineId))paramVotes.set(p.lineId,new Map());
      const pk=`${p.p}@${p.first}@${p.tau}`;
      paramVotes.get(p.lineId).set(pk,(paramVotes.get(p.lineId).get(pk)??0)+1);
    }
  }
  const N=reps.length;
  const commonAtoms=[...atomVotes.values()].filter(a=>a.votes===N);
  const ambiguous=[];
  for(const pid of contestedPatch){
    const evidenceMap=new Map();let assignedIn=0;
    reps.forEach(sol=>{
      const a=sol.assignments.find(x=>x.patchId===pid);
      if(a){assignedIn++;const k=`${a.patchId}|${a.lineId}|${a.ord}`;
        if(!evidenceMap.has(k))evidenceMap.set(k,{atom:a,votes:0});
        evidenceMap.get(k).votes++;}
    });
    const distinct=[...evidenceMap.values()];
    if(distinct.length>1||assignedIn<N){
      const info=patchInfo.get(pid);
      ambiguous.push({patchId:pid,centroid:info?.centroid??null,area:info?.area??null,
        candidateLines:[...(patchLines.get(pid)??[])],
        evidence:distinct.map(e=>({lineId:e.atom.lineId,ord:e.atom.ord,s:e.atom.s,d2:e.atom.d2,votes:e.votes})),
        assignedInOptima:assignedIn,totalOptima:N});
    }
  }
  const lineParams=[];
  for(const f of lines){
    const votes=paramVotes.get(f.id)??new Map();
    const entries=[...votes.entries()].map(([k,v])=>({key:k,votes:v})).sort((a,b)=>b.votes-a.votes);
    const common=entries.length===1?entries[0]:null;
    let p=null,first=null,tau=null;
    if(common)[p,first,tau]=common.key.split('@').map(Number);
    lineParams.push({lineId:f.id,label:f.label,family:f.family,role:[...f.roles][0],
      pCommon:p,firstCommon:first,tauCommon:tau,
      hiCommon:reps[0]?.params.find(pp=>pp.lineId===f.id)?.hi??f.hi,
      paramAlternatives:entries,
      hypotheses:(hypByLine.get(f.id)??[]).map(h=>({p:h.p,first:h.first,tau:h.tau,slots:h.slots.length}))});
  }
  return {
    optimum:{count:bestCount,ss:bestSS,solutionCount:reps.length,capped:false,enumerated:reps.length,
      relevantCrossCount:contestedPatch.size},
    optima:reps,commonAtoms,commonAtomKeys:new Set(commonAtoms.map(a=>`${a.patchId}|${a.lineId}|${a.ord}`)),
    ambiguous,lineParams,relevantCross:[...contestedPatch],crossPatches:[...contestedPatch],
    candidatesByLine:Object.fromEntries(lines.map(f=>[f.id,incidences.filter(i=>i.lineId===f.id)])),
    patchInfo:Object.fromEntries(patchInfo)
  };
}
