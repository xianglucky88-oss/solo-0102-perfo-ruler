// 整版/联票量测 CLI：
//   node tools/sheet-run.js                 生成受控透射素材并全流程量测，产物写入 output/
//   node tools/sheet-run.js --input x.json  对外部 v1+sheet.faces 素材量测
//   node tools/sheet-run.js --out dir       指定产物目录
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildFixture} from '../domain/sheet/fixture.js';
import {analyzeSheet} from '../domain/sheet/analyze-sheet.js';
import {buildMarkdownReport,buildSummary} from '../domain/sheet/report-sheet.js';
import {renderOverlay} from '../domain/sheet/overlay-sheet.js';
import {grayCanvas} from '../domain/sheet/png.js';

const here=path.dirname(fileURLToPath(import.meta.url));
const root=path.resolve(here,'..');
const args=process.argv.slice(2);
const arg=(name,def)=>{const i=args.indexOf(name);return i>=0?args[i+1]:def;};
const inputPath=arg('--input',null);
const outDir=path.resolve(root,arg('--out','output'));
fs.mkdirSync(outDir,{recursive:true});

let input,truth=null,gray;
if(inputPath){
  input=JSON.parse(fs.readFileSync(path.resolve(inputPath),'utf8'));
  gray=Uint8Array.from(input.gray,v=>Number(v));
  console.log(`载入外部素材 ${inputPath}（${input.width}×${input.height}）`);
}else{
  const fx=buildFixture();
  input=fx.input;truth=fx.truth;gray=fx.gray;
  fs.writeFileSync(path.join(outDir,'sheet-scan.json'),JSON.stringify(input));
  fs.writeFileSync(path.join(outDir,'truth.json'),JSON.stringify(truth,null,2));
  grayCanvas(gray,input.width,input.height).png(path.join(outDir,'sheet-image.png'));
  console.log('已生成受控素材 output/sheet-scan.json 与 output/truth.json');
}

const result=analyzeSheet(input);
const markdown=buildMarkdownReport({input,result,truth});
const summary=buildSummary(result);
fs.writeFileSync(path.join(outDir,'sheet-report.md'),markdown);
fs.writeFileSync(path.join(outDir,'sheet-summary.json'),JSON.stringify(summary,null,2));
fs.writeFileSync(path.join(outDir,'sheet-report.json'),JSON.stringify(result,null,2));
renderOverlay(gray,input.width,input.height,result,input).png(path.join(outDir,'sheet-overlay.png'));

console.log('--- 量测摘要 ---');
console.log('尺标 ppm =',result.scale.pixelsPerMm,'| 门限 T =',result.gate.gate,'(',result.gate.source,')');
console.log('最优孔数 total/sheet/strip =',summary.counts.total,summary.counts.sheet,summary.counts.strip);
console.log('确认漏孔 =',summary.confirmedMissing.map(m=>`${m.line}#${m.ord}@(${Math.round(m.x)},${Math.round(m.y)})`).join('；')||'无');
console.log('待核开口 =',summary.pendingCount,'| 歧义亮片 =',summary.ambiguous.length);
for(const a of summary.ambiguous) console.log('  歧义 #'+a.patchId,JSON.stringify(a.centroid),a.evidence.map(e=>`${e.lineId}#${e.ord}(d2=${e.d2})`).join(' / '));
console.log('各线 20mm 齿数 =',summary.gauges.map(g=>`${g.lineId}:${g.gauge}`).join(' '));
console.log('各枚合计 =',summary.stamps.map(s=>`${s.faceId}=${s.total}`).join(' '));
console.log('产物：',path.relative(root,path.join(outDir,'sheet-report.md')),', sheet-report.json, sheet-summary.json, sheet-overlay.png');
