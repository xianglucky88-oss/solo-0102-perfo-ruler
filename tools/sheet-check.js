// 整版/联票分析的有界样例检查：
//   node tools/sheet-check.js
// 也被 tools/workflow.js 以 `npm run check -- sheet` 调用。
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {buildFixture} from '../domain/sheet/fixture.js';
import {analyzeSheet} from '../domain/sheet/analyze-sheet.js';
import {solveSheet} from '../domain/sheet/optimizer.js';
import {sheetOptions} from '../domain/sheet/options.js';
import {buildMarkdownReport} from '../domain/sheet/report-sheet.js';

function near(a,b,tol=3){return Math.abs(a[0]-b[0])<=tol&&Math.abs(a[1]-b[1])<=tol;}

export function runSheetChecks(){
  // ---------- 端到端受控素材 ----------
  const {input,truth}=buildFixture();
  const r=analyzeSheet(input);
  const rd=r.readings;

  assert.equal(r.scale.pixelsPerMm,5,'尺标应为 5 px/mm');
  assert.equal(r.scale.pixels,400,'尺标 400px=80mm');
  assert.equal(r.gate.gate,142,'使用显式亮度门限 142');
  assert.equal(r.lines.length,13,'应聚类出 13 条冲齿线（整版7+联票6）');
  assert.equal(r.lines.filter(l=>l.role==='sheet').length,7);
  assert.equal(r.lines.filter(l=>l.role==='strip').length,6);
  assert.equal(r.corners.faces.length,9,'9 个票面有序四角');
  assert.ok(r.candidateStats.penetrating>600,'深度贯穿候选应 >600');
  assert.ok(r.candidateStats.rejectedDepth>0,'应存在未过深度门限的反例关联');

  // 两个设计的干净确认漏孔（坐标核对）
  const missPts=rd.confirmedMissing.map(m=>[m.x,m.y]);
  assert.ok(missPts.some(p=>near(p,[570,280],4)),'SH1-a60 干净漏孔 (570,280) 应确认');
  assert.ok(missPts.some(p=>near(p,[92,224],4)),'SV0-k18 干净漏孔 (92,224) 应确认');
  for(const m of rd.confirmedMissing) assert.equal(m.step,2,'确认漏孔均为单齿缺口签名 step=2');

  // 胶带不可读段：SV2 上 10 个待核开口，不得确认漏孔
  const unreadByLine={};
  for(const p of rd.pendingOpenings.filter(p=>p.kind==='unreadable')) unreadByLine[p.lineId]=(unreadByLine[p.lineId]??0)+1;
  assert.equal(Object.values(unreadByLine).reduce((a,b)=>a+b,0),10,'胶带遮挡应产生 10 个不可读待核槽');
  const uRegion=rd.unreadableRegions[0];
  assert.ok(uRegion.bbox[0]>=504-12&&uRegion.bbox[2]<=540+12,'不可读区包围盒应落在胶带 x[504,540] 附近');

  // 两条严格平局交会亮片至少恢复 R2=(522,280)，且附两组不同线证据
  const tie=rd.ambiguous.find(a=>near(a.centroid,[522,280],3));
  assert.ok(tie,'R2 交会亮片 (522,280) 应判为歧义');
  assert.ok(tie.evidence.length>=2,'歧义亮片须附两组证据');
  assert.equal(new Set(tie.evidence.map(e=>e.lineId)).size,2,'两组证据应来自不同冲齿线');
  for(const e of tie.evidence) assert.ok(e.d2<0.2,'平局两侧沿偏差应近乎为 0');

  // 读数只报各最优解共同确定：对象总数在代表最优解间不变
  for(const k of ['sheet','strip','total']){
    const vals=rd.objectSummary[k].values;
    assert.ok(vals.every(v=>v===vals[0]),`${k} 孔数应在所有最优解间一致`);
    assert.notEqual(rd.objectSummary[k].confirmed,null);
  }
  assert.equal(rd.objectSummary.total.confirmed,r.solve.optimum.count,'全图去重孔数=最优归属数');
  assert.equal(rd.objectSummary.sheet.confirmed+rd.objectSummary.strip.confirmed,rd.objectSummary.total.confirmed);
  for(const s of rd.stampCounts){
    assert.notEqual(s.totalConfirmed,null,`票面 ${s.faceId} 合计应共同确定`);
    assert.ok(s.totalByOptima.every(v=>v===s.totalByOptima[0]));
  }
  // 二十毫米齿数：整版 p=8 → 12.5；联票 p=7.6 → ≈13.16
  for(const l of rd.lineReadings) if(l.role==='sheet') assert.ok(Math.abs(l.gaugeHolesPer20mm-12.5)<0.06,`${l.lineId} 整版 gauge≈12.5`);
  for(const l of rd.lineReadings) if(l.role==='strip') assert.ok(Math.abs(l.gaugeHolesPer20mm-13.16)<0.12,`${l.lineId} 联票 gauge≈13.16`);
  assert.ok(rd.overlaps.length>=4,'应检出多处跨对象票面重叠多边形');

  // 报告可生成且含规定章节
  const md=buildMarkdownReport({input,result:r,truth});
  for(const title of ['尺标','有序四角','两侧试探深度','亮度门限','不可读区','歧义亮片','确认漏孔','二十毫米齿数'])
    assert.ok(md.includes(title),`报告应包含「${title}」`);

  // 输入校验
  assert.throws(()=>analyzeSheet({...input,gray:input.gray.slice(0,-1)}),/长度/);

  // ---------- 求解器单元场景：精确平局 → 多最优解 + 公共归属排除 ----------
  const o=sheetOptions({});
  function twoLineWorld({offsetB=0}){
    const lines=[
      {id:'LA',label:'A',family:'H',roles:['sheet'],o:[0,0],u:[1,0],n:[0,1],lo:0,hi:160,length:160},
      {id:'LB',label:'B',family:'V',roles:['sheet'],o:[0,0],u:[0,1],n:[-1,0],lo:0,hi:160,length:160}
    ];
    const inc=[];
    for(let k=1;k<=19;k++){
      const s=8*k;
      if(s!==80) inc.push({lineId:'LA',patchId:`A${k}`,s,perp:0,centroid:[s,0],area:20,penetrates:true});
      if(s!==80) inc.push({lineId:'LB',patchId:`B${k}`,s,perp:0,centroid:[0,s],area:20,penetrates:true});
    }
    // 交会亮片 X 物理点 (80,80)；offsetB>0 时在 LB 网格上带沿偏差
    inc.push({lineId:'LA',patchId:'X',s:80,perp:80,centroid:[80,80],area:25,penetrates:true});
    inc.push({lineId:'LB',patchId:'X',s:80+offsetB,perp:0,centroid:[80,80],area:25,penetrates:true});
    return {lines,inc};
  }
  const tieWorld=twoLineWorld({offsetB:0});
  const tieSol=solveSheet(tieWorld.lines,tieWorld.inc,o);
  assert.ok(tieSol.optima.length>=2,'精确平局应枚举至少 2 个最优解');
  const xAmb=tieSol.ambiguous.find(a=>a.patchId==='X');
  assert.ok(xAmb,'平局交会片必须进入歧义清单');
  assert.equal(xAmb.evidence.length,2,'歧义片附两组证据');
  assert.equal(tieSol.commonAtoms.filter(a=>a.patchId==='X').length,0,'X 的任一归属都不应是所有最优解共有');
  assert.equal(tieSol.optimum.count,37,'亮片全局最多归一次：37 个唯一亮片全部可解释');
  assert.ok(tieSol.commonAtoms.length>=36,'其余 36 条归属应全部共有');

  // 非对称偏移：SS 唯一择优 → X 一致归 LA，不歧义，归属为公共
  const offWorld=twoLineWorld({offsetB:2});
  const res=solveSheet(offWorld.lines,offWorld.inc,o);
  assert.ok(!res.ambiguous.some(a=>a.patchId==='X'),'偏差非对称时归属应被全局最优一致确认');
  assert.ok(res.commonAtoms.some(a=>a.patchId==='X'&&a.lineId==='LA'),'X 应公共归 LA（d2=0 优于 4）');
  assert.equal(res.optimum.count,37);

  console.log('OK sheet-check：端到端素材 + 求解器平局/择优/唯一归属 全部断言通过');
}

const invoked=process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url);
if(invoked){try{runSheetChecks();}catch(e){console.error('FAIL sheet-check:',e.message);process.exit(1);}}
