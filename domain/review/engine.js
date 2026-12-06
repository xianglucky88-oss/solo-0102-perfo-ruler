// 邮票边缺孔成因复核主流程（规程的可执行实现）。
import { buildFrame, sampleFrame } from './frame.js';
import {
  resolveQuery, calibrate, buildGrid, fitLattice,
  arcEvidence, originalEdgeEvidence, diskReadStats, CLS
} from './readings.js';
import { searchPath, probePenalty, depthGrades, nearHoleWall } from './path.js';

export const CAUSES = {
  BLANK: 'original-blank',       // 原版留光（原段未打孔，须见实物边）
  CLOSED: 'closed-occluded',    // 闭孔/遮挡（孔形仍在，窗被遮挡，内弯可读）
  RESIDUAL: 'post-cut-residual',// 后裁残孔（裁线穿过名义孔，留开口弧窗）
  CUTAWAY: 'whole-hole-cut',    // 整孔裁除（裁线深过名义孔内缘）
  UNCERTAIN: 'uncertain',
  NOSOLUTION: 'no-solution'
};

export const CAUSE_LABEL = {
  [CAUSES.BLANK]: '原版留光',
  [CAUSES.CLOSED]: '闭孔/遮挡',
  [CAUSES.RESIDUAL]: '后裁残孔',
  [CAUSES.CUTAWAY]: '整孔裁除'
};

function calibrationSamples(asset, frame, q) {
  const tLo = q.tLo ?? 0, tHi = q.tHi ?? frame.span;
  const vals = [];
  for (let t = tLo; t <= tHi + 1e-9; t += 1) {
    for (let d = q.dMin; d <= q.dMax + 1e-9; d += q.dd) {
      const g = sampleFrame(asset, frame, t, d);
      if (g !== null) vals.push(g);
    }
  }
  return vals;
}

function pickTargetSidx(lat, spec) {
  if (spec.target?.sidx !== undefined) return spec.target.sidx;
  if (spec.target?.i !== undefined) return Math.max(0, lat.stations.findIndex(s => s.i === spec.target.i));
  if (spec.target?.t !== undefined) {
    let best = 0, bd = Infinity;
    lat.stations.forEach((s, idx) => { const dd = Math.abs(s.t - spec.target.t); if (dd < bd) { bd = dd; best = idx; } });
    return best;
  }
  return Math.floor(lat.stations.length / 2);
}

// 各成因在目标站允许的裁线进深区间。
function predicateFor(cause, lat, q) {
  const tol = q.geoTol ?? 0.8;
  const deep = q.cutDeepTol ?? 0.5;
  const blankTol = q.blankDepthTol ?? 0.8;
  if (cause === CAUSES.BLANK) return d => Math.abs(d) <= blankTol;
  if (cause === CAUSES.CLOSED) return d => d <= lat.h - lat.r + tol;
  if (cause === CAUSES.RESIDUAL) return d => d >= lat.h - lat.r - tol && d <= lat.h + lat.r + tol;
  if (cause === CAUSES.CUTAWAY) return d => d >= lat.h + lat.r + deep;
  return () => true;
}

function nearestGrade(depths, target) {
  let k = 0, bd = Infinity;
  depths.forEach((d, i) => { const v = Math.abs(d - target); if (v < bd) { bd = v; k = i; } });
  return k;
}

