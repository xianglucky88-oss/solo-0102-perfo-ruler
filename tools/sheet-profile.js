// 性能/结构诊断：分段计时，打印假设数与可落齿交会片规模。
import {buildFixture} from '../domain/sheet/fixture.js';
import {sheetOptions} from '../domain/sheet/options.js';
import {buildLineClusters,sampleStrip} from '../domain/sheet/lines.js';
import {computeGate,labelComponents,buildIncidences} from '../domain/sheet/components.js';
import {lineHypotheses,matchHypothesis} from '../domain/sheet/optimizer.js';

const {input}=buildFixture();
const o=sheetOptions(input);
const gray=Uint8Array.from(input.gray);
let t=Date.now();
const lines=buildLineClusters(input.sheet.faces,o);
for(const f of lines) sampleStrip(gray,input.width,input.height,f,o);
const gateInfo=computeGate(gray,input.width,input.height,lines,o);
const comps=labelComponents(gray,input.width,input.height,gateInfo.gate,o.minArea);
const inc=buildIncidences(gray,input.width,input.height,lines,comps,o,gateInfo.gate);
console.log('extract ms',Date.now()-t,'gate',gateInfo.gate.toFixed(1),'comps',comps.length,'penInc',inc.filter(i=>i.penetrates).length);
t=Date.now();
const hypByLine=new Map();
for(const f of lines){const {hypotheses,candidateCount}=lineHypotheses(f,inc,o);hypByLine.set(f.id,hypotheses);
  console.log(f.id,f.label,'cand',candidateCount,'hyps',hypotheses.length,'pitches',[...new Set(hypotheses.map(h=>h.p))].join('/'));}
console.log('hyp ms',Date.now()-t);
// 交会片与可落齿性
const patchLines=new Map();
for(const i of inc)if(i.penetrates){if(!patchLines.has(i.patchId))patchLines.set(i.patchId,new Set());patchLines.get(i.patchId).add(i.lineId);}
const eligible=new Map();
for(const [pid,lset] of patchLines){
  for(const lid of lset){const f=lines.find(x=>x.id===lid);const ii=inc.find(i=>i.patchId===pid&&i.lineId===lid);
    for(const h of hypByLine.get(lid)){const k=Math.round((ii.s-h.first)/h.p);const slot=h.slots[k];
      if(slot&&Math.abs(ii.s-slot.s)<=h.tau+1e-9){if(!eligible.has(pid))eligible.set(pid,new Set());eligible.get(pid).add(lid);break;}}}
}
const rel=[...eligible.keys()].filter(p=>eligible.get(p).size>=2);
console.log('cross corridor patches',[...patchLines.keys()].filter(p=>patchLines.get(p).size>=2).length,'relevant',rel.length,'3^k',3**rel.length);
for(const pid of rel){const c=comps.find(c=>c.id===pid);console.log(' rel pid',pid,'c',c?[c.cx.toFixed(1),c.cy.toFixed(1),c.area]:null,'lines',[...eligible.get(pid)]);}
// 单次 lineBest 计时（全归属）
t=Date.now();
for(let rep=0;rep<100;rep++)for(const f of lines){
  const avail=new Map();for(const i of inc.filter(i=>i.lineId===f.id&&i.penetrates))if(!avail.has(i.patchId))avail.set(i.patchId,{s:i.s});
  for(const h of hypByLine.get(f.id))matchHypothesis(h,avail);
}
console.log('100x all-line match ms',Date.now()-t);
