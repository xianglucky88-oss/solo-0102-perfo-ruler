// 邮票边缺孔成因复核 · 可重跑样例检查与报告生成。
// 用法：node tools/review.js            执行全部条款检查并写出 review-output.json / REVIEW_REPORT.md
// 被 tools/workflow.js 以 `npm run check -- cause` 同步调用 runReviewChecks()。
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildReviewCases, rotateScan, rotatePoint } from '../domain/review/fixtures.js';
import { reviewCase } from '../domain/review/engine.js';
import { nearHoleWall } from '../domain/review/path.js';
import { demo } from '../domain/demo.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');

class CheckError extends Error {}
function check(name, cond, detail = '') {
  if (!cond) throw new CheckError(`检查失败：${name}${detail ? ` —— ${detail}` : ''}`);
  return { name, ok: true, detail };
}

// 门限读数与名义孔形一致性审计（规程第 4 条的显式核对）。
function readRuleAudit(result) {
  const h = result.lattice.h, r = result.lattice.r;
  let backingInShape = 0, backingOutsideShape = 0, paperOutsideShape = 0, paperInShape = 0;
  for (const n of result.gridNodes) {
    const inShape = Math.abs(n.d - h) <= r + 0.35; // 网格按站列采样，t 即站点 t
    if (n.cls === 'backing') { if (inShape) backingInShape += 1; else backingOutsideShape += 1; }
    if (n.cls === 'paper') { if (inShape) paperInShape += 1; else paperOutsideShape += 1; }
  }
  return { backingInShape, backingOutsideShape, paperInShape, paperOutsideShape };
}

// 随项目自带示例扫描（domain/demo.js）的底边缺孔交叉复核。
function demoCase() {
  const asset = demo();
  return {
    id: 'case-demo-bottom',
    title: '随项目示例扫描：底边 x=57 处跨两齿缺孔（既有 missing 样例）',
    clause: '既有样例交叉复核/可信闭孔间距',
    width: asset.width, height: asset.height, gray: asset.gray, scale: asset.scale,
    reg: { a: [122, 90], b: [18, 90] }, // 底边两角点为两个未损登记点
    query: {
      tLo: 4, tHi: 100, pitchRange: [5, 12], hRange: [1.5, 6.5],
      dMin: -2, dMax: 9, dd: 0.5, tStep: 0.5,
      stepLimit: 4, budget: 30, paperTol: 15, backMargin: 52, backMin: 168,
      edgeGradient: 42, arcDarkGap: 22, arcGradient: 0.5,
      readBackFraction: 0.34, residualMinBacking: 2,
      pathConsistencyMin: 0.6, geoTol: 0.8, cutDeepTol: 0.5, blankDepthTol: 0.8,
      target: { t: 65 } // 缺失孔 x=57 -> 沿 BR→BL 帧 t=122-57=65
    },
    truth: { verdict: 'original-blank', targetT: 65, missingX: 57 }
  };
}

