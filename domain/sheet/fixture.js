// 受控“同一透射图”素材生成器（确定性、带真值）：
//  整版：3 列 × 2 行邮票，边界落在同一 8px 晶格上；共用反向重合边（共缝），7 条冲齿线。
//  联票：旋转 26° 的三枚连票压在整版下排之上（票面重叠，需更正），6 条冲齿线，节距 7.6px。
//  取较大倾角使联票线与整版线均为陡交，交会亮片局部、可逐处归属（避免近于平行的长段耦合）。
//  尺标：60,628 → 460,628 = 400px = 80mm → 5 px/mm。
// 关键证据设计：
//   R  =(306,280)：SV1-k25 与 SH1-a27 精确共点（硬对称亮片，严格平局 → 歧义，两组证据）；
//   R2 =(522,280)：SV2-k25 与 SH1-a54 精确共点（第二条严格平局歧义）；
//   Q' =(306,400)：SV1-k40 真孔；联票 SE1 第10齿槽位于其沿向 1.8px 处并设计缺齿，
//                  全局 SS 最优一致归 SV1，SE1 该槽为“交会开口”而非确认漏孔；
//   P  =(482,478)：SH2-a49 外缘内缩真孔；联票 SE2 第16齿槽沿向偏 2.0px 且设计缺齿，同上一致归 SH2；
//   确认漏孔：SV0-k18=(92,224)（槽处 3x3 小亮点被面积/深度门限拒绝）、
//             SH1-a60=(570,280)（附近 8x2 窄亮条不贯穿两侧探测深度）；
//   不可读区：胶带 U1 覆盖 SV2 的 k27..k36（y296..368），这些开口一律待核，不确认漏孔。
import fs from 'node:fs';
import path from 'node:path';

export const SHEET_W=900, SHEET_H=660;
const PPM=5;
const P_SHEET=8, P_STRIP=7.6;
const ALPHA=26*Math.PI/180;
const U=[Math.cos(ALPHA),Math.sin(ALPHA)];      // 联票长边方向（右下）
const V=[-Math.sin(ALPHA),Math.cos(ALPHA)];     // 联票短边方向（左下）
const COL_X=[90,306,522,762];                   // 整版纵线晶格 x = 90 + 8*a (a=0,27,54,84)
const ROW_Y=[80,280,480];                       // 整版横线晶格 y = 80 + 8*b (b=0,25,50)
const QP=[306,400];                             // Q'：SV1 k40（y=80+8*40）

function rng(seed){let a=seed>>>0;return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}