// 为某成因选定目标站的代表进深档：
// 留光/闭孔贴原版边 d≈0；整孔裁除取恰过内缘的最深临界档；
// 后裁残孔在穿孔区间内联合「刀口过渡代价 + 残窗露底读数 + 几何中深部」选档。
function chooseTargetK(cause, ctx) {
  const { asset, frame, lat, q, gates, grid, sidx, depths } = ctx;
  const t = lat.stations[sidx].t;
  if (cause === CAUSES.BLANK) return nearestGrade(depths, 0);
  if (cause === CAUSES.CLOSED) return nearestGrade(depths, q.closedTargetDepth ?? 0);
  if (cause === CAUSES.CUTAWAY) {
    const dMin = lat.h + lat.r + (q.cutDeepTol ?? 0.5);
    let k = depths.findIndex(d => d >= dMin - 1e-9);
    return k < 0 ? depths.length - 1 : k;
  }
  // RESIDUAL：按“保留侧名义盘应露底、废弃侧不应有亮读”的读数拟合选档；
  // 不使用目标站刀口代价（裁线穿过孔时该处本无纸面刀口，孔壁不能当刀口）。
  const predR = predicateFor(CAUSES.RESIDUAL, lat, q);
  const st0 = lat.stations[sidx];
  let bestK = nearestGrade(depths, lat.h);
  let bestScore = Infinity;
  for (let k = 0; k < depths.length; k += 1) {
    const d = depths[k];
    if (!predR(d)) continue;
    let score = 0;
    for (const node of grid.matrix[sidx]) {
      const rho = Math.hypot(node.t - st0.t, node.d - lat.h);
      if (rho > lat.r + 0.35) continue;
      const kept = node.d >= d - 1e-6;
      if (kept) { if (node.cls !== CLS.BACKING) score += 1; }
      else if (node.cls === CLS.BACKING) score += 1;
    }
    score += Math.abs(d - (lat.h + lat.r * 0.5)) * 0.02;
    if (score < bestScore) { bestScore = score; bestK = k; }
  }
  return bestK;
}

function evidencePathAcceptable(res, q) {
  return res.ok &&
    res.meanSegmentCost <= (q.pathCostMax ?? 0.55) &&
    res.consistency >= (q.pathConsistencyMin ?? 0.6);
}

// 逐站独立读取实物刀口进深（掩蔽名义孔壁弧），用于无解的单步/累计区分。
function localEdgeDepths(asset, frame, lat, q, gates) {
  return lat.stations.map((st, idx) => {
    let bestD = null, bestC = -Infinity;
    for (let d = q.dMin; d <= q.dMax + 1e-9; d += 0.25) {
      if (nearHoleWall(lat, st.t, d, 0.5)) continue;
      const a = sampleFrame(asset, frame, st.t, d - 0.8);
      const b = sampleFrame(asset, frame, st.t, d + 0.8);
      if (a === null || b === null) continue;
      const c = b - a;
      if (c > bestC) { bestC = c; bestD = d; }
    }
    return { sidx: idx, t: st.t, depth: bestC >= q.edgeGradient ? Number(bestD.toFixed(2)) : null, contrast: Math.round(bestC) };
  });
}