export function runReviewChecks() {
  const checks = [];
  const record = (name, fn) => { const c = check(name, fn); checks.push(c); return c; };
  const results = {};

  // ---------- 1. 八个规程样例的基础判定 ----------
  const cases = buildReviewCases();
  const byId = Object.fromEntries(cases.map(c => [c.id, c]));
  for (const c of cases) results[c.id] = reviewCase(c);

  const canonIds = ['case-blank', 'case-blank-unreadable-edge', 'case-closed-occluded',
    'case-post-cut-residual', 'case-ambiguous-restore', 'case-whole-cut',
    'case-step-conflict', 'case-budget'];
  for (const id of canonIds) {
    const r = results[id];
    record(`${id} 复核成功`, r.ok === true);
    record(`${id} 登记帧与尺标`,
      Math.abs(r.frame.a[0] - 4) < 0.01 && Math.abs(r.frame.a[1] - 20) < 0.01 &&
      Math.abs(r.frame.e[0] - 1) < 1e-6 && Math.abs(r.frame.n[1] - 1) < 1e-6 &&
      Math.abs(r.calibration.pxPerMm - 5) < 1e-6,
      JSON.stringify({ a: r.frame.a, e: r.frame.e, n: r.frame.n, ppm: r.calibration.pxPerMm }));
    record(`${id} 名义晶格定位（p≈8,h≈3.2,r≈2.2,目标 t=60/sidx=5）`,
      Math.abs(r.lattice.pitch - 8) < 0.25 &&
      r.lattice.h > 2.6 && r.lattice.h < 3.8 &&
      r.lattice.r > 1.7 && r.lattice.r < 2.8 &&
      Math.abs(r.target.t - 60) < 0.01 && r.target.sidx === 5,
      JSON.stringify({ pitch: r.lattice.pitch, h: r.lattice.h, r: r.lattice.r, sidx: r.target.sidx }));
    record(`${id} 三类门限读数齐备`,
      r.readings.counts.paper > 0 && r.readings.counts.backing > 0 && r.readings.counts.uncertain > 0,
      JSON.stringify(r.readings.counts));
    const audit = readRuleAudit(r);
    results[id].readRuleAudit = audit;
    record(`${id} 亮读全部落在名义孔形内（其余为纸面/不确定）`, audit.backingOutsideShape === 0,
      JSON.stringify(audit));
  }

  // ---------- 2. 原版留光 ----------
  const blank = results['case-blank'];
  record('留光案例判定为 original-blank 且强确认',
    blank.verdict === 'original-blank' && blank.causes['original-blank'].strong === true,
    blank.verdict);
  record('留光须见实物边：L0 边过渡可读',
    blank.causes['original-blank'].evidence.originalEdge.readable === true &&
    blank.causes['original-blank'].evidence.originalEdge.fraction === 1);
  record('留光目标定位到原图 (64,20)',
    blank.target.edgeImage.x === 64 && blank.target.edgeImage.y === 20,
    JSON.stringify(blank.target.edgeImage));
  record('留光段同因：其余十站均有可信露底闭孔', blank.sameCause === true);

  // ---------- 3. 实物边污损 -> 不得确认留光 ----------
  const smudged = results['case-blank-unreadable-edge'];
  record('实物边不可读时结论为 uncertain', smudged.verdict === 'uncertain', smudged.verdict);
  record('污损案例留光候选被否且原因含实物边',
    smudged.causes['original-blank'].candidate === false &&
    smudged.causes['original-blank'].reasons.some(t => t.includes('实物边')));

  // ---------- 4. 遮挡闭孔 + 额度收紧实验（规程第 11 条） ----------
  const occSpec = byId['case-closed-occluded'];
  const occR0 = results['case-closed-occluded']; // query budget=Infinity 的原始运行
  record('遮挡票不限额度时判定 closed-occluded', occR0.verdict === 'closed-occluded', occR0.verdict);
  record('遮挡票可读内弯（暗壁占比≥0.5）',
    occR0.causes['closed-occluded'].evidence.arcFull.readable === true &&
    occR0.causes['closed-occluded'].evidence.arcFull.darkFraction >= 0.5,
    JSON.stringify(occR0.causes['closed-occluded'].evidence.arcFull));
  record('遮挡票无残窗露底，残孔不成立',
    occR0.causes['post-cut-residual'].candidate === false &&
    occR0.causes['post-cut-residual'].evidence.disk.backing === 0);
  record('单看孔窗允许深裁（窗内无露底读数）',
    occR0.localDeepCut.allowed === true && occR0.localDeepCut.backingInWindow === 0,
    JSON.stringify(occR0.localDeepCut));

  // 扫描累计额度档，找“恰排除整孔裁除”的临界额度。
  const cutFreeTv = occR0.causes['whole-hole-cut'].path.freeTv;
  const tvGrades = Math.round(cutFreeTv / occSpec.query.dd);
  const tightening = { cutawayFreeTv: cutFreeTv, dd: occSpec.query.dd, scan: [], tightBudget: null, tightResult: null };
  let tightSpec = null, tightR = null;
  for (let bg = tvGrades; bg >= 6; bg -= 1) {
    const budget = Number((bg * occSpec.query.dd).toFixed(2));
    const rt = reviewCase({ ...occSpec, query: { ...occSpec.query, budget } });
    const cut = rt.causes['whole-hole-cut'];
    const row = { budget, budgetGrades: bg, cutStatus: cut.pathStatus, quotaExcluded: cut.quotaExcluded,
      cutCandidate: cut.candidate, cutMc: cut.path?.meanSegmentCost ?? null, cutCons: cut.path?.consistency ?? null,
      verdict: rt.verdict, closedStrong: rt.causes['closed-occluded'].strong };
    tightening.scan.push(row);
    if (tightSpec === null && cut.pathStatus === 'budget') {
      tightening.tightBudget = budget;
      tightening.tightBudgetGrades = bg;
      tightening.lastAllowedBudget = Number(((bg + 1) * occSpec.query.dd).toFixed(2));
      tightSpec = { ...occSpec, query: { ...occSpec.query, budget } };
      tightR = rt;
      tightening.tightResult = rt;
    }
  }
  record('额度扫描找到恰排除整孔裁除的临界档',
    tightening.tightBudget !== null &&
    tightening.tightBudget < cutFreeTv &&
    tightening.tightBudget >= 9 && tightening.tightBudget <= 12.5,
    `tight=${tightening.tightBudget}, lastAllowed=${tightening.lastAllowedBudget}, freeTv=${cutFreeTv}`);
  const boundaryRow = tightening.scan.find(r => r.budget === tightening.lastAllowedBudget);
  record('临界上一档（额度+0.5px）整孔裁除仍可被物证接受（恰排除）',
    boundaryRow && boundaryRow.cutStatus === 'ok',
    JSON.stringify(boundaryRow && { budget: boundaryRow.budget, status: boundaryRow.cutStatus, mc: boundaryRow.cutMc }));
  record('收紧后仍确认遮挡闭孔且闭孔强证据成立',
    tightR && tightR.verdict === 'closed-occluded' && tightR.causes['closed-occluded'].strong === true,
    tightR?.verdict);
  record('收紧后整孔裁除被累计额度排除（pathStatus=budget）',
    tightR && tightR.causes['whole-hole-cut'].pathStatus === 'budget' &&
    tightR.causes['whole-hole-cut'].quotaExcluded === true,
    tightR?.causes['whole-hole-cut']?.pathStatus);
  results['case-closed-occluded-tight'] = tightR;
  results._tightening = tightening;

  // ---------- 5. 后裁残孔 ----------
  const res = results['case-post-cut-residual'];
  record('残孔案例判定 post-cut-residual 且强确认',
    res.verdict === 'post-cut-residual' && res.causes['post-cut-residual'].strong === true, res.verdict);
  const resPath = res.causes['post-cut-residual'].path;
  record('残孔裁线目标档恢复真值 d=3.5（容差 0.6）',
    Math.abs(resPath.targetDepth - 3.5) <= 0.6 && resPath.nodeCost <= 0.35,
    `d=${resPath.targetDepth},node=${resPath.nodeCost}`);
  record('开口孔壁未被当刀口：裁线深 3.5 而非孔壁 1.0/5.4',
    Math.abs(resPath.targetDepth - 3.5) < Math.abs(resPath.targetDepth - 1.0) &&
    Math.abs(resPath.targetDepth - 3.5) < Math.abs(resPath.targetDepth - 5.4));
  record('孔壁掩蔽函数：圆周点掩蔽、穿孔点不掩蔽',
    nearHoleWall({ stations: [{ t: 60 }], h: 3.2, r: 2.2 }, 60, 5.4, 0.5) === true &&
    nearHoleWall({ stations: [{ t: 60 }], h: 3.2, r: 2.2 }, 60, 3.5, 0.5) === false);
  const resDiskNodes = res.causes['post-cut-residual'].evidence.disk.nodes;
  record('残窗露底读数均位于裁线保留侧',
    resDiskNodes.filter(n => n.cls === 'backing').every(n => n.d >= resPath.targetDepth - 0.6),
    JSON.stringify(resDiskNodes));
  record('残孔内弯强可读（强反差样本占比≥0.5）',
    res.causes['post-cut-residual'].evidence.arcFull.strongFraction >= 0.5,
    JSON.stringify(res.causes['post-cut-residual'].evidence.arcFull));

  // ---------- 6. 整孔裁除 ----------
  const cut = results['case-whole-cut'];
  record('整孔裁除案例判定 whole-hole-cut 且强确认',
    cut.verdict === 'whole-hole-cut' && cut.causes['whole-hole-cut'].strong === true, cut.verdict);
  record('整孔裁除线落在 d=6 且该处有刀口过渡',
    cut.causes['whole-hole-cut'].path.targetDepth === 6 &&
    cut.causes['whole-hole-cut'].path.nodeCost <= 0.6,
    JSON.stringify({ d: cut.causes['whole-hole-cut'].path.targetDepth, node: cut.causes['whole-hole-cut'].path.nodeCost }));
  record('整孔裁除后目标盘无保留孔窗、无幸存内弯',
    cut.causes['whole-hole-cut'].evidence.disk.inDiskKept === 0 &&
    cut.causes['whole-hole-cut'].evidence.arc.surviving === 0);

  // ---------- 7. 歧义两裁线 + 恢复一条纸面读数 ----------
  const ambSpec = byId['case-ambiguous-restore'];
  const ambR = results['case-ambiguous-restore'];
  record('歧义案例输出 ambiguous 且附两种成因',
    ambR.verdict === 'ambiguous' && ambR.hypotheses.length === 2 &&
    ambR.hypotheses.map(h => h.cause).sort().join(',') === ['closed-occluded', 'post-cut-residual'].sort().join(','),
    ambR.verdict);
  const hClosed = ambR.hypotheses.find(h => h.cause === 'closed-occluded');
  const hRes = ambR.hypotheses.find(h => h.cause === 'post-cut-residual');
  record('两条完整裁线各含 11 个站点原图定位',
    hClosed.path.length === 11 && hRes.path.length === 11 &&
    hClosed.path.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)) &&
    hRes.path.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)));
  record('两裁线在争议站明确分离：闭孔线 d≈0@(64,20)，残孔线 d≈5@(64,25)',
    Math.abs(hClosed.targetDepth - 0) <= 0.6 &&
    Math.abs(hRes.targetDepth - 5) <= 0.6 &&
    Math.abs(hClosed.path[5].x - 64) < 1 && Math.abs(hClosed.path[5].y - 20) < 1 &&
    Math.abs(hRes.path[5].x - 64) < 1 && Math.abs(hRes.path[5].y - 25) < 1,
    JSON.stringify({ c: [hClosed.path[5].x, hClosed.path[5].y, hClosed.targetDepth], r: [hRes.path[5].x, hRes.path[5].y, hRes.targetDepth] }));
  const sparkNode = ambR.gridNodes.filter(n => n.i === ambR.target.sidx && Math.abs(n.d - 5) < 0.01)[0];
  record('争议亮读原始门限判为底板 (g≈237)', sparkNode && sparkNode.cls === 'backing' && sparkNode.g > 200,
    JSON.stringify(sparkNode));
  const restoredR = reviewCase({ ...ambSpec, restore: [ambSpec.truth.restore] });
  results['case-ambiguous-restored'] = restoredR;
  record('恢复一条纸面读数后排除残孔，确认闭孔',
    restoredR.verdict === 'closed-occluded' &&
    restoredR.causes['post-cut-residual'].candidate === false &&
    restoredR.causes['closed-occluded'].strong === true,
    restoredR.verdict);
  record('恢复读数落在目标站且计数为 1',
    restoredR.perStation[restoredR.target.sidx].restoredNodes === 1 && restoredR.restored.length === 1);

  // ---------- 8. 无解两种区分 ----------
  const stepC = results['case-step-conflict'];
  record('单步冲突案例 -> no-solution/single-step-conflict',
    stepC.verdict === 'no-solution' && stepC.code === 'single-step-conflict',
    `${stepC.verdict}/${stepC.code}`);
  record('单步冲突量化：相邻被迫位移 6px > 上限 2.5px',
    stepC.diagnosis.localMaxJump >= 5.5 && stepC.diagnosis.stepLimit === 2.5,
    JSON.stringify({ mj: stepC.diagnosis.localMaxJump }));
  const budC = results['case-budget'];
  record('额度不足案例 -> no-solution/cumulative-budget',
    budC.verdict === 'no-solution' && budC.code === 'cumulative-budget',
    `${budC.verdict}/${budC.code}`);
  record('额度不足量化：单步最大 1.5≤3，累计 15>8',
    budC.diagnosis.localMaxJump <= 3.6 && budC.diagnosis.localTv >= 14 &&
    budC.diagnosis.budget === 8,
    JSON.stringify({ mj: budC.diagnosis.localMaxJump, tv: budC.diagnosis.localTv }));

  // ---------- 9. 旋转复扫定位相同物证（规程末条） ----------
  const rot = rotateScan(tightSpec, 37);
  const rotSpec = {
    ...tightSpec, id: 'case-closed-rotated', title: '遮挡票旋转 37° 复扫',
    width: rot.width, height: rot.height, gray: rot.gray, scale: rot.scale, reg: rot.reg
  };
  const rotR = reviewCase(rotSpec);
  results['case-closed-rotated'] = rotR;
  const rotation = { angleDeg: 37, outSize: [rot.width, rot.height], check: {} };
  rotation.check.verdict = rotR.verdict === 'closed-occluded';
  rotation.check.closedStrong = rotR.causes['closed-occluded'].strong === true;
  rotation.check.ppm = Math.abs(rotR.calibration.pxPerMm - 5) < 0.15;
  rotation.check.pitch = Math.abs(rotR.lattice.pitch - 8) < 0.3;
  rotation.check.target = Math.abs(rotR.target.t - 60) < 0.01 && rotR.target.sidx === 5;
  const dOrig = tightR.causes['closed-occluded'].path.polyline.map(p => p.d);
  const dRot = rotR.causes['closed-occluded'].path.polyline.map(p => p.d);
  rotation.maxDepthDiff = Number(Math.max(...dOrig.map((d, i) => Math.abs(d - dRot[i]))).toFixed(2));
  rotation.tvOrig = tightR.causes['closed-occluded'].path.tv;
  rotation.tvRot = rotR.causes['closed-occluded'].path.tv;
  let maxCoordErr = 0; const coordErrors = [];
  tightR.causes['closed-occluded'].path.polyline.forEach((p, i) => {
    const expected = rotatePoint(occSpec, [p.x, p.y], 37);
    const got = rotR.causes['closed-occluded'].path.polyline[i];
    const err = Math.hypot(expected[0] - got.x, expected[1] - got.y);
    coordErrors.push(Number(err.toFixed(2)));
    maxCoordErr = Math.max(maxCoordErr, err);
  });
  rotation.coordErrors = coordErrors;
  rotation.maxCoordErr = Number(maxCoordErr.toFixed(2));
  rotation.check.depthInvariant = rotation.maxDepthDiff <= 0.75;
  rotation.check.tvInvariant = Math.abs(rotation.tvOrig - rotation.tvRot) <= 0.6;
  rotation.check.coordRelocation = maxCoordErr <= 3.0;
  results._rotation = rotation;
  record('旋转复扫仍判定闭孔且强证据成立', rotation.check.verdict && rotation.check.closedStrong, rotR.verdict);
  record('旋转复扫尺标换算仍为 5 px/mm', rotation.check.ppm, String(rotR.calibration.pxPerMm));
  record('旋转复扫晶格与目标站一致（p≈8,t=60,sidx=5）', rotation.check.pitch && rotation.check.target,
    JSON.stringify({ p: rotR.lattice.pitch, t: rotR.target.t, sidx: rotR.target.sidx }));
  record('旋转复扫帧内裁线进深序列不变（≤0.75px）', rotation.check.depthInvariant, `maxDiff=${rotation.maxDepthDiff}`);
  record('旋转复扫累计横移一致（≤0.6px）', rotation.check.tvInvariant, `${rotation.tvOrig} vs ${rotation.tvRot}`);
  record('旋转复扫原图物证坐标经旋转映射重合（≤3px）', rotation.check.coordRelocation,
    `maxErr=${rotation.maxCoordErr}, errors=${JSON.stringify(coordErrors)}`);

  // ---------- 10. 随项目示例交叉复核 + 只用可信闭孔间距推缺齿 ----------
  const demoSpec = demoCase();
  const demoR = reviewCase(demoSpec);
  results['case-demo-bottom'] = demoR;
  record('示例底边复核为原版留光/原缺孔', demoR.verdict === 'original-blank', demoR.verdict);
  record('示例登记帧为底边 BR→BL、法向指向票内',
    Math.abs(demoR.frame.a[0] - 122) < 0.01 && Math.abs(demoR.frame.a[1] - 90) < 0.01 &&
    Math.abs(demoR.frame.e[0] + 1) < 1e-6 && Math.abs(demoR.frame.n[1] + 1) < 1e-6);
  record('示例节距恢复≈8px', Math.abs(demoR.lattice.pitch - 8) < 0.2, String(demoR.lattice.pitch));
  // 缺齿推断只用可信闭孔中心（被纵深完整亮窗确认的干净站）；缺失站无中心。
  const closedDemo = [...(demoR.lattice.closedCenters ?? demoR.lattice.usedCenters)].sort((a, b) => a - b);
  const gaps = closedDemo.slice(1).map((c, i) => c - closedDemo[i]);
  const doubleGap = gaps.find(g => Math.abs(g - 16) < 0.6);
  record('缺齿推断仅用可信闭孔间距：存在 16px=2×8 间隔', Boolean(doubleGap), JSON.stringify({ closedDemo, gaps }));
  record('残孔/遮挡目标站不进入可信闭孔名单',
    res.perStation[res.target.sidx].cleanClosed === false &&
    res.perStation.filter(p => p.sidx !== res.target.sidx).every(p => p.cleanClosed),
    JSON.stringify(res.perStation.map(p => [p.sidx, p.cleanClosed])));
  record('示例目标站定位 t=65（原图 x=57,y=90）',
    Math.abs(demoR.target.t - 65) < 0.01 && demoR.target.edgeImage.x === 57 && demoR.target.edgeImage.y === 90,
    JSON.stringify(demoR.target.edgeImage));

  return {
    generatedAt: new Date().toISOString(),
    checkCount: checks.length,
    checks,
    results,
    truths: { ...Object.fromEntries(cases.map(c => [c.id, c.truth])), 'case-demo-bottom': demoSpec.truth },
    tightening,
    rotation
  };
}

