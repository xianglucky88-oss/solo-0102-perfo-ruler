// 亮度门限、四连通亮片提取，以及“连续贯穿条带两侧指定深度”候选判定。
import {percentile} from '../percentile.js';
import {atS,projectS,perpD} from './geom.js';

export function bilinear(gray,w,h,x,y){
  if(x<0||y<0||x>w-1||y>h-1) return null;
  const x0=Math.floor(x),y0=Math.floor(y),x1=Math.min(x0+1,w-1),y1=Math.min(y0+1,h-1);
  const fx=x-x0,fy=y-y0;
  const at=(xx,yy)=>gray[yy*w+xx];
  const top=at(x0,y0)+(at(x1,y0)-at(x0,y0))*fx;
  const bot=at(x0,y1)+(at(x1,y1)-at(x0,y1))*fx;
  return top+(bot-top)*fy;
}

// 由所有条带走廊内的像素灰度估计门限（p10/p90 分位 + 系数），或使用显式门限。
export function computeGate(gray,w,h,lines,o){
  if(o.gate!=null) return {gate:o.gate,dark:null,bright:null,sampleCount:0,source:'explicit'};
  const vals=[];
  for(const f of lines){
    const pf=f.probe??f;
    for(let s=pf.lo??0;s<=(pf.hi??pf.length);s+=1){
      for(let d=-o.bandHalf;d<=o.bandHalf+1e-6;d+=1){
        const p=atS(pf,s,d);
        if(p[0]>=0&&p[1]>=0&&p[0]<=w-1&&p[1]<=h-1) vals.push(gray[Math.round(p[1])*w+Math.round(p[0])]);
      }
    }
  }
  const dark=percentile(vals,.1),bright=percentile(vals,.9);
  return {gate:dark+o.gateFraction*(bright-dark),dark,bright,sampleCount:vals.length,source:'percentile'};
}

// 整幅（或 ROI）四连通亮片标记；返回质心、面积、包围盒。
export function labelComponents(gray,w,h,gate,minArea){
  const N=w*h;
  const lab=new Int32Array(N).fill(-1);
  const comps=[];
  const stack=[];
  for(let i=0;i<N;i++){
    if(gray[i]<gate||lab[i]!==-1) continue;
    const id=comps.length;
    let sx=0,sy=0,area=0,x0=w,y0=h,x1=0,y1=0;
    lab[i]=id;stack.length=0;stack.push(i);
    while(stack.length){
      const k=stack.pop();const x=k%w,y=(k/w)|0;
      sx+=x;sy+=y;area++;
      if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;
      // 四邻域
      if(x>0){const j=k-1;if(gray[j]>=gate&&lab[j]===-1){lab[j]=id;stack.push(j);}}
      if(x<w-1){const j=k+1;if(gray[j]>=gate&&lab[j]===-1){lab[j]=id;stack.push(j);}}
      if(y>0){const j=k-w;if(gray[j]>=gate&&lab[j]===-1){lab[j]=id;stack.push(j);}}
      if(y<h-1){const j=k+w;if(gray[j]>=gate&&lab[j]===-1){lab[j]=id;stack.push(j);}}
    }
    if(area>=minArea) comps.push({id,index:id,cx:sx/area,cy:sy/area,area,bbox:[x0,y0,x1,y1]});
  }
  return comps;
}

// 候选硬条件：亮片质心落在条带走廊内，且在质心沿程附近存在一个沿列，
// 使门限以上灰度从法向 -probeDepth 到 +probeDepth 连续贯穿（采样步长 0.5px）。
export function depthPenetrates(gray,w,h,f,centroidS,probeDepth,gate){
  for(let t=Math.round(centroidS)-2;t<=Math.round(centroidS)+2;t+=1){
    let ok=true;
    for(let d=-probeDepth;d<=probeDepth+1e-9;d+=0.5){
      const p=atS(f,t,d);
      const v=bilinear(gray,w,h,p[0],p[1]);
      if(v===null||v<gate){ok=false;break;}
    }
    if(ok) return {ok:true,t};
  }
  return {ok:false,t:null};
}

// 为每条线生成候选亮片关联（同一亮片可关联多条线）。
export function buildIncidences(gray,w,h,lines,comps,o,gate){
  const incidences=[]; // {lineId, patchId, s, perp, penetrate, depthT}
  for(const f of lines){
    const pf=f.probe??f;
    for(const c of comps){
      const cp=[c.cx,c.cy];
      const s=projectS(pf,cp);
      const pd=perpD(pf,cp);
      if(!Number.isFinite(s)||!Number.isFinite(pd)) continue;
      if(Math.abs(pd)>o.bandHalf+1) continue;
      // 质心沿程需在线段范围附近（含一个容差与探测窗口）
      if(s<f.lo-o.toleranceMax-4||s>f.hi+o.toleranceMax+4) continue;
      const pen=depthPenetrates(gray,w,h,pf,s,o.probeDepth,gate);
      incidences.push({lineId:f.id,patchId:c.id,s:Math.round(s*1000)/1000,perp:Math.round(pd*100)/100,
        centroid:[Math.round(c.cx*100)/100,Math.round(c.cy*100)/100],area:c.area,bbox:c.bbox,
        penetrates:pen.ok,depthT:pen.t});
    }
  }
  return incidences;
}