function evaluateCause(cause, ctx) {
  const { q, sidx, depths } = ctx;
  const pred = predicateFor(cause, ctx.lat, q);
  const targetK = chooseTargetK(cause, ctx);
  const forcedPredicate = k => k === targetK;
  if (!pred(depths[targetK])) {
    return {
      cause, label: CAUSE_LABEL[cause], candidate: false, strong: false,
      pathStatus: 'target-out-of-range', quotaExcluded: false,
      reason: '该成因的目标进深档不在可行区间', evidence: null
    };
  }
  const searched = searchPath({ ...ctx.searchBase, targetSidx: sidx, targetPredicate: forcedPredicate });
  const free = searchPath({
    ...ctx.searchBase, q: { ...q, budget: Infinity },
    targetSidx: sidx, targetPredicate: forcedPredicate
  });
  const base = { cause, label: CAUSE_LABEL[cause], searched };
  if (!searched.ok) {
    return {
      ...base, candidate: false, strong: false, pathStatus: searched.fail, quotaExcluded: false,
      reason: `可行裁线搜索失败：${searched.fail}`
    };
  }
  const cDepth = searched.depths[searched.labels[sidx]];
  const stats = diskReadStats(ctx.grid, ctx.lat, sidx, cDepth);
  const arcFull = arcEvidence(ctx.asset, ctx.frame, ctx.lat, sidx, q, ctx.gates, null);
  const arc = arcEvidence(ctx.asset, ctx.frame, ctx.lat, sidx, q, ctx.gates, cDepth);
  const edge0 = originalEdgeEvidence(ctx.asset, ctx.frame, ctx.lat, sidx, q);
  const nodeCost = probePenalty(ctx.asset, ctx.frame, ctx.lat, q, ctx.gates, ctx.lat.stations[sidx].t, cDepth);
  const pathOk = evidencePathAcceptable(searched, q);
  const freeTv = free.ok ? free.tv : null;
  const quotaExcluded = Number.isFinite(q.budget) && freeTv !== null &&
    freeTv > q.budget + 1e-6 && !pathOk;
  const paperLike = stats && stats.inDiskKept ? (stats.paper + stats.uncertain) / stats.inDiskKept : 0;

  const ev = {
    targetDepth: Number(cDepth.toFixed(2)), targetK, nodeCost: Number(nodeCost.toFixed(3)),
    stats, arc, arcFull, originalEdge: edge0,
    pathConsistency: searched.consistency, meanSegmentCost: searched.meanSegmentCost,
    tv: searched.tv, maxJump: searched.maxJump, freeTv,
    quota: Number.isFinite(q.budget) ? q.budget : null,
    polyline: searched.polyline
  };

  let candidate = false, strong = false, reasons = [];
  if (!pathOk) reasons.push(`裁线与全段实物边相容性不足(meanCost=${searched.meanSegmentCost},cons=${searched.consistency})`);
  if (quotaExcluded) reasons.push(`该成因完整裁线需累计横移 ${freeTv}px，超过额度 ${q.budget}px`);

  if (cause === CAUSES.BLANK) {
    const noBacking = (stats?.backingFraction ?? 1) <= (q.blankBackMax ?? 0.15);
    const noArc = !arcFull.readable;
    if (edge0.readable && noBacking && noArc && pathOk) { candidate = true; strong = true; }
    else {
      if (!edge0.readable) reasons.push('原版纸边实物边不可读（留光须见实物边）');
      if (!noBacking) reasons.push(`名义孔形仍有露底(${stats?.backingFraction?.toFixed(2)})`);
      if (!noArc) reasons.push('目标站存在内弯弧，不符合原版无孔');
    }
  }
  if (cause === CAUSES.CLOSED) {
    const windowPaper = stats && stats.backingFraction <= (q.closedOpenLimit ?? 0.3) && paperLike >= 0.55;
    const edgeFit = nodeCost <= (q.nodeCostMax ?? 0.9);
    if (arcFull.readable && windowPaper && pathOk && edgeFit) { candidate = true; strong = true; }
    else {
      if (!arcFull.readable) reasons.push('未见可读内弯/孔壁');
      if (!windowPaper) reasons.push(`孔窗露底占比 ${stats?.backingFraction?.toFixed(2)} 过高或纸面读数不足`);
      if (!edgeFit) reasons.push(`目标进深 ${cDepth} 处无刀口过渡(nodeCost=${nodeCost.toFixed(2)})`);
    }
  }
  if (cause === CAUSES.RESIDUAL) {
    const hasWindow = arcFull.readable && stats && stats.backing >= 1;
    if (hasWindow && searched.ok) candidate = true;
    const strongWindow = stats && stats.backing >= (q.residualMinBacking ?? 2) &&
      stats.backingFraction >= (q.readBackFraction ?? 0.34) && arcFull.readable;
    if (candidate && strongWindow && pathOk && nodeCost <= (q.residualNodeCostMax ?? 1.2)) strong = true;
    else if (!hasWindow) reasons.push(`残孔保留窗露底证据不足(backing=${stats?.backing ?? 0},arc=${arcFull.readable})`);
    else if (!strongWindow) reasons.push(`残孔窗露底强度不足(backing=${stats?.backing ?? 0},bf=${stats?.backingFraction?.toFixed(2)})`);
    else reasons.push(`残孔裁线物证相容性不足(mc=${searched.meanSegmentCost},node=${nodeCost.toFixed(2)})`);
  }
  if (cause === CAUSES.CUTAWAY) {
    const deepEdge = nodeCost <= (q.nodeCostMax ?? 0.9);
    const noRemnant = stats && stats.backing === 0 && arc.surviving === 0;
    if (pathOk && deepEdge && noRemnant && !quotaExcluded) { candidate = true; strong = true; }
    else {
      if (quotaExcluded) reasons.push('累计额度不足，整孔裁除的全段裁线不可行');
      else if (!deepEdge) reasons.push(`深裁位置 ${cDepth} 无实物刀口过渡(nodeCost=${nodeCost.toFixed(2)})`);
      if (!noRemnant) reasons.push(`深裁后仍见孔窗露底或幸存内弯(backing=${stats?.backing},arcSurv=${arc.surviving})`);
    }
  }
  return {
    ...base, candidate, strong,
    pathStatus: quotaExcluded ? 'budget' : (searched.ok ? (pathOk ? 'ok' : 'evidence') : searched.fail),
    quotaExcluded, evidence: ev, reasons
  };
}