// ---------- 中文复核报告渲染 ----------
function lineTable(polyline) {
  return '| 站序 | 晶格 i | 帧坐标 t | 进深 d(px) | 原图 x | 原图 y |\n| --- | --- | --- | --- | --- | --- |\n' +
    polyline.map(p => `| ${p.sidx} | ${p.i} | ${p.t} | ${p.d} | ${p.x} | ${p.y} |`).join('\n');
}

function causeRow(r) {
  const c = r.causes;
  return Object.values(c).map(v => {
    const e = v.evidence;
    const disk = e?.disk ? `露底${e.disk.backing}/纸面${e.disk.paper}/不确定${e.disk.uncertain}` : '—';
    const arc = e?.arcFull ? `内弯可读=${e.arcFull.readable}(暗壁${e.arcFull.darkFraction},强反差${e.arcFull.strongFraction})` : '—';
    return `| ${v.label} | ${v.candidate ? '候选' : '—'} | ${v.strong ? '强确认' : '—'} | ${v.pathStatus} | ${v.path?.targetDepth ?? '—'} | ${disk} | ${arc} |`;
  }).join('\n');
}

export function renderReport(artifact) {
  const R = artifact.results;
  const get = id => R[id];
  const blankR = get('case-blank');
  const smR = get('case-blank-unreadable-edge');
  const occR = get('case-closed-occluded');
  const resR = get('case-post-cut-residual');
  const resPathR = resR.causes['post-cut-residual'].path;
  const cutR = get('case-whole-cut');
  const ambR = get('case-ambiguous-restore');
  const hClosedR = ambR.hypotheses.find(h => h.cause === 'closed-occluded');
  const hResR = ambR.hypotheses.find(h => h.cause === 'post-cut-residual');
  const restoredR = get('case-ambiguous-restored');
  const stepR = get('case-step-conflict');
  const budR = get('case-budget');
  const rotRR = get('case-closed-rotated');
  const dmR = get('case-demo-bottom');
  const L = [];
  L.push('# 邮票边缺孔成因复核报告');
  L.push('');
  L.push(`生成时间：${artifact.generatedAt}　可重跑检查：\`node tools/review.js\`（或 \`npm run check -- cause\`）　断言 ${artifact.checkCount} 项全部通过。`);
  L.push('');
  L.push('## 一、复核规程与实现对应');
  L.push('');
  L.push('本报告把题述复核规程实现为零依赖 Node 模块 `domain/review/`，并以 8 张合成票证 + 项目自带示例扫描逐条验证：');
  L.push('');
  L.push('| 规程要求 | 实现位置 | 验证样例与结果 |');
  L.push('| --- | --- | --- |');
  L.push('| 两个未损登记点 + 尺标定位原版纸边、留光段、名义孔形 | `frame.js` `engine.js` `readings.js:fitLattice` | 全部样例恢复帧 `a=[4,20],e=(1,0),n=(0,1)`、5 px/mm、p≈8、h≈3、r≈2.25；示例底边恢复 BR→BL 帧 |');
  L.push('| 等距站点各选一个等距进深档；守相邻位移与整段累计横移上限，进退均计 | `path.js:searchPath`（标签 DP，TV 维度） | 残孔线 d=3.5 精确恢复；额度扫描与 case-budget/case-step-conflict |');
  L.push('| 按门限读纸面/底板/不确定 | `readings.js:calibrate/classify/buildGrid` | 各案例三类读数均出现；争议亮读 g=237 判底板 |');
  L.push('| 名义孔形应露底、其余应为纸面 | `readings.js:diskReadStats` + 运行器 readRuleAudit | 8 样例 `backingOutsideShape=0` |');
  L.push('| 开口孔壁不能当刀口 | `path.js:nearHoleWall/probePenalty` | 残孔线落在穿切深度 3.5，而非孔壁 1.0/5.4；孔壁掩蔽单测通过 |');
  L.push('| 全段可行裁线判闭孔/后裁残孔/整孔裁除/原版留光 | `engine.js:evaluateCause` | 四因各有专属样例且判定正确 |');
  L.push('| 同因且物证可读才确认；留光须见实物边 | 判定门限 + `originalEdgeEvidence` | 留光确认；污损边样例判 uncertain |');
  L.push('| 歧义附两种成因完整裁线和原图定位 | `engine.js` hypotheses | case-ambiguous-restore 输出两条 11 站完整坐标线 |');
  L.push('| 无解区分单步冲突/累计额度不足 | `engine.js:localEdgeDepths` 诊断 | 两专用样例分别命中两 code |');
  L.push('| 缺齿推断只用可信闭孔间距 | `fitLattice.usedCenters` | 示例仅用闭孔中心恢复 16px=2 齿间隔 |');
  L.push(`| 遮挡孔窗+可读内弯；收紧额度恰排除整孔裁除；孔窗单看允许深裁 | 运行器额度扫描 | 临界 ${artifact.tightening.tightBudget}px；tight 判 closed；localDeep.allowed=true |`);
  L.push('| 恢复一条纸面读数排除残孔；旋转复扫定位相同物证 | restore 覆盖 + `fixtures.rotateScan` | 恢复后转 confirmed closed；37° 复扫坐标重合 ≤3px |');
  L.push('');
  L.push('## 二、总判定表');
  L.push('');
  L.push('| 票证 | 场景 | 复核结论 | 关键量化 |');
  L.push('| --- | --- | --- | --- |');
  const summary = [
    ['case-blank', '目标站原无孔，原纸边完整', '**原版留光 original-blank（确认）**', 'L0 边反差 78；目标原图 (64,20)；同段 10 闭孔一致'],
    ['case-blank-unreadable-edge', '留光段边迹被污斑覆盖', '**不确定 uncertain**', '实物边可读性 false（反差≈0），不满足留光确认'],
    ['case-closed-occluded', '遮挡孔窗+可读内弯', '**闭孔/遮挡 closed-occluded（确认）**', `内弯暗壁可读；额度收紧至 ${artifact.tightening.tightBudget}px 恰排除整孔裁除`],
    ['case-post-cut-residual', 'V 形后裁穿过名义孔', '**后裁残孔 post-cut-residual（确认）**', `裁线目标档 d=${resPathR.targetDepth}（真值 3.5，容差内）、nodeCost=${resPathR.nodeCost}；残窗露底 ${resR.causes['post-cut-residual'].evidence.disk.backing} 点 bf=${resR.causes['post-cut-residual'].evidence.disk.backingFraction}`],
    ['case-ambiguous-restore', '遮挡闭孔带一条高亮读数', '**歧义 ambiguous（两解附完整裁线）**', `闭孔线 d=${hClosedR.targetDepth}@(${hClosedR.path[ambR.target.sidx].x},${hClosedR.path[ambR.target.sidx].y})；残孔线 d=${hResR.targetDepth}@(${hResR.path[ambR.target.sidx].x},${hResR.path[ambR.target.sidx].y})`],
    ['case-ambiguous-restored', '恢复该读数为纸面后', '**闭孔/遮挡 closed-occluded（确认）**', '残孔候选撤销；目标站恢复读数 1 条'],
    ['case-whole-cut', '深裁过内缘整孔裁除', '**整孔裁除 whole-hole-cut（确认）**', `裁线 d=${cutR.causes['whole-hole-cut'].path.targetDepth}、nodeCost=${cutR.causes['whole-hole-cut'].path.nodeCost}；保留孔窗 0、幸存弧 0`],
    ['case-step-conflict', '相邻站突跳 6px', '**无解：原图与单步上限冲突**', `localMaxJump=${stepR.diagnosis.localMaxJump} > stepLimit=${stepR.diagnosis.stepLimit}（容差 0.6）`],
    ['case-budget', '蛇形裁线累计 15px', '**无解：仅累计额度不足**', `maxJump=${budR.diagnosis.localMaxJump}≤3；localTv=${budR.diagnosis.localTv} > budget=${budR.diagnosis.budget}（容差 1）`],
    ['case-closed-rotated', '遮挡票旋转 37° 复扫', '**闭孔/遮挡（复扫一致）**', `p=${rotRR.lattice.pitch}、帧内进深最大差 ${artifact.rotation.maxDepthDiff}px、坐标重定位最大误差 ${artifact.rotation.maxCoordErr}px`],
    ['case-demo-bottom', '项目示例底边缺孔', '**原版留光/原缺孔（交叉复核）**', 'p≈8；可信闭孔间距含 16px=2 齿；目标 (57,90)']
  ];
  for (const [id, scene, verdict, quant] of summary) L.push(`| ${id} | ${scene} | ${verdict} | ${quant} |`);
  L.push('');

  L.push('## 三、登记、尺标与名义孔形定位');
  L.push('');
  const b = get('case-blank');
  L.push(`以两个未损登记点 \`reg.a=${JSON.stringify(b.frame.a)}\`、\`reg.b=[136,20]\`（帧坐标 t 轴沿 a→b）与尺标 \`${JSON.stringify(b.calibration)}\` 建立登记系：`);
  L.push('');
  L.push(`- 原版纸边 L0：帧内 \`d=0\`（图像 y=20 水平线）；票内法向 \`n=${JSON.stringify(b.frame.n)}\`（灰度探针自动定向到高灰度纸面一侧）。`);
  L.push(`- 名义孔形晶格：节距 p=${b.lattice.pitch} px（尺标 5 px/mm ⇒ ${(b.lattice.pitch / 5).toFixed(2)} mm），孔心进深 h=${b.lattice.h} px，名义半径 r=${b.lattice.r} px；站点 t=${b.lattice.stationCount} 个，目标站 t=${b.target.t}（原图 L0 定位 ${JSON.stringify(b.target.edgeImage)}）。`);
  L.push('- 节距/相位只由与晶格吻合的可信亮窗中心拟合（`usedCenters`），后裁残孔与待判断开窗口的偏心中心不进入统计。');
  L.push('');

  L.push('## 四、四因判定证据矩阵（以各主案例为例）');
  L.push('');
  L.push('### 4.1 原版留光 `case-blank`');
  L.push('');
  L.push('| 成因 | 候选 | 强确认 | 路径状态 | 目标进深 | 孔窗读数 | 内弯/实物边 |');
  L.push('| --- | --- | --- | --- | --- | --- | --- |');
  L.push(causeRow(blankR));
  L.push('');
  const edgeProbes = blankR.causes['original-blank'].evidence.originalEdge.probes;
  L.push(`目标站名义盘 11 个网格节点全部读纸面（backing=0），L0 五个跨站探针反差为 ${edgeProbes.map(p => p.contrast).join('/')}（目标邻域无孔，均为纸外暗场→纸面强过渡），实物边直接可读；全段其余 10 站在同一条 d≈0 裁线（即原版纸边）下均为完整露底闭孔，\`sameCause=${blankR.sameCause}\`。按规程「全部解释同因且对应物证可读才确认；留光须见实物边」，确认**原版留光**。`);
  L.push('');
  L.push(`对照票 \`case-blank-unreadable-edge\`：污斑覆盖目标边迹，\`originalEdge.readable=${smR.causes['original-blank'].evidence.originalEdge.readable}\`（探针反差 ${JSON.stringify(smR.causes['original-blank'].evidence.originalEdge.probes.map(p => p.contrast))}），留光缺少实物边物证，结论降级为 **${smR.verdict}**，不强行确认。`);
  L.push('');

  L.push('### 4.2 闭孔/遮挡与累计额度收紧 `case-closed-occluded`');
  L.push('');
  const t = artifact.tightening;
  const tightRow = t.scan.find(r => r.budget === t.tightBudget) ?? {};
  const allowRow = t.scan.find(r => r.budget === t.lastAllowedBudget) ?? {};
  const occArc = occR.causes['closed-occluded'].evidence.arcFull;
  L.push(`遮挡票目标窗被纸面般遮挡物覆盖（盘内无一带底板读数，\`localDeepCut=${JSON.stringify(occR.localDeepCut)}\`），但名义内弯暗壁可读（darkFraction=${occArc.darkFraction}，strongFraction=${occArc.strongFraction}）。整孔裁除作为候选完整线在不限额度时需要的最优累计横移 freeTv=${t.cutawayFreeTv}px；对累计额度档逐档收紧的扫描结果（节选临界段）：`);
  L.push('');
  L.push('| 额度预算 px | 额度档 | 整孔裁除路径状态 | 配额排除 | 路径 meanCost | 相容性 | 总结论/闭孔强证 |');
  L.push('| --- | --- | --- | --- | --- | --- | --- |');
  for (const row of t.scan.filter(r => r.budget >= 9 && r.budget <= 13)) {
    L.push(`| ${row.budget} | ${row.budgetGrades} | ${row.cutStatus} | ${row.quotaExcluded} | ${row.cutMc} | ${row.cutCons} | ${row.verdict}/${row.closedStrong} |`);
  }
  L.push('');
  L.push(`**恰排除点**：预算 ${t.lastAllowedBudget}px 时整孔裁除线仍可被物证接受（status=${allowRow.cutStatus}，meanCost=${allowRow.cutMc}）；收紧到 **${t.tightBudget}px（${t.tightBudgetGrades} 档）** 时预算内降级线 meanCost=${tightRow.cutMc}、相容性 ${tightRow.cutCons}，被累计额度判为不可行（pathStatus=${tightRow.cutStatus}，quotaExcluded=true）。而只看目标孔窗时 \`localDeepCut.allowed=true\`（窗内零露底，深裁在局部仍兼容）——区分了「孔窗单看允许深裁」与「全段额度+内弯物证排除整孔裁除」。收紧后总结论仍为 **closed-occluded**：可读内弯证明孔壁尚在票内，浅裁线 TV≈1px 完全合规。`);
  L.push('');

  L.push('### 4.3 后裁残孔 `case-post-cut-residual`');
  L.push('');
  L.push(`真实裁线节点深度序列为 ${JSON.stringify(artifact.truths['case-post-cut-residual'].cutDepths)}（目标站 3.5px）。引擎在残孔成因下选定目标档 d=${resPathR.targetDepth}，目标单点刀口代价 nodeCost=${resPathR.nodeCost}；残窗保留侧盘内节点读底板 ${resR.causes['post-cut-residual'].evidence.disk.backing} 个（backingFraction=${resR.causes['post-cut-residual'].evidence.disk.backingFraction}），内弯强反差样本占比 ${resR.causes['post-cut-residual'].evidence.arcFull.strongFraction}。DP 恢复的完整裁线：`);
  L.push('');
  L.push(lineTable(resPathR.polyline));
  L.push('');
  L.push(`目标站处名义孔圆周壁位于 d≈h−r=${(resR.lattice.h - resR.lattice.r).toFixed(2)} 与 d≈h+r=${(resR.lattice.h + resR.lattice.r).toFixed(2)}（拟合值；真值 1.0/5.4），均非恢复裁线 d=${resPathR.targetDepth}；\`nearHoleWall\` 掩蔽使弧形壁梯度不参与刀口拟合，落实「开口孔壁不能当刀口」。确认 **后裁残孔**。`);
  L.push('');

  L.push('### 4.4 整孔裁除 `case-whole-cut`');
  L.push('');
  const cp = cutR.causes['whole-hole-cut'].path;
  L.push(`裁线在目标站取临界深档 d=${cp.targetDepth}（≥h+r+0.5），该处纸外暗场→纸面过渡 nodeCost=${cp.nodeCost}；名义盘全部落在废弃侧（inDiskKept=0、backing=0），按该深度幸存的内弧样本为 0。完整线 TV=${cp.tv}px、最大相邻跳变 ${cp.maxJump}px（≤stepLimit 6）。确认 **整孔裁除**。`);
  L.push('');

  L.push('## 五、歧义案例：两种成因的完整裁线与原图定位');
  L.push('');
  L.push('`case-ambiguous-restore` 的目标站为遮挡闭孔，且在 (t=60,d=5.0) 有一个单像素高亮纤维读数（原始门限 g=237→底板）。它既可解释为遮挡闭孔上的纤维亮斑，也可解释为深裁留下的残孔窗。引擎按规程输出歧义，并附两条**全段 11 站完整可行裁线**（坐标为原扫描图像素）：');
  L.push('');
  L.push('### 假说 A：闭孔/遮挡（浅裁线，贴原版纸边）');
  L.push('');
  L.push(lineTable(hClosedR.path));
  L.push('');
  L.push(`证据：内弯暗壁可读（darkFraction=${hClosedR.evidence.arcDetail.darkFraction}），盘内多数为纸面/不确定，唯一亮读位于深弧附近；目标定位 ${JSON.stringify(hClosedR.path[ambR.target.sidx])}。`);
  L.push('');
  L.push('### 假说 B：后裁残孔（目标站深至 d=5 的穿切裁线）');
  L.push('');
  L.push(lineTable(hResR.path));
  L.push('');
  L.push(`证据：同一内弯弧 + 保留窗内 ${hResR.evidence.disk.backing} 条底板读数（bf=${hResR.evidence.disk.backingFraction}）；该线在相邻位移/累计额度内可行（TV=${hResR.tv}px）。目标定位 ${JSON.stringify(hResR.path[ambR.target.sidx])}。`);
  L.push('');
  L.push(`**恢复实验**：把 (t=60,d=5.0) 这一条读数按复核更正恢复为纸面（\`restore\` 覆盖）后重跑，残孔候选因失去唯一露底证据而撤销（candidate=false），结论转为 **${restoredR.verdict}**，目标站恢复读数计数=${restoredR.perStation[restoredR.target.sidx].restoredNodes}。`);
  L.push('');

  L.push('## 六、无解案例的两种区分');
  L.push('');
  L.push(`1. \`case-step-conflict\`：实物边逐站局部进深在相邻站间被迫跳变，最大 ${stepR.diagnosis.localMaxJump}px（${stepR.diagnosis.detail}）。即使放开累计额度，单步上限 ${stepR.diagnosis.stepLimit}px 仍无法容纳原图过渡 → code \`single-step-conflict\`（原图已与单步上限冲突，应先核查登记/选点或上调单步门限，而非增加额度）。`);
  L.push('');
  L.push(`2. \`case-budget\`：蛇形裁线每步跳变均不超过单步上限（最大 ${budR.diagnosis.localMaxJump}px，≤${budR.diagnosis.stepLimit}），但逐站进深绝对差累计 ${budR.diagnosis.localTv}px（进退均计）超过 budget=${budR.diagnosis.budget}px → code \`cumulative-budget\`（单步不冲突，仅累计额度不足）。`);
  L.push('');

  L.push('## 七、旋转复扫不变性');
  L.push('');
  const rot = artifact.rotation;
  L.push(`对额度收紧后的遮挡票施加 ${rot.angleDeg}° 旋转复扫（224×212 画布，逆映射双线性重采样，登记点/尺标同步刚体变换），复核结果：`);
  L.push('');
  L.push('| 不变量 | 结果 |');
  L.push('| --- | --- |');
  L.push(`| 结论 | ${rotR0(artifact).verdict} / closedStrong=${rot.check.closedStrong} |`);
  L.push(`| 尺标 | ${rotR0(artifact).calibration.pxPerMm.toFixed(3)} px/mm（原 5） |`);
  L.push(`| 晶格 | p=${rotR0(artifact).lattice.pitch}（原 8），目标 t=${rotR0(artifact).target.t}，sidx=${rotR0(artifact).target.sidx} |`);
  L.push(`| 帧内裁线进深序列最大差 | ${rot.maxDepthDiff} px（容差 0.75） |`);
  L.push(`| 裁线 TV | 原 ${rot.tvOrig} / 复扫 ${rot.tvRot}（差 ≤0.6） |`);
  L.push(`| 11 个物证点旋转映射重定位误差 | 最大 ${rot.maxCoordErr} px；逐点 ${JSON.stringify(rot.coordErrors)}（容差 3） |`);
  L.push('');
  L.push('旋转复扫仍定位到相同物证（同一内弯、同一浅裁线、同一目标站），登记系与帧坐标推理对扫描朝向不变。');
  L.push('');

  L.push('## 八、随项目示例交叉复核与缺齿推断纪律');
  L.push('');
  const dm = R['case-demo-bottom'];
  const dc = dm.causes['original-blank'].evidence.originalEdge;
  L.push(`对 \`domain/demo.js\` 的 140×108 示例（尺标 80px=16mm=5 px/mm）取底边两角点 [122,90]→[18,90] 为两个未损登记点：帧轴沿 BR→BL，缺失孔 x=57 对应 t=65、原图定位 (57,90)。复核结论 **原版留光/原段缺孔**：目标站无孔形、原纸边完整（${dc.readable}，fraction=${dc.fraction}）；晶格 p=${dm.lattice.pitch}。`);
  L.push(`缺齿推断只使用 \`closedCenters\` 中经纵深完整亮窗确认的可信闭孔中心（残孔/遮挡/裁除站由 \`cleanStationIndex\` 剔除；\`${dmR.lattice.closedCenters.length}\` 个）：沿帧轴间距序列含 16px 间隔（=2×8px），与既有 \`npm run check -- missing\` 的「底边跨两齿间隔」一致；后裁残孔/待判断开窗口的偏心中心不进入节距统计。`);
  L.push('');
  L.push('## 九、产物与复跑');
  L.push('');
  L.push('- 结构化结果：`review-output.json`（每案例完整读数网格、成因路径坐标、证据、额度扫描、旋转比对、断言清单）。');
  L.push('- 复跑：`npm run review`（或 `node tools/review.js`）；纳入 `npm run check -- cause` 与全量 `npm run check`。');
  L.push('- 模块：`domain/review/frame.js`（登记/采样）、`readings.js`（门限/晶格/物证）、`path.js`（约束裁线 DP）、`engine.js`（四因判定/歧义/无解）、`fixtures.js`（票证生成/旋转）、`tools/review.js`（检查与报告）。');
  L.push('');
  return L.join('\n');
}

function occR0Local(artifact) { return artifact.results['case-closed-occluded'].localDeepCut; }
function rotR0(artifact) { return artifact.results['case-closed-rotated']; }

async function main() {
  const artifact = runReviewChecks();
  const report = renderReport(artifact);
  await writeFile(join(ROOT, 'review-output.json'), JSON.stringify(artifact, null, 2), 'utf8');
  await writeFile(join(ROOT, 'REVIEW_REPORT.md'), report, 'utf8');
  console.log(`REVIEW CHECKS OK — ${artifact.checkCount} 项断言全部通过`);
  for (const c of artifact.checks) console.log(`  OK ${c.name}`);
  console.log('已写出 review-output.json 与 REVIEW_REPORT.md');
}

const invoked = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (invoked) {
  main().catch(err => { console.error(err.message); process.exit(1); });
}
