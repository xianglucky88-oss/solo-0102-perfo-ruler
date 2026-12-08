// 全局亮片↔齿位一对一匹配：字典序（先最大归属数，再最小沿线偏差平方和）。
// 用最小费用最大流（SPFA 处理负费用边）实现；费用编码 cost = round(d2*SCALE) - BIG，
// 每条真实归属贡献一个大负常数，故最小化总费用等价于先最大化匹配数、再最小化偏差平方和。
export const SS_SCALE=1e6;
export const BIG=1e12; // 远大于全部偏差平方和的缩放量级（< 1e10）

let edgeSeq=1;
function addEdge(graph,u,v,cap,cost){
  const f={to:v,rev:graph[v].length,cap,cost,id:edgeSeq++};
  const r={to:u,rev:graph[u].length,cap:0,cost:-cost,id:edgeSeq++};
  graph[u].push(f);graph[v].push(r);
  return f;
}

// edges: [{patchId,lineId,ord,s,d2}]；返回 {matching:Map(patchId->edge),count,ss,totalCost}
export function solveGlobalMatching(edges,patchIds,slotKeys,{blockEdgeKey=null}={}){
  const pidIndex=new Map(patchIds.map((p,i)=>[p,i]));
  const slotIndex=new Map(slotKeys.map((s,i)=>[s,i])); // `${lineId}#${ord}`
  const P=patchIds.length,S=slotKeys.length;
  const source=0,pBase=1,sBase=1+P,sink=sBase+S,N=sink+1;
  const graph=Array.from({length:N},()=>[]);
  const edgeRefs=[];
  for(let i=0;i<P;i++) addEdge(graph,source,pBase+i,1,0);
  for(let j=0;j<S;j++) addEdge(graph,sBase+j,sink,1,0);
  for(const e of edges){
    const pi=pidIndex.get(e.patchId);
    const sj=slotIndex.get(`${e.lineId}#${e.ord}`);
    if(pi===undefined||sj===undefined) continue;
    const key=`${e.patchId}|${e.lineId}|${e.ord}`;
    if(blockEdgeKey&&blockEdgeKey.has(key)) continue;
    const cost=Math.round(e.d2*SS_SCALE)-BIG;
    const ref=addEdge(graph,pBase+pi,sBase+sj,1,cost);
    edgeRefs.push({ref,e,key});
  }
  // SPFA 逐增广
  let flow=0,totalCost=0;
  const dist=new Array(N),prevV=new Array(N),prevE=new Array(N),inq=new Array(N);
  while(true){
    dist.fill(Infinity);inq.fill(0);
    dist[source]=0;const q=[source];inq[source]=1;let head=0;
    while(head<q.length){
      const u=q[head++];inq[u]=0;
      for(let ei=0;ei<graph[u].length;ei++){
        const ed=graph[u][ei];
        if(ed.cap<=0)continue;
        const nd=dist[u]+ed.cost;
        if(nd<dist[ed.to]-1e-9){
          dist[ed.to]=nd;prevV[ed.to]=u;prevE[ed.to]=ei;
          if(!inq[ed.to]){q.push(ed.to);inq[ed.to]=1;}
        }
      }
    }
    if(!Number.isFinite(dist[sink]))break;
    // 增广 1（容量均为 1）
    let v=sink;
    while(v!==source){const u=prevV[v],ei=prevE[v];const ed=graph[u][ei];ed.cap-=1;graph[v][ed.rev].cap+=1;totalCost+=ed.cost;v=u;}
    flow++;
  }
  const matching=new Map();
  for(const {ref,e,key} of edgeRefs){
    if(ref.cap===0) matching.set(e.patchId,{...e,key}); // 正向边剩余容量 0 → 已用
  }
  const ss=Math.max(0,(totalCost+flow*BIG)/SS_SCALE);
  return {matching,count:flow,ss:Math.round(ss*1e6)/1e6,totalCost};
}

// 由选定线假设构造全部合格原子边（每亮片在每条线网格内至多落一个齿位）。
export function buildGridEdges(lines,hypByLine,selected){
  // selected: Map lineId -> hypothesis
  const edges=[];
  for(const f of lines){
    const h=selected.get(f.id);if(!h)continue;
    const incAll=hypByLine._incByLine?.get(f.id)??[];
    for(const inc of incAll){
      if(!inc.penetrates)continue;
      const k=Math.round((inc.s-h.first)/h.p);
      const slot=h.slots[k];
      if(!slot)continue;
      const d=Math.abs(inc.s-slot.s);
      if(d>h.tau+1e-9)continue;
      edges.push({patchId:inc.patchId,lineId:f.id,ord:slot.ord,s:slot.s,d2:Math.round(d*d*1e6)/1e6});
    }
  }
  return edges;
}