export function buildFixture(){
  const W=SHEET_W,H=SHEET_H,rand=rng(20261208);
  // 联票原点：使 SE1(X=190) 的 Y=75 中线点恰好经过 Q'（几何对齐，缺齿偏移另设）。
  const STRIP_O=[QP[0]-190*U[0]-75*V[0], QP[1]-190*U[1]-75*V[1]];
  const smap=(X,Y)=>[STRIP_O[0]+X*U[0]+Y*V[0], STRIP_O[1]+X*U[1]+Y*V[1]];

  const gray=new Uint8Array(W*H);
  const setG=(x,y,g)=>{x=Math.round(x);y=Math.round(y);if(x>=0&&y>=0&&x<W&&y<H)gray[y*W+x]=Math.max(0,Math.min(255,Math.round(g)));};
  for(let y=0;y<H;y++)for(let x=0;x<W;x++) gray[y*W+x]=11+((x*3+y*7)%6)+Math.round((rand()-.5)*3);

  function fillPoly(poly,base,noise=3){
    let ymin=Infinity,ymax=-Infinity;for(const p of poly){ymin=Math.min(ymin,p[1]);ymax=Math.max(ymax,p[1]);}
    for(let y=Math.floor(ymin);y<=Math.ceil(ymax);y++){
      const xs=[];
      for(let i=0;i<poly.length;i++){
        const a=poly[i],b=poly[(i+1)%poly.length];
        if((a[1]<=y&&b[1]>y)||(b[1]<=y&&a[1]>y)){const t=(y-a[1])/(b[1]-a[1]);xs.push(a[0]+t*(b[0]-a[0]));}
      }
      xs.sort((a,b)=>a-b);
      for(let i=0;i+1<xs.length;i+=2)for(let x=Math.ceil(xs[i]);x<=Math.floor(xs[i+1]);x++) setG(x,y,base+(rand()-.5)*noise*2);
    }
  }
  function fillRect(x0,y0,x1,y1,base,noise=3){for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)setG(x,y,base+(rand()-.5)*noise*2);}
  function pointInPoly(p,poly){let inside=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if(((a[1]>p[1])!==(b[1]>p[1]))&&(p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]))inside=!inside;}return inside;}

  // 整版纸张与票面图案
  fillRect(COL_X[0],ROW_Y[0],COL_X[3],ROW_Y[2],87,4);
  const sheetFaces=[];
  for(let r=0;r<2;r++)for(let c=0;c<3;c++){
    const id=`S${r}${c}`;
    const corners=[[COL_X[c],ROW_Y[r]],[COL_X[c+1],ROW_Y[r]],[COL_X[c+1],ROW_Y[r+1]],[COL_X[c],ROW_Y[r+1]]];
    sheetFaces.push({id,role:'sheet',corners});
    fillRect(COL_X[c]+18,ROW_Y[r]+20,COL_X[c+1]-18,ROW_Y[r+1]-20,42,5);
    fillRect(COL_X[c]+30,ROW_Y[r]+34,COL_X[c+1]-30,ROW_Y[r+1]-34,58,4);
  }

  // 联票纸面（旋转）；与整版下排重叠处背景按双层纸压暗
  const stripCorners=[smap(0,0),smap(570,0),smap(570,150),smap(0,150)];
  const stripFaces=[];
  for(let c=0;c<3;c++){
    const X0=c*190,X1=(c+1)*190;
    stripFaces.push({id:`T${c}`,role:'strip',corners:[smap(X0,0),smap(X1,0),smap(X1,150),smap(X0,150)]});
  }
  fillPoly(stripCorners,87,4);
  for(let y=ROW_Y[1];y<=ROW_Y[2];y++)for(let x=COL_X[0];x<=COL_X[3];x++){
    if(pointInPoly([x,y],stripCorners)) gray[y*W+x]=52+Math.round((rand()-.5)*6);
  }
  for(let c=0;c<3;c++){
    const X0=c*190+20,X1=(c+1)*190-20,Y0=22,Y1=128;
    fillPoly([smap(X0,Y0),smap(X1,Y0),smap(X1,Y1),smap(X0,Y1)],40,5);
    fillPoly([smap(X0+12,Y0+12),smap(X1-12,Y0+12),smap(X1-12,Y1-12),smap(X0+12,Y1-12)],60,4);
  }

  // 胶带遮挡 SV2（x=522）k27..k36 对应 y296..368；胶带 y290..372
  fillRect(504,290,540,372,34,6);
  for(let y=290;y<=372;y+=6) fillRect(504,y,540,y+1,22,2);
  fillRect(504,290,507,372,26,2); fillRect(537,290,540,372,26,2);

  // 尺标
  fillRect(56,616,464,640,30,3);
  for(let k=0;k<=8;k++){const x=60+k*50;const major=k%2===0;fillRect(x-1,616,x+1,major?632:626,205,2);}
  fillRect(56,616,464,618,18,1); fillRect(56,638,464,640,18,1);

  // ---- 齿孔记录与共点合并 ----
  const holes=[];const byKey=new Map();
  function addHole(rec){
    const key=`${Math.round(rec.x*4)}_${Math.round(rec.y*4)}`;
    const ex=byKey.get(key);
    if(ex){ex.supports.push(...(rec.supports||[]));ex.coincident=true;ex.hard=true;return ex;}
    rec.id=`H${String(holes.length+1).padStart(3,'0')}`;
    holes.push(rec);byKey.set(key,rec);return rec;
  }
  function splat(h){
    const cx=h.x,cy=h.y,peak=h.peak??226,r=h.r??3.5;
    // 共点交会亮片：确定性对称硬核，保证整数中心质心严格落位（严格平局可被优化器客观复现）
    if(h.hard){
      for(let y=Math.floor(cy-5);y<=Math.ceil(cy+5);y++)for(let x=Math.floor(cx-5);x<=Math.ceil(cx+5);x++){
        if(x<0||y<0||x>=W||y>=H)continue;
        const d=Math.hypot(x-cx,y-cy);
        if(d<=3.3)gray[y*W+x]=232;
        else if(d<=4.6)gray[y*W+x]=Math.max(0,Math.round(232*Math.exp(-((d/3.2)**2)*1.1)));
      }
      return;
    }
    const R=Math.ceil(r*1.7);
    for(let y=Math.floor(cy-R);y<=Math.ceil(cy+R);y++)for(let x=Math.floor(cx-R);x<=Math.ceil(cx+R);x++){
      if(x<0||y<0||x>=W||y>=H)continue;
      const d=Math.hypot(x-cx,y-cy);
      if(d>R)continue;
      const prof=Math.exp(-((d/r)**2)*1.25);
      // 透射孔的亮度剖面固定（与下方纸层/重叠背景无关），保证门限亮核一致、可复现
      gray[y*W+x]=Math.max(0,Math.min(255,Math.round(87+(peak-87)*prof)));
    }
  }

  const sheetLines=[];
  const mulV=(a,k)=>[a[0]*k,a[1]*k];
  function sheetV(id,x,{k0=1,k1=49,missing=new Set(),occluded=new Set(),off=[0,0]}={}){
    const line={id,kind:'sheet-v',a:[x,ROW_Y[0]],b:[x,ROW_Y[2]],p:P_SHEET,q:0,slots:[]};
    for(let k=k0;k<=k1;k++){
      const s=P_SHEET*k,y=ROW_Y[0]+s;
      const hx=x+off[0],hy=y+off[1]; // 外缘线齿孔相对角边内缩 edgeInset
      line.slots.push({ord:k,s,x:hx,y:hy,k});
      if(missing.has(k)||occluded.has(k))continue;
      addHole({x:hx,y:hy,peak:228,r:3.0,tag:'sheet',supports:[`${id}:k${k}`]});
    }
    sheetLines.push(line);
  }
  function sheetH(id,y,{a0=1,a1=83,missing=new Set(),off=[0,0]}={}){
    const line={id,kind:'sheet-h',a:[COL_X[0],y],b:[COL_X[3],y],p:P_SHEET,q:0,slots:[]};
    for(let a=a0;a<=a1;a++){
      const s=P_SHEET*a,x=COL_X[0]+s;
      const hx=x+off[0],hy=y+off[1];
      line.slots.push({ord:a,s,x:hx,y:hy,a});
      if(missing.has(a))continue;
      addHole({x:hx,y:hy,peak:228,r:3.0,tag:'sheet',supports:[`${id}:a${a}`]});
    }
    sheetLines.push(line);
  }
  sheetV('SV0',COL_X[0],{missing:new Set([18]),off:[2,0]});          // 左外缘齿孔内缩至 x=92；(92,224) 漏孔
  sheetV('SV1',COL_X[1]);                                             // R k25=(306,280)、Q' k40=(306,400)
  sheetV('SV2',COL_X[2],{occluded:new Set([27,28,29,30,31,32,33,34,35,36])}); // 胶带十齿
  sheetV('SV3',COL_X[3],{off:[-2,0]});                                // 右外缘内缩至 x=760
  sheetH('SH0',ROW_Y[0],{off:[0,2]});                                 // 上外缘内缩至 y=82
  sheetH('SH1',ROW_Y[1],{missing:new Set([60])});                     // (570,280) 干净漏孔；R a27、R2 a54
  sheetH('SH2',ROW_Y[2],{off:[0,-2]});                                // 下外缘内缩至 y=478；P a49=(482,478)

  const stripLines=[];
  function stripLong(id,Y,q,off=[0,0]){
    const a=smap(0,Y),b=smap(570,Y);const line={id,kind:'strip-long',a,b,p:P_STRIP,q,slots:[]};
    for(let k=0;;k++){const s=q+P_STRIP*k;if(s>570)break;const ord=k+1;const p0=smap(s,Y);const pt=[p0[0]+off[0],p0[1]+off[1]];
      line.slots.push({ord,s,x:pt[0],y:pt[1]});
      addHole({x:pt[0],y:pt[1],peak:226,r:3.0,tag:'strip',supports:[`${id}:${ord}`]});}
    stripLines.push(line);
  }
  function stripTrans(id,X,q,missing=new Set(),off=[0,0]){
    const a=smap(X,0),b=smap(X,150);const line={id,kind:'strip-trans',a,b,p:P_STRIP,q,slots:[]};
    for(let k=0;;k++){const s=q+P_STRIP*k;if(s>150)break;const ord=k+1;const p0=smap(X,s);const pt=[p0[0]+off[0],p0[1]+off[1]];
      line.slots.push({ord,s,x:pt[0],y:pt[1]});
      if(missing.has(ord))continue;
      addHole({x:pt[0],y:pt[1],peak:226,r:3.0,tag:'strip',supports:[`${id}:${ord}`]});}
    stripLines.push(line);
  }
  stripLong('SL0',0,8,mulV(V,2));    // 上外缘向票内（+V）缩 2px
  stripLong('SL1',150,8,mulV(V,-2)); // 下外缘向票内（-V）缩 2px
  stripTrans('SE0',0,6,new Set(),mulV(U,2));  // 左端外缘向 +U 缩
  // Q' 交会：SE1 一个齿槽放在 Q' 沿 SE1 投影前方 delta 处并设为缺齿（不渲染），
  // 使 Q' 对 SE1 成为容差内但带非零沿偏差的候选；全局 SS 最优一致归 SV1。
  const crossResolved=[];
  {
    const X=190,A=smap(X,0),rel=[QP[0]-A[0],QP[1]-A[1]];
    const sQ=rel[0]*V[0]+rel[1]*V[1];
    const delta=1.8;
    const ordM=Math.max(2,Math.round((sQ-delta)/P_STRIP));
    const q=Math.round((sQ-delta-(ordM-1)*P_STRIP)*1000)/1000;
    stripTrans('SE1',X,q,new Set([ordM]));
    crossResolved.push({patchAt:QP,home:'SV1:k40',crossLine:'SE1',missingOrd:ordM,q,sProjection:Math.round(sQ*100)/100,alongOffset:delta});
  }
  // P 交会：先求 SE2 与 SH2 外缘内缩线 y=478 的交点，取最近 SH2 晶格槽 P，
  // 再把 SE2 一个齿槽放在 P 沿 SE2 投影前方 2.0px 并缺齿。
  {
    const X=380,A=smap(X,0);
    const yLine=ROW_Y[2]-2;
    const Yc=(yLine-A[1])/V[1];
    const xc=A[0]+V[0]*Yc;
    const a=Math.max(1,Math.min(83,Math.round((xc-COL_X[0])/8)));
    const P=[COL_X[0]+8*a,yLine];
    const rel=[P[0]-A[0],P[1]-A[1]];
    const sP=rel[0]*V[0]+rel[1]*V[1];
    const delta=2.0;
    const ordM=Math.max(2,Math.round((sP-delta)/P_STRIP));
    const q=Math.round((sP-delta-(ordM-1)*P_STRIP)*1000)/1000;
    stripTrans('SE2',X,q,new Set([ordM]));
    crossResolved.push({patchAt:P,home:`SH2:a${a}`,crossLine:'SE2',missingOrd:ordM,q,sProjection:Math.round(sP*100)/100,alongOffset:delta});
  }
  stripTrans('SE3',570,6,new Set(),mulV(U,-2)); // 右端外缘向 -U 缩

  // 先渲染普通孔，再渲染共点硬亮片，避免相邻孔剖面覆盖对称硬核（保证平局质心精确）
  for(const h of holes) if(!h.hard) splat(h);
  for(const h of holes) if(h.hard) splat(h);

  // 候选过滤反例（均在冲齿条带走廊内）
  for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++) setG(92+dx,224+dy,180+((dx+dy+4)%3)*10); // SV0 缺槽（内缩后 x=92）小亮点
  for(let x=566;x<=573;x++)for(let y=284;y<=285;y++) setG(x,y,190);                            // SH1 缺槽窄亮条
  for(const [sx,sy] of [[700,200],[200,560],[640,120]])
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++) setG(sx+dx,sy+dy,178+((dx+dy+4)%3)*12);

  // 不可读区真值
  const unreadable=[{id:'U1',type:'tape',bbox:[504,290,540,372],polygon:[[504,290],[540,290],[540,372],[504,372]],
    lines:['SV2'],interval:{line:'SV2',s0:210,s1:292},affectedOrds:[27,28,29,30,31,32,33,34,35,36]}];

  // 跨对象票面重叠多边形（更正依据）
  function clip(subject,clipPoly){
    let out=subject.map(p=>[...p]);
    for(let i=0;i<clipPoly.length;i++){
      const a=clipPoly[i],b=clipPoly[(i+1)%clipPoly.length];
      const inside=p=>cross2(a,b,p)>=-1e-9;
      const input=out;out=[];if(!input.length)break;
      for(let j=0;j<input.length;j++){const P=input[j],Q=input[(j+1)%input.length];const Pi=inside(P),Qi=inside(Q);
        if(Pi)out.push(P);
        if(Pi!==Qi){const d=[Q[0]-P[0],Q[1]-P[1]],e=[b[0]-a[0],b[1]-a[1]];const den=e[0]*d[1]-e[1]*d[0];
          if(Math.abs(den)>1e-12){const t=((a[0]-P[0])*d[1]-(a[1]-P[1])*d[0])/den;out.push([P[0]+d[0]*Math.max(0,Math.min(1,t)),P[1]+d[1]*Math.max(0,Math.min(1,t))]);}}}
    }
    return out;
  }
  function cross2(a,b,p){return (b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]);}
  function polyArea(p){let s=0;for(let i=0;i<p.length;i++){const a=p[i],b=p[(i+1)%p.length];s+=a[0]*b[1]-b[0]*a[1];}return Math.abs(s)/2;}
  const overlapPolygons=[];
  for(const sf of sheetFaces)for(const tf of stripFaces){
    const poly=clip(sf.corners,tf.corners);
    if(poly.length>=3&&polyArea(poly)>1) overlapPolygons.push({sheetFace:sf.id,stripFace:tf.id,area:Math.round(polyArea(poly)),
      polygon:poly.map(p=>p.map(v=>Math.round(v*100)/100))});
  }

  const input={
    version:1,width:W,height:H,gray:Array.from(gray),
    corners:[[COL_X[0],ROW_Y[0]],[COL_X[3],ROW_Y[0]],[COL_X[3],ROW_Y[2]],[COL_X[0],ROW_Y[2]]],
    scale:{from:[60,628],to:[460,628],mm:80},
    settings:{inset:2,halfWidth:1,margin:4,minimumContrast:32,threshold:.52,minWidth:1.5,maxWidth:6,minPitch:5,maxPitch:14},
    sheet:{ppm:PPM,
      probe:{bandHalf:5,probeDepth:2.0,gate:142,gateFraction:0.66,edgeInset:2,minArea:10,toleranceFactor:0.36,toleranceMin:1.8,toleranceMax:3.2,mergeGap:6,coincidentEps:2.5,unreadableMean:45,ssTol:1.0,maxOptima:4000},
      faces:[...sheetFaces.map(f=>({id:f.id,role:f.role,corners:f.corners})),
             ...stripFaces.map(f=>({id:f.id,role:f.role,corners:f.corners.map(p=>p.map(v=>Math.round(v*1000)/1000))}))]}
  };
  const truth={
    ppm:PPM,scale:{pixels:400,mm:80},
    sheetCorners:input.corners,
    stripCorners:stripCorners.map(p=>p.map(v=>Math.round(v*100)/100)),
    sheetFaces:sheetFaces.map(f=>({id:f.id,corners:f.corners})),
    stripFaces:stripFaces.map(f=>({id:f.id,corners:f.corners.map(p=>p.map(v=>Math.round(v*100)/100))})),
    lines:[...sheetLines,...stripLines].map(l=>({id:l.id,kind:l.kind,a:l.a,b:l.b,pitch:l.p,q:l.q,slotCount:l.slots.length,
      slots:l.slots.map(z=>({ord:z.ord,s:Math.round(z.s*100)/100,x:Math.round(z.x*100)/100,y:Math.round(z.y*100)/100}))})),
    holeRecords:holes.map(h=>({id:h.id,x:Math.round(h.x*100)/100,y:Math.round(h.y*100)/100,tag:h.tag,coincident:!!h.coincident,supports:h.supports})),
    confirmedMissing:[
      {line:'SV0',ord:18,k:18,x:92,y:224,noise:'3x3 亮点面积 9<minArea10 且不贯穿 ±2.0 深度'},
      {line:'SH1',ord:60,a:60,x:570,y:280,noise:'8x2 窄亮条法向不贯穿 ±2.0 探测深度'}
    ],
    occluded:unreadable[0],
    ambiguousTies:[
      {patchAt:[306,280],groups:['SV1:k25','SH1:a27'],note:'整版纵共缝与横共缝晶格精确交会，硬对称亮片，两归属目标值相同'},
      {patchAt:[522,280],groups:['SV2:k25','SH1:a54'],note:'胶带所在纵线与横共缝精确交会，同上严格平局'}
    ],
    crossResolved,
    negativeControls:'SV0 缺槽处 3x3 亮点（面积 9<10 且不贯穿 ±2.0）；SH1 缺槽旁 8x2 窄亮条（法向不贯穿）；3 个走廊外 3x3 亮斑；纸张颗粒噪声',
    unreadable,overlapPolygons
  };
  return {input,truth,gray};
}

// CLI 辅助：写出全部产物（供 tools/sheet-run.js 复用）。
export function writeFixtureOutputs(outDir=path.resolve(process.cwd(),'output')){
  fs.mkdirSync(outDir,{recursive:true});
  const {input,truth,gray}=buildFixture();
  fs.writeFileSync(path.join(outDir,'sheet-scan.json'),JSON.stringify(input));
  fs.writeFileSync(path.join(outDir,'truth.json'),JSON.stringify(truth,null,2));
  return {input,truth,gray,outDir};
}
