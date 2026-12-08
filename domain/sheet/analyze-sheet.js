// 整版/联票共缝透射图分析入口：扫描校验 → 尺标 → 有序四角/票面 → 共缝线聚类
// → 门限/亮片/深度候选 → 全局最优归属 → 共同读数与证据。
import {version} from '../../core/validation.js';
import {calibration} from '../scale.js';
import {sheetOptions} from './options.js';
import {buildLineClusters,sampleStrip} from './lines.js';
import {computeGate,labelComponents,buildIncidences} from './components.js';
import {solveSheet} from './optimizer.js';
import {deriveReadings} from './readings.js';

export function loadScan(input){
  version(input);
  const width=input.width,height=input.height;
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<16||height<16||width>4096||height>4096)
    throw new Error('扫描宽高须为 16..4096 的整数');
  if(!Array.isArray(input.gray)||input.gray.length!==width*height)
    throw new Error('灰度样本长度与图像尺寸不符');
  const gray=Uint8Array.from(input.gray,v=>{
    const n=Number(v);
    if(!Number.isInteger(n)||n<0||n>255) throw new Error('灰度值须为 0..255 整数');
    return n;
  });
  return {width,height,gray};
}

export function analyzeSheet(input){
  const scan=loadScan(input);
  const o=sheetOptions(input);
  const scale=calibration(input.scale,scan); // {pixels,mm,pixelsPerMm}
  const faces=input.sheet?.faces;
  if(!Array.isArray(faces)||faces.length<1) throw new Error('sheet.faces 须给出各票面有序四角（左上、右上、右下、左下）');

  const lines=buildLineClusters(faces,o);
  const strips=new Map();
  for(const f of lines) strips.set(f.id,sampleStrip(scan.gray,scan.width,scan.height,f,o));

  const gateInfo=computeGate(scan.gray,scan.width,scan.height,lines,o);
  const comps=labelComponents(scan.gray,scan.width,scan.height,gateInfo.gate,o.minArea);
  const incidences=buildIncidences(scan.gray,scan.width,scan.height,lines,comps,o,gateInfo.gate);
  const solve=solveSheet(lines,incidences,o);
  const readings=deriveReadings({input,scale,o,lines,strips,solve,faces});

  return {
    version:1,
    image:{width:scan.width,height:scan.height},
    scale,
    options:o,
    gate:gateInfo,
    corners:{sheet:input.corners??null,faces:faces.map(f=>({id:f.id,role:f.role,corners:f.corners}))},
    lines:lines.map(f=>({id:f.id,label:f.label,family:f.family,role:[...f.roles][0],
      frame:{o:f.o,u:f.u,n:f.n,lo:f.lo,hi:f.hi},length:f.length,midpoint:f.midpoint,
      members:f.members.map(m=>({faceId:m.faceId,edgeIndex:m.edgeIndex,label:m.label,sLo:m.sLo,sHi:m.sHi,reversed:m.reversed}))})),
    components:{count:comps.length,minArea:o.minArea,patches:comps.map(c=>({id:c.id,cx:Math.round(c.cx*100)/100,cy:Math.round(c.cy*100)/100,area:c.area,bbox:c.bbox}))},
    candidateStats:{
      penetrating:incidences.filter(i=>i.penetrates).length,
      rejectedDepth:incidences.filter(i=>!i.penetrates).length,
      candidatePatches:new Set(incidences.filter(i=>i.penetrates).map(i=>i.patchId)).size
    },
    solve:{
      optimum:solve.optimum,
      solutionCount:solve.optima.length,
      capped:solve.capped,
      commonAtomCount:solve.commonAtoms.length,
      commonAtoms:solve.commonAtoms.map(a=>({patchId:a.patchId,lineId:a.lineId,ord:a.ord,d2:a.d2})),
      ambiguous:solve.ambiguous,
      lineParams:solve.lineParams.map(lp=>({lineId:lp.lineId,label:lp.label,pCommon:lp.pCommon,firstCommon:lp.firstCommon,tauCommon:lp.tauCommon,
        pitchAlternatives:lp.hypotheses.map(h=>h.p),startAlternatives:lp.hypotheses.filter(h=>h.p===lp.pCommon).map(h=>h.first)})),
      crossPatches:solve.crossPatches
    },
    readings
  };
}
