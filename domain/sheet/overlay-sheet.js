// 标注叠层 PNG：有序四角、冲齿线/共缝、确认归属亮片、歧义交会亮片两组证据、
// 不可读区、尺标端点。基于原始灰度生成 RGB 画布后绘制。
import {Canvas,grayCanvas} from './png.js';
import {atS} from './geom.js';

const C={
  lineSheet:[0,220,255],lineStrip:[255,180,0],seam:[255,255,255],
  confirmed:[0,255,120],ambA:[255,60,220],ambB:[255,230,0],
  unread:[255,60,60],corner:[120,255,255],ruler:[255,255,255],text:[255,255,255],dark:[0,0,0]
};

export function renderOverlay(gray,width,height,result,input){
  const cv=grayCanvas(gray,width,height);
  const {readings,lines,corners}=result;
  const scaleEndpoints=input?.scale;

  // 不可读区（红色框 + 框内水平 hatch）
  for(const u of readings.unreadableRegions){
    const [x0,y0,x1,y1]=u.bbox;
    cv.rect(x0,y0,x1,y1,[60,0,0]);
    for(let y=y0+4;y<y1;y+=6)cv.line(x0+1,y,x1-1,y,C.unread,1);
    cv.line(x0,y0,x1,y0,C.unread,2);cv.line(x0,y1,x1,y1,C.unread,2);
    cv.line(x0,y0,x0,y1,C.unread,2);cv.line(x1,y0,x1,y1,C.unread,2);
    cv.text(x0+2,Math.max(2,y0-10),u.lineId+'-U',C.unread,1);
  }

  // 票面有序四角
  for(const fc of corners.faces??[]){
    const pts=fc.corners;
    for(let i=0;i<4;i++)cv.line(pts[i][0],pts[i][1],pts[(i+1)%4][0],pts[(i+1)%4][1],fc.role==='sheet'?C.corner:[255,120,120],1);
    const labels=['TL','TR','BR','BL'];
    pts.forEach((p,i)=>{cv.rect(p[0]-3,p[1]-3,p[0]+3,p[1]+3,C.corner);cv.text(p[0]+5,p[1]-8,`${fc.id}${labels[i]}`,C.corner,1);});
  }
  if(corners.sheet){
    corners.sheet.forEach((p,i)=>{cv.circle(p[0],p[1],5,C.ruler);cv.text(p[0]+6,p[1]+6,['1 TL','2 TR','3 BR','4 BL'][i],C.text,1);});
  }

  // 冲齿线中心架
  for(const lr of readings.lineReadings){
    const f=lines.find(l=>l.id===lr.lineId);if(!f)continue;
    const col=lr.role==='sheet'?(lr.parameterConsensus?C.lineSheet:C.lineSheet):C.lineStrip;
    const a=atS(f.frame,0),b=atS(f.frame,f.frame.hi);
    cv.line(a[0],a[1],b[0],b[1],lr.internal?C.seam:col,1);
    const m=atS(f.frame,(f.frame.lo+f.frame.hi)/2);
    cv.text(m[0]+3,m[1]-3,`${lr.lineId} p${lr.pitch}`,lr.internal?C.seam:col,1);
  }

  // 确认孔（绿色小点，取各线共识确认槽位的亮片质心）
  for(const lr of readings.lineReadings){
    for(const st of lr.slotStates??[]){
      if(st.status==='confirmed-hole'&&st.centroid)cv.circle(st.centroid[0],st.centroid[1],2.2,C.confirmed,true);
    }
  }

  // 歧义亮片：双环 + 两组证据标签
  for(const am of readings.ambiguous){
    const [x,y]=am.centroid;
    cv.circle(x,y,7,C.ambA);cv.circle(x,y,9,C.ambB);
    cv.circle(x,y,2,C.dark,true);
    am.evidence.forEach((e,i)=>{
      const col=i===0?C.ambA:C.ambB;
      cv.text(x+11,y-10+i*10,`${am.patchId}:${e.lineId}#${e.ord} d2=${e.d2.toFixed(2)}`,col,1);
    });
  }

  // 尺标端点
  if(scaleEndpoints?.from&&scaleEndpoints?.to){
    cv.line(scaleEndpoints.from[0],scaleEndpoints.from[1]-8,scaleEndpoints.from[0],scaleEndpoints.from[1]+8,C.ruler,2);
    cv.line(scaleEndpoints.to[0],scaleEndpoints.to[1]-8,scaleEndpoints.to[0],scaleEndpoints.to[1]+8,C.ruler,2);
    cv.text(scaleEndpoints.from[0],scaleEndpoints.from[1]+10,`${scaleEndpoints.mm}mm`,C.ruler,1);
  }
  return cv;
}