function localDeepCutAllowed(grid, lat, sidx) {
  const st = lat.stations[sidx];
  let backingInWindow = 0, nodes = 0;
  for (const node of grid.matrix[sidx]) {
    const rho = Math.hypot(node.t - st.t, node.d - lat.h);
    if (rho <= lat.r + 0.35) { nodes += 1; if (node.cls === CLS.BACKING) backingInWindow += 1; }
  }
  return { allowed: backingInWindow === 0, backingInWindow, windowNodes: nodes };
}

function round(v) { return v === null || v === undefined ? null : Number(Number(v).toFixed(2)); }
function frameInfo(frame) {
  return { a: frame.a.map(round), e: frame.e.map(v => Number(v.toFixed(5))), n: frame.n.map(v => Number(v.toFixed(5))), span: round(frame.span) };
}
function summarizeGrid(grid) {
  const counts = { paper: 0, backing: 0, uncertain: 0 };
  for (const n of grid.nodes) counts[n.cls] += 1;
  return { nodeCount: grid.nodes.length, counts, depths: grid.depths };
}

function serializeCause(c) {
  return {
    cause: c.cause, label: c.label, candidate: c.candidate, strong: c.strong,
    pathStatus: c.pathStatus, quotaExcluded: c.quotaExcluded, reasons: c.reasons,
    path: c.searched?.ok ? {
      tv: c.evidence.tv, maxJump: c.evidence.maxJump, freeTv: c.evidence.freeTv, quota: c.evidence.quota,
      targetK: c.evidence.targetK, targetDepth: c.evidence.targetDepth, nodeCost: c.evidence.nodeCost,
      consistency: c.evidence.pathConsistency, meanSegmentCost: c.evidence.meanSegmentCost,
      polyline: c.evidence.polyline
    } : null,
    evidence: c.evidence ? {
      targetDepth: c.evidence.targetDepth, nodeCost: c.evidence.nodeCost,
      arc: {
        readable: c.evidence.arc.readable, darkFraction: c.evidence.arc.darkFraction,
        gradient: c.evidence.arc.gradient, strongFraction: c.evidence.arc.strongFraction,
        medianContrast: c.evidence.arc.medianContrast, surviving: c.evidence.arc.surviving
      },
      arcFull: c.evidence.arcFull ? {
        readable: c.evidence.arcFull.readable, darkFraction: c.evidence.arcFull.darkFraction,
        strongFraction: c.evidence.arcFull.strongFraction, medianContrast: c.evidence.arcFull.medianContrast
      } : null,
      originalEdge: {
        readable: c.evidence.originalEdge.readable, fraction: c.evidence.originalEdge.fraction,
        probes: c.evidence.originalEdge.probes
      },
      disk: c.evidence.stats ? {
        inDiskAll: c.evidence.stats.inDiskAll, inDiskKept: c.evidence.stats.inDiskKept,
        backing: c.evidence.stats.backing, paper: c.evidence.stats.paper, uncertain: c.evidence.stats.uncertain,
        backingFraction: Number(c.evidence.stats.backingFraction.toFixed(3)),
        paperFraction: Number(c.evidence.stats.paperFraction.toFixed(3)),
        nodes: c.evidence.stats.nodes
      } : null
    } : null
  };
}

