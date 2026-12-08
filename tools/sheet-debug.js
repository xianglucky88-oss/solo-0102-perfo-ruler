// 临时诊断：生成素材 → 门限/亮片/候选统计（不跑完整优化），用于调参核验。
import {buildFixture} from '../domain/sheet/fixture.js';
import {sheetOptions} from '../domain/sheet/options.js';
import {buildLineClusters,sampleStrip} from '../domain/sheet/lines.js';
import {computeGate,labelComponents,buildIncidences} from '../domain/sheet/components.js';

const {input}=buildFixture();
const o=sheetOptions(input);
const scan={width:input.width,height:input.height,gray:Uint8Array.from(input.gray)};
const lines=buildLineClusters(input.sheet.faces,o);
for(const f of lines) sampleStrip(scan.gray,scan.width,scan.height,f,o);
const g=computeGate(scan.gray,scan.width,scan.height,lines,o);
const comps=labelComponents(scan.gray,scan.width,scan.height,g.gate,o.minArea);
const inc=buildIncidences(scan.gray,scan.width,scan.height,lines,comps,o,g.gate);
console.log('gate',g.gate.toFixed(1),'p10',g.dark,'p90',g.bright,'components',comps.length);
const hist={};for(const c of comps){const b=c.area<12?'<12':c.area<20?'12-20':c.area<35?'20-35':c.area<70?'35-70':'>=70';hist[b]=(hist[b]||0)+1;}
console.log('area hist',hist);
console.log('penetrating incidences',inc.filter(i=>i.penetrates).length,'rejected',inc.filter(i=>!i.penetrates).length);
for(const f of lines){
  const ci=inc.filter(i=>i.lineId===f.id);
  const ok=ci.filter(i=>i.penetrates);
  const pts=ok.map(i=>`${i.patchId}@${i.s}`).join(' ');
  console.log(`\n${f.id} ${f.label} frame o=(${f.o.map(v=>v.toFixed(1))}) u=(${f.u.map(v=>v.toFixed(3))}) ext[${f.lo.toFixed(0)},${f.hi.toFixed(0)}] cand=${ok.length} rej=${ci.length-ok.length}`);
  console.log('  s:',ok.map(i=>i.s.toFixed(1)).join(','));
}
// 被深度拒绝的关联样例
console.log('\nrejected depth samples:');
for(const i of inc.filter(i=>!i.penetrates).slice(0,12)) console.log(i.lineId,'patch',i.patchId,'c',i.centroid,'s',i.s,'perp',i.perp,'area',i.area);
