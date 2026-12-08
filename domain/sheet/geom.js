// 整版/联票共缝分析的几何基础：有序四角、有向边、直线坐标、共线聚类、多边形相交。
export const add=(a,b)=>[a[0]+b[0],a[1]+b[1]];
export const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
export const mul=(a,k)=>[a[0]*k,a[1]*k];
export const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
export const cross=(a,b)=>a[0]*b[1]-a[1]*b[0];
export const norm=a=>Math.hypot(a[0],a[1]);
export const dist=(a,b)=>norm(sub(a,b));
export const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
export const mod=(v,m)=>((v%m)+m)%m;

// 把任意四点整理为左上、右上、右下、左下（图像坐标 y 向下），并校验凸四边形。
export function orderCorners(points,label='票面四角'){
  if(!Array.isArray(points)||points.length!==4) throw new Error(`${label}须为四个点`);
  const pts=points.map(p=>[Number(p[0]),Number(p[1])]);
  const cx=pts.reduce((s,p)=>s+p[0],0)/4, cy=pts.reduce((s,p)=>s+p[1],0)/4;
  const ang=p=>Math.atan2(p[1]-cy,p[0]-cx);
  const sorted=[...pts].sort((a,b)=>ang(a)-ang(b));
  // 角度排序后从最靠上的点开始旋转到 TL 起序。
  let top=0;
  for(let i=1;i<4;i++) if(sorted[i][1]<sorted[top][1] || (Math.abs(sorted[i][1]-sorted[top][1])<1e-9 && sorted[i][0]<sorted[top][0])) top=i;
  const ordered=[0,1,2,3].map(k=>sorted[(top+k)%4]);
  for(let i=0;i<4;i++){
    const a=ordered[i],b=ordered[(i+1)%4],c=ordered[(i+2)%4];
    const cr=cross(sub(b,a),sub(c,b));
    if(!(cr>1e-6)) throw new Error(`${label}须按左上、右上、右下、左下围成凸四边形（第${i+1}边自交或反向）`);
  }
  return ordered.map(p=>[Math.round(p[0]*1000)/1000,Math.round(p[1]*1000)/1000]);
}

export function quadEdges(corners,{faceId=null,role=null}={}){
  return corners.map((a,i)=>{
    const b=corners[(i+1)%4];
    const size=dist(a,b);
    const u=mul(sub(b,a),1/size);
    return {id:`${faceId??'Q'}:e${i}`,faceId,role,index:i,label:['上边','右边','下边','左边'][i],a:[...a],b:[...b],size,u,normal:[-u[1],u[0]]};
  });
}

// 以 a 为原点、u 为沿线单位方向的冲齿线坐标架。s 为沿程像素，depth 为法向偏移。
export function lineFrame(a,b){
  const size=dist(a,b);
  const u=mul(sub(b,a),1/size);
  return {o:[...a],u,n:[-u[1],u[0]],length:size};
}
export const projectS=(f,p)=>dot(sub(p,f.o),f.u);
export const perpD=(f,p)=>dot(sub(p,f.o),f.n);
export const atS=(f,s,depth=0)=>add(add(f.o,mul(f.u,s)),mul(f.n,depth));

// 两条线段所在直线的夹角正弦与法向距离（用于共线判定）。
export function lineCoincidence(e1,e2,eps=2.5){
  const dir=e2.u;
  const sin=Math.abs(cross(e1.u,dir));
  if(sin>0.06) return null; // 夹角约 >3.4° 不视为重合
  // e2 的起点到 e1 直线的法向距离
  const d=Math.abs(cross(sub(e2.a,e1.a),e1.u));
  if(d>eps) return null;
  const s1a=0,s1b=e1.size;
  const tA=dot(sub(e2.a,e1.a),e1.u), tB=dot(sub(e2.b,e1.a),e1.u);
  const lo=Math.min(tA,tB),hi=Math.max(tA,tB);
  return {sin,d,lo,hi,reversed:dot(e1.u,e2.u)<0};
}

// Sutherland–Hodgman：用凸多边形 clip 裁剪 subject（均为 [x,y] 数组）。
export function clipConvex(subject,clip){
  let out=subject.map(p=>[...p]);
  for(let i=0;i<clip.length;i++){
    const a=clip[i],b=clip[(i+1)%clip.length];
    const inside=p=>cross(sub(b,a),sub(p,a))>=-1e-9;
    const input=out; out=[];
    if(!input.length) break;
    for(let j=0;j<input.length;j++){
      const P=input[j],Q=input[(j+1)%input.length];
      const Pi=inside(P),Qi=inside(Q);
      if(Pi) out.push(P);
      if(Pi!==Qi){
        const d=sub(Q,P);
        const den=cross(sub(b,a),d);
        if(Math.abs(den)>1e-12){
          const t=cross(sub(b,a),sub(a,P))/den;
          out.push(add(P,mul(d,clamp(t,0,1))));
        }
      }
    }
  }
  return out;
}
export function polygonArea(poly){
  let s=0;
  for(let i=0;i<poly.length;i++){const a=poly[i],b=poly[(i+1)%poly.length];s+=a[0]*b[1]-b[0]*a[1];}
  return Math.abs(s)/2;
}
export function pointInConvex(p,poly){
  for(let i=0;i<poly.length;i++){
    const a=poly[i],b=poly[(i+1)%poly.length];
    if(cross(sub(b,a),sub(p,a))<-1e-6) return false;
  }
  return true;
}

// 有限候选节距：由沿线亮片质心的间距生成（含跨齿间距 /k），聚类取中位。
export function pitchCandidates(positions,minP,maxP,{clusterTol=0.7,minSupport=2,maxCount=8}={}){
  const gaps=[];
  const s=[...positions].sort((a,b)=>a-b);
  for(let i=0;i<s.length;i++)for(let j=i+1;j<s.length;j++){
    const d=s[j]-s[i];
    if(d>maxP*4) break;
    for(let k=1;k<=4;k++){
      const p=d/k;
      if(p>=minP&&p<=maxP) gaps.push(p);
    }
  }
  gaps.sort((a,b)=>a-b);
  const clusters=[];
  for(const g of gaps){
    const c=clusters.find(c=>Math.abs(c.mean-g)<=clusterTol*(c.values.length?1:1));
    if(c){c.values.push(g);c.mean=c.values.reduce((a,b)=>a+b,0)/c.values.length;}
    else clusters.push({mean:g,values:[g]});
  }
  const usable=clusters.filter(c=>c.values.length>=minSupport)
    .map(c=>({p:Math.round(median(c.values)*100)/100,support:c.values.length}))
    .sort((a,b)=>b.support-a.support||a.p-b.p);
  const picked=[];
  for(const c of usable){
    if(picked.every(q=>Math.abs(q.p-c.p)>0.55)) picked.push(c);
    if(picked.length>=maxCount) break;
  }
  return picked;
}
function median(a){const s=[...a].sort((x,y)=>x-y);const m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2;}
