// 从“全部最优解”汇总只在各最优解间共同确定的读数：
// 确认归属、确认漏孔（全程可读且无待核开口）、邻孔间距、二十毫米齿数、
// 各枚票面四边孔数与整版/联票去重孔数；歧义项附两组证据，不强行确认。
import {makeSlots} from './optimizer.js';
import {intervalReadable} from './lines.js';
import {atS} from './geom.js';
import {clipConvex,polygonArea} from './geom.js';

const SIDE_NAMES=['上边','右边','下边','左边'];

export function deriveReadings({input,scale,o,lines,strips,solve,faces}){
  const ppm=scale.pixelsPerMm;
  const lineById=new Map(lines.map(f=>[f.id,f]));
  const stripById=new Map([...strips].map(([id,st])=>[id,st]));

  // 边 → 冲齿线区间 索引（每个票面的每条边对应一个聚类成员）
  const edgeIndex=new Map();
  for(const f of lines) for(const m of f.members){
    edgeIndex.set(`${m.faceId}#${m.edgeIndex}`,{lineId:f.id,sLo:m.sLo,sHi:m.sHi,label:m.label,reversed:m.reversed});
  }
  const orderedFaces=faces.map(fc=>{
    // 复用输入顺序（运行前已由 buildLineClusters 内部 orderCorners 校验过凸序）
    return {id:fc.id,role:fc.role,corners:fc.corners};
  });

  // 跨对象票面重叠（更正依据）：仅统计不同 role 且面积显著的凸交
  const overlaps=[];
  for(let i=0;i<orderedFaces.length;i++)for(let j=i+1;j<orderedFaces.length;j++){
    const a=orderedFaces[i],b=orderedFaces[j];
    if(a.role===b.role) continue;
    const poly=clipConvex(a.corners,b.corners);
    if(poly.length>=3){const area=polygonArea(poly);if(area>20)overlaps.push({faceA:a.id,roleA:a.role,faceB:b.id,roleB:b.role,
      area:Math.round(area),polygon:poly.map(p=>p.map(v=>Math.round(v*100)/100))});}
  }

  // 每个解的 (lineId,ord)->slot s 与赋值
  const solViews=solve.optima.map(sol=>{
    const slotPos=new Map();
    for(const p of sol.params){const f=lineById.get(p.lineId);if(!f)continue;
      for(const sl of makeSlots(f,p.p,p.first)) slotPos.set(`${p.lineId}#${sl.ord}`,sl.s);}
    const assignBySlot=new Map();
    for(const a of sol.assignments) assignBySlot.set(`${a.lineId}#${a.ord}`,a);
    return {sol,slotPos,assignBySlot};
  });

  // 所有最优解共有的确认齿位（用于漏孔的邻齿签名判定）
  const commonOrdByLine=new Map();
  for(const a of solve.commonAtoms){
    if(!commonOrdByLine.has(a.lineId))commonOrdByLine.set(a.lineId,new Set());
    commonOrdByLine.get(a.lineId).add(a.ord);
  }

  // 每条线的共识参数与齿位状态
  const lineReadings=[];
  const confirmedMissing=[];
  const pendingOpenings=[];
  const crossOpenings=[];
  const tauByLine=new Map();
  for(const lp of solve.lineParams){
    const f=lineById.get(lp.lineId);
    const paramCommon=lp.pCommon!=null;
    const altKey=lp.paramAlternatives[0]?.key??'';
    const [altP,altFirst,altTau]=altKey.split('@').map(Number);
    const p=lp.pCommon??altP;
    const first=lp.firstCommon??altFirst;
    const tau=lp.tauCommon??altTau;
    tauByLine.set(f.id,tau);
    const slotFrame=(paramCommon&&lp.hiCommon!=null)?{...f,hi:lp.hiCommon}:f;
    const slots=paramCommon?makeSlots(slotFrame,p,first):[];
    const slotStates=[];
    for(const sl of slots){
      const key=`${f.id}#${sl.ord}`;
      const perSol=solViews.map(v=>v.assignBySlot.get(key)??null);
      const filled=perSol.filter(Boolean);
      const patchVotes=new Map();
      for(const a of filled) patchVotes.set(a.patchId,(patchVotes.get(a.patchId)??0)+1);
      const commonPatch=[...patchVotes.entries()].filter(([,v])=>v===solve.optima.length).map(([pid])=>pid);
      const xy=atS(f,sl.s);
      const base={lineId:f.id,ord:sl.ord,s:sl.s,x:Math.round(xy[0]*100)/100,y:Math.round(xy[1]*100)/100};
      if(commonPatch.length===1){
        const atom=solve.commonAtoms.find(a=>a.patchId===commonPatch[0]&&a.lineId===f.id&&a.ord===sl.ord);
        slotStates.push({...base,status:'confirmed-hole',patchId:commonPatch[0],d2:atom?.d2??null,
          centroid:solve.patchInfo[commonPatch[0]]?.centroid??null});
        continue;
      }
      if(filled.length>0){
        slotStates.push({...base,status:'ambiguous-slot',
          evidence:[...patchVotes.entries()].map(([pid,v])=>({patchId:pid,votes:v,centroid:solve.patchInfo[pid]?.centroid??null}))});
        continue;
      }
      // 全最优解均空槽 → 漏孔/待核判定
      const st=stripById.get(f.id);
      const readable=st?intervalReadable(st,sl.s-p*0.6,sl.s+p*0.6):true;
      // 漏孔邻域证据窗放宽到约 0.6 节距：交会处多孔合并亮片的质心可能偏离单个齿位，
      // 这类邻接证据一律转“待核/交会开口”，不冒认漏孔。
      const evidenceWindow=Math.max(tau+0.6,p*0.6);
      const nearCands=solve.candidatesByLine[f.id].filter(c=>c.penetrates&&Math.abs(c.s-sl.s)<=evidenceWindow);
      const ambiguousNear=nearCands.filter(c=>solve.ambiguous.some(am=>am.patchId===c.patchId));
      const consensusElsewhere=nearCands.filter(c=>!solve.ambiguous.some(am=>am.patchId===c.patchId));
      if(!readable){
        const iv=st?.unreadableIntervals.find(iv2=>sl.s>=iv2.s0-1&&sl.s<=iv2.s1+1);
        pendingOpenings.push({...base,kind:'unreadable',interval:iv??null,reason:'齿位邻域存在不可读段（遮挡/出界），开口待核'});
        slotStates.push({...base,status:'pending-unreadable'});
      }else if(ambiguousNear.length){
        pendingOpenings.push({...base,kind:'attribution-pending',
          patches:ambiguousNear.map(c=>c.patchId),reason:'邻近亮片的跨线归属在最优解间不唯一'});
        slotStates.push({...base,status:'pending-attribution'});
      }else if(nearCands.length){
        // 邻近存在达候选亮片，但全部最优解一致把它归给别的冲齿线（交会亮片）：
        // 本齿位没有独立亮片证据，按保守规则报“交会开口”，不确认漏孔。
        const ownerVotes=nearCands.map(c=>{
          const owners=solve.optima.map(sol=>sol.assignments.find(a=>a.patchId===c.patchId)?.lineId??null);
          const uniq=[...new Set(owners)];
          return {patchId:c.patchId,s:c.s,consensusOwner:uniq.length===1?uniq[0]:null,owners};
        });
        crossOpenings.push({...base,kind:'cross-opening',nearby:ownerVotes,
          reason:'齿位邻域亮片经整版最优解释一致归属其他冲齿线，本线齿位无独立证据'});
        slotStates.push({...base,status:'cross-opening',nearby:ownerVotes});
      }else{
        // 无“达深度门限”的合格候选：再查条带探测走廊内是否存在任意四连通亮片关联
        // （交会合并亮片可能未通过本条线的双侧贯穿测试，但仍是待核证据）。
        const blobWindow=p*0.7;
        const nearbyBlob=solve.candidatesByLine[f.id].some(c=>
          Math.abs(c.s-sl.s)<=blobWindow&&Math.abs(c.perp)<=o.probeDepth+1.2&&c.area>=o.minArea);
        const commonOrds=commonOrdByLine.get(f.id);
        const singleGap=commonOrds&&commonOrds.has(sl.ord-1)&&commonOrds.has(sl.ord+1);
        if(nearbyBlob){
          pendingOpenings.push({...base,kind:'merged-evidence',
            reason:'齿位附近探测走廊内存在亮片（可能为交会/合并证据），开口待核'});
          slotStates.push({...base,status:'pending-merged'});
        }else if(singleGap){
          // 全程可读、邻域无任何亮片证据、且前后相邻齿位均为共识确认孔 → 确认单齿漏孔
          confirmedMissing.push({...base,kind:'confirmed-missing',step:2});
          slotStates.push({...base,status:'confirmed-missing'});
        }else{
          pendingOpenings.push({...base,kind:'evidence-gap',
            reason:'空齿位两侧不都是共识确认孔（序列端点/证据断裂），开口待核'});
          slotStates.push({...base,status:'pending-gap'});
        }
      }
    }
    // 邻孔间距（仅确认孔，按质心沿线位置）
    const holes=slotStates.filter(s=>s.status==='confirmed-hole')
      .map(s=>({ord:s.ord,slotS:s.s,patchS:solve.patchInfo[s.patchId]?.s??s.s,patchId:s.patchId}))
      .sort((a,b)=>a.ord-b.ord);
    const pairs=[];
    for(let i=1;i<holes.length;i++){
      const a=holes[i-1],b=holes[i];
      if(b.ord-a.ord===1){
        const d=Math.abs(b.patchS-a.patchS);
        pairs.push({ordA:a.ord,ordB:b.ord,distancePx:Math.round(d*100)/100,distanceMm:Math.round(d/ppm*100)/100,
          step:1,conforms:Math.abs(d-p)<=Math.max(1.2,p*0.18)});
      }
    }
    const pairDist=pairs.map(q=>q.distancePx).sort((a,b)=>a-b);
    const medianPair=pairDist.length?pairDist[pairDist.length>>1]:null;
    // 缺齿跨距（确认漏孔两侧确认孔的序数差）
    const missingSpans=confirmedMissing.filter(m=>m.lineId===f.id).map(m=>{
      const before=holes.filter(h=>h.ord<m.ord).at(-1);
      const after=holes.filter(h=>h.ord>m.ord).at(0);
      if(!before||!after)return null;
      const ordStep=after.ord-before.ord;
      const d=Math.abs(after.patchS-before.patchS);
      return {missingOrd:m.ord,between:`${before.ord}-${after.ord}`,ordStep,spanPx:Math.round(d*100)/100,
        expectedPx:Math.round(ordStep*p*100)/100,matches:Math.abs(d-ordStep*p)<=Math.max(1.5,ordStep*p*0.15)};
    }).filter(Boolean);
    const gauge=paramCommon?Math.round(20*ppm/p*100)/100:null;
    lineReadings.push({
      lineId:f.id,label:f.label,role:[...f.roles][0],family:f.family,internal:!!f.internal,
      frame:{o:f.o,u:f.u,n:f.n,lo:f.lo,hi:f.hi,length:f.length},
      pitch:p,first,tau,parameterConsensus:paramCommon,
      pitchAlternatives:[...new Set(lp.hypotheses.map(h=>h.p))].sort((a,b)=>a-b),
      startAlternatives:lp.hypotheses.filter(h=>h.p===p).map(h=>h.first),
      tolerancePx:tau,gaugeHolesPer20mm:gauge,pixelsPerMm:ppm,
      slotCount:slots.length,confirmedHoleCount:holes.length,
      assignedCountByOptima:solve.optima.map(sol=>sol.assignments.filter(a=>a.lineId===f.id).length),
      neighborPairs:pairs,medianNeighborPx:medianPair==null?null:Math.round(medianPair*100)/100,
      missingSpans,
      unreadableRegions:stripById.get(f.id)?.unreadableRegions??[],
      slotStates
    });
  }

  // 各票面四边计数（逐解分布 → 一致才确认）
  const stampCounts=orderedFaces.map(fc=>{
    const sides=SIDE_NAMES.map((name,i)=>{
      const idx=edgeIndex.get(`${fc.id}#${i}`);
      if(!idx) return {side:name,edgeIndex:i,lineId:null,countsByOptima:[],confirmedCount:0,unanimous:false};
      const edgeTol=tauByLine.get(idx.lineId)??2.5;
      const countsByOptima=solViews.map(v=>{
        let n=0;
        for(const a of v.sol.assignments){
          if(a.lineId!==idx.lineId)continue;
          const s=v.slotPos.get(`${a.lineId}#${a.ord}`);
          if(s==null)continue;
          if(s>=idx.sLo-edgeTol&&s<=idx.sHi+edgeTol)n++;
        }
        return n;
      });
      const unanimous=new Set(countsByOptima).size===1;
      const confirmedCount=countsByOptima[0]??0;
      // 影响该边读数的歧义亮片
      const affected=solve.ambiguous.filter(am=>am.evidence.some(e=>e.lineId===idx.lineId))
        .map(am=>({patchId:am.patchId,centroid:am.centroid,lineId:idx.lineId}));
      return {side:name,edgeIndex:i,lineId:idx.lineId,interval:[idx.sLo,idx.sHi],
        countsByOptima,confirmedCount:unanimous?confirmedCount:null,unanimous,affectedAmbiguous:affected};
    });
    const totalsByOptima=solViews.map((_,si)=>sides.reduce((sum,sd)=>sum+(sd.countsByOptima[si]??0),0));
    const totalUnanimous=new Set(totalsByOptima).size===1;
    return {faceId:fc.id,role:fc.role,corners:fc.corners,
      sides,totalByOptima:totalsByOptima,
      totalConfirmed:totalUnanimous?totalsByOptima[0]:null,totalUnanimous};
  });

  // 对象级去重孔数（每个亮片全局最多归一次；按归属线角色归类）
  const objectTotals=solve.optima.map(sol=>{
    const byRole={sheet:new Set(),strip:new Set(),other:new Set()};
    for(const a of sol.assignments){const f=lineById.get(a.lineId);const role=f?[...f.roles][0]:'other';
      (byRole[role]??byRole.other).add(a.patchId);}
    return {sheet:byRole.sheet.size,strip:byRole.strip.size,other:byRole.other.size,total:sol.assignments.length};
  });
  const objectSummary={
    sheet:{values:objectTotals.map(t=>t.sheet),confirmed:new Set(objectTotals.map(t=>t.sheet)).size===1?objectTotals[0].sheet:null},
    strip:{values:objectTotals.map(t=>t.strip),confirmed:new Set(objectTotals.map(t=>t.strip)).size===1?objectTotals[0].strip:null},
    total:{values:objectTotals.map(t=>t.total),confirmed:new Set(objectTotals.map(t=>t.total)).size===1?objectTotals[0].total:null}
  };

  // 不可读区汇总
  const unreadableRegions=lineReadings.flatMap(l=>l.unreadableRegions.map(r=>({...r,lineLabel:l.label})));

  return {ppm,overlaps,lineReadings,stampCounts,objectSummary,objectTotals,
    confirmedMissing,pendingOpenings,crossOpenings,unreadableRegions,
    ambiguous:solve.ambiguous,commonAtomCount:solve.commonAtoms.length,
    optimum:solve.optimum};
}