export function reviewCase(spec) {
  const q = resolveQuery(spec.query ?? {});
  const asset = spec.asset ?? spec;
  if (!asset.gray) throw new Error('复核素材缺少 gray');
  const frame = buildFrame(asset, spec.reg);
  const samples = calibrationSamples(asset, frame, q);
  const gates = calibrate(asset, frame, q, samples);
  const lat = fitLattice(asset, frame, q, gates);
  if (!lat.ok) {
    return { id: spec.id, title: spec.title, ok: false, stage: 'lattice', ...lat, frame: frameInfo(frame), gates };
  }
  const sidx = pickTargetSidx(lat, { ...spec, target: spec.target ?? q.target });
  const grid = buildGrid(asset, frame, lat, q, gates, spec.restore ?? []);
  const depths = depthGrades(q);
  const searchBase = { asset, frame, lat, q, gates };

  // 全段无目标限制的最优裁线（同因检查）。
  const globalPath = searchPath(searchBase);
  // 逐站局部实物边深度 -> 单步相邻位移与整段累计横移（进退均计）。
  const edgeStations = localEdgeDepths(asset, frame, lat, q, gates);
  const localDepths = edgeStations.map((e, idx) => e.depth ?? (globalPath.ok ? globalPath.depths[globalPath.labels[idx]] : 0));
  let localMaxJump = 0, localTv = 0;
  for (let i = 1; i < localDepths.length; i += 1) {
    const j = Math.abs(localDepths[i] - localDepths[i - 1]);
    localMaxJump = Math.max(localMaxJump, j);
    localTv += j;
  }

  const ctx = { ...searchBase, grid, sidx, depths, searchBase };
  const causes = {};
  for (const cause of Object.keys(CAUSE_LABEL)) {
    causes[cause] = evaluateCause(cause, ctx);
  }
  const candidates = Object.values(causes).filter(c => c.candidate);
  const localDeep = localDeepCutAllowed(grid, lat, sidx);

  const perStation = lat.stations.map((st, idx) => {
    const cD = globalPath.ok ? globalPath.depths[globalPath.labels[idx]] : 0;
    const stats = diskReadStats(grid, lat, idx, cD);
    return {
      sidx: idx, i: st.i, t: st.t,
      cleanClosed: lat.cleanStationIndex.includes(st.i),
      localEdgeDepth: localDepths[idx],
      backing: stats?.backing ?? 0,
      backingFraction: Number((stats?.backingFraction ?? 0).toFixed(2)),
      restoredNodes: (grid.matrix[idx] || []).filter(n => n.restored).length
    };
  });
  const others = perStation.filter(p => p.sidx !== sidx);
  const sameCause = globalPath.ok && others.every(p => p.backing >= 1);

  let verdict = CAUSES.UNCERTAIN;
  let code = null;
  let diagnosis = null;
  const jumpTol = q.dd + 0.1;
  const tvTol = 1.0;
  if (localMaxJump > q.stepLimit + jumpTol) {
    verdict = CAUSES.NOSOLUTION; code = 'single-step-conflict';
    diagnosis = {
      code, localMaxJump: Number(localMaxJump.toFixed(2)), localTv: Number(localTv.toFixed(2)),
      stepLimit: q.stepLimit, budget: q.budget, jumpTol,
      edgeStations,
      detail: `原图各等距站点的实物边进深在相邻站间被迫位移 ${localMaxJump.toFixed(2)}px，超过单步上限 ${q.stepLimit}px（容差 ${jumpTol}）：原图已与单步上限冲突`
    };
  } else if (Number.isFinite(q.budget) && localTv > q.budget + tvTol) {
    verdict = CAUSES.NOSOLUTION; code = 'cumulative-budget';
    diagnosis = {
      code, localMaxJump: Number(localMaxJump.toFixed(2)), localTv: Number(localTv.toFixed(2)),
      stepLimit: q.stepLimit, budget: q.budget, tvTol, edgeStations,
      detail: `相邻位移均不超过单步上限（最大 ${localMaxJump.toFixed(2)}px），但全段实际累计横移 ${localTv.toFixed(2)}px（进退均计）超过额度 ${q.budget}px（容差 ${tvTol}）：仅累计额度不足`
    };
  } else if (candidates.length >= 2) {
    verdict = 'ambiguous';
  } else if (candidates.length === 1) {
    verdict = candidates[0].cause;
  }

  const hypotheses = verdict === 'ambiguous'
    ? candidates.map(c => ({
        cause: c.cause, label: c.label,
        path: c.evidence.polyline, tv: c.evidence.tv, freeTv: c.evidence.freeTv,
        maxJump: c.evidence.maxJump, targetDepth: c.evidence.targetDepth, nodeCost: c.evidence.nodeCost,
        evidence: {
          arc: c.evidence.arcFull.readable, arcDetail: {
            darkFraction: c.evidence.arcFull.darkFraction, strongFraction: c.evidence.arcFull.strongFraction,
            medianContrast: c.evidence.arcFull.medianContrast,
            pathSurviving: c.evidence.arc.surviving
          },
          originalEdge: c.evidence.originalEdge.readable,
          disk: c.evidence.stats ? {
            backing: c.evidence.stats.backing, paper: c.evidence.stats.paper,
            uncertain: c.evidence.stats.uncertain, backingFraction: Number(c.evidence.stats.backingFraction.toFixed(2))
          } : null,
          pathConsistency: c.evidence.pathConsistency, meanSegmentCost: c.evidence.meanSegmentCost
        },
        reasons: c.reasons
      }))
    : [];

  const confirmedCause = Object.values(CAUSE_LABEL).includes(verdict) ? verdict : null;
  const confirmedPath = confirmedCause ? causes[confirmedCause]?.evidence?.polyline ?? null : null;

  return {
    id: spec.id, title: spec.title, clause: spec.clause ?? null, ok: true,
    frame: frameInfo(frame),
    calibration: {
      pxPerMm: frame.pxPerMm,
      gates: {
        paperLevel: round(gates.paperLevel), backLevel: round(gates.backLevel), darkLevel: round(gates.darkLevel),
        backMin: round(gates.backMin), paperLow: round(gates.paperLow), paperHigh: round(gates.paperHigh)
      }
    },
    lattice: {
      pitch: lat.pitch, t0: lat.t0, h: lat.h, r: lat.r, stationCount: lat.stations.length,
      usedCenters: lat.usedCenters, closedCenters: lat.closedCenters, cleanStationIndex: lat.cleanStationIndex
    },
    target: {
      sidx, i: lat.stations[sidx].i, t: Number(lat.stations[sidx].t.toFixed(2)),
      edgeImage: { x: round(frame.a[0] + frame.e[0] * lat.stations[sidx].t), y: round(frame.a[1] + frame.e[1] * lat.stations[sidx].t) }
    },
    constraints: {
      stepLimit: q.stepLimit, budget: q.budget, dd: q.dd,
      stepGrades: Math.round(q.stepLimit / q.dd),
      budgetGrades: Number.isFinite(q.budget) ? Math.floor(q.budget / q.dd + 1e-9) : null
    },
    readings: summarizeGrid(grid),
    gridNodes: grid.nodes.map(n => ({ i: n.i, j: n.j, t: n.t, d: n.d, g: n.g === null ? null : Math.round(n.g), cls: n.cls, restored: n.restored })),
    edgeStations, localEdgeDepths: localDepths.map(Number), localMaxJump: Number(localMaxJump.toFixed(2)), localTv: Number(localTv.toFixed(2)),
    globalPath: globalPath.ok ? {
      tv: globalPath.tv, maxJump: globalPath.maxJump, consistency: globalPath.consistency,
      meanSegmentCost: globalPath.meanSegmentCost, polyline: globalPath.polyline
    } : null,
    perStation, sameCause, localDeepCut: localDeep,
    causes: Object.fromEntries(Object.values(causes).map(c => [c.cause, serializeCause(c)])),
    verdict, code, diagnosis,
    confirmedCause, confirmedPath, hypotheses,
    restored: (spec.restore ?? []).map(o => ({ t: o.t, d: o.d, cls: o.cls }))
  };
}
