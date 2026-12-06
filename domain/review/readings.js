// 门限读数、等距站点×等距进深档网格、名义孔形晶格拟合与物证可读性度量。
import {bilinear, quantile, sampleFrame} from './frame.js';

export const CLS = { PAPER: 'paper', BACKING: 'backing', UNCERTAIN: 'uncertain' };

export const DEFAULT_QUERY = {
  tLo: null, tHi: null,           // 站点轴采样区间（帧坐标 t）
  pitchRange: [5, 12],            // 可信相邻孔中心距范围（px）
  hRange: [1.5, 6.5],             // 名义孔中心进深搜索范围
  dMin: -2, dMax: 9, dd: 0.5,    // 等距进深档
  tStep: 0.5,                     // 沿轴细采样步长
  stepLimit: 4,                   // 相邻站点裁线进深最大位移（px）
  budget: 32,                     // 整段累计横移上限（px，进退均计）；Infinity 表示不限
  paperTol: 15,                   // 纸面门限半宽
  backMargin: 52,                 // 底板读数须高于纸面估计的量
  backMin: 168,                   // 底板绝对门限
  edgeGradient: 42,               // 实物边/刀口过渡的最小灰度反差
  arcDarkGap: 22,                 // 内弯暗壁相对纸面的最小灰度差
  arcGradient: 0.5,               // 内弯径向反差归一化阈值
  readBackFraction: 0.34,         // 残孔保留窗露底比例门槛
  closedBackFraction: 0.55       // 完整闭孔名义盘内露底比例门槛
};

export function resolveQuery(query = {}) {
  return { ...DEFAULT_QUERY, ...query,
    pitchRange: query.pitchRange ?? DEFAULT_QUERY.pitchRange };
}

// 从网格样本的灰度分布标定纸面/底板/纸外暗场三级门限。
export function calibrate(asset, frame, q, gridSamples) {
  const vals = gridSamples.filter(g => g !== null).sort((a, b) => a - b);
  const paper = quantile(vals, 0.5);
  const back = quantile(vals, 0.985);
  const dark = quantile(vals, 0.04);
  const gates = {
    paperLow: paper - q.paperTol,
    paperHigh: paper + q.paperTol,
    backMin: Math.max(q.backMin, paper + q.backMargin),
    paperLevel: paper, backLevel: back, darkLevel: dark
  };
  return gates;
}

export function classify(g, gates) {
  if (g === null || g === undefined || Number.isNaN(g)) return CLS.UNCERTAIN;
  if (g >= gates.backMin) return CLS.BACKING;
  if (g >= gates.paperLow && g <= gates.paperHigh) return CLS.PAPER;
  return CLS.UNCERTAIN;
}

// 等距站点（由晶格给出 t_i）× 等距进深档 d_j 的读数网格。
// overrides: [{t,d,cls}] 模拟恢复/更正一条纸面读数（按帧坐标就近匹配节点）。
export function buildGrid(asset, frame, lat, q, gates, overrides = []) {
  const depths = [];
  for (let d = q.dMin; d <= q.dMax + 1e-9; d += q.dd) depths.push(Number(d.toFixed(4)));
  const matchOverride = (t, d) => overrides.find(o =>
    Math.abs(o.t - t) <= Math.max(0.35, q.tStep) && Math.abs(o.d - d) <= q.dd * 0.6);
  const nodes = [];
  const matrix = lat.stations.map((st, i) => depths.map((d, j) => {
    const g = sampleFrame(asset, frame, st.t, d);
    let cls = classify(g, gates);
    const ov = matchOverride(st.t, d);
    if (ov) cls = ov.cls;
    const node = { i, j, t: st.t, d, g, cls, restored: Boolean(ov), restoredCls: ov?.cls ?? null };
    nodes.push(node);
    return node;
  }));
  return { depths, nodes, matrix };
}

// 沿固定进深的一维细剖面（带灰度）。
export function axisProfile(asset, frame, tLo, tHi, step, d) {
  const rows = [];
  for (let t = tLo; t <= tHi + 1e-9; t += step) {
    rows.push({ t: Number(t.toFixed(4)), g: sampleFrame(asset, frame, t, d) });
  }
  return rows;
}

export function depthProfile(asset, frame, t, dLo, dHi, step = 0.25) {
  const rows = [];
  for (let d = dLo; d <= dHi + 1e-9; d += step) {
    rows.push({ d: Number(d.toFixed(3)), g: sampleFrame(asset, frame, t, d) });
  }
  return rows;
}

function runs(profile, predicate, minWidth, step) {
  const out = [];
  let start = -1, sum = 0, mass = 0;
  const coord = row => (row.t !== undefined ? row.t : row.d);
  const flush = (end) => {
    if (start >= 0) {
      const width = (end - start) * step;
      if (width >= minWidth) out.push({ start: coord(profile[start]), end: coord(profile[end - 1]), position: sum / mass, width });
    }
    start = -1; sum = 0; mass = 0;
  };
  for (let k = 0; k < profile.length; k += 1) {
    const row = profile[k];
    if (row.g !== null && predicate(row.g)) {
      if (start < 0) start = k;
      const w = Math.max(1, row.g);
      sum += coord(row) * w; mass += w;
    } else flush(k);
  }
  flush(profile.length);
  return out;
}

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// 只依据可信的完整闭孔亮窗间距拟合名义节距/相位/孔深/孔半径。
// 后裁残孔与待判断开窗口的偏心中心不进入节距统计（规程第 10 条）。
export function fitLattice(asset, frame, q, gates) {
  const tLo = q.tLo ?? 0;
  const tHi = q.tHi ?? frame.span;
  // 取孔深走廊内逐 t 的最大灰度，完整孔与残孔都会形成亮窗，遮挡孔不会。
  const depthProbes = [];
  for (let d = q.hRange[0]; d <= q.hRange[1] + 1e-9; d += 0.5) depthProbes.push(d);
  const fine = [];
  for (let t = tLo; t <= tHi + 1e-9; t += q.tStep) {
    let mx = -1;
    for (const d of depthProbes) {
      const g = sampleFrame(asset, frame, t, d);
      if (g !== null && g > mx) mx = g;
    }
    fine.push({ t: Number(t.toFixed(4)), g: mx < 0 ? null : mx });
  }
  const brightT = gates.paperLevel + 0.42 * (gates.backLevel - gates.paperLevel);
  const windows = runs(fine, g => g >= brightT, 1.6, q.tStep);
  const centers = windows.map(w => w.position);
  const [pMin, pMax] = q.pitchRange;
  const spacings = centers.slice(1).map((c, k) => c - centers[k]).filter(d => d >= pMin && d <= pMax);
  if (spacings.length < 2) {
    return { ok: false, reason: '可信闭孔间距不足，无法定位名义孔形', tLo, tHi, centers, windows };
  }
  const pitch = median(spacings);
  // 相位：把各亮窗中心按节距归整到整数站点。
  let t0 = median(centers.map(c => c - Math.round((c - centers[0]) / pitch) * pitch));
  t0 = t0 - Math.round((t0 - tLo) / pitch) * pitch; // 使站点索引从区间起点附近整齐展开
  const iLo = Math.ceil((tLo - t0) / pitch - 1e-9);
  const iHi = Math.floor((tHi - t0) / pitch + 1e-9);
  const stations = [];
  for (let i = iLo; i <= iHi; i += 1) stations.push({ i, t: Number((t0 + i * pitch).toFixed(4)) });
  // 用深度方向完整亮区间标定 h 与 r：仅采纳纵深亮宽足够的干净闭孔站，
  // 并把每个深度拟合与其所属站绑定（残孔/遮挡/裁除站不会被标记为可信闭孔）。
  const depthFits = [];
  stations.forEach((st, sidx) => {
    const dp = depthProfile(asset, frame, st.t, q.dMin, q.dMax, 0.25);
    const brightRun = runs(dp, g => g >= gates.backMin - 8, 2.6, 0.25);
    if (brightRun.length) {
      const run = brightRun.sort((a, b) => b.width - a.width)[0];
      // runs 的 start/end 是深度坐标（profile 行字段同为 d 键）
      const dA = run.start, dB = run.end;
      if (dB - dA >= 3.0) depthFits.push({ sidx, i: st.i, h: (dA + dB) / 2, r: (dB - dA) / 2, dA, dB });
    }
  });
  let h = q.hRange[0] + (q.hRange[1] - q.hRange[0]) / 2;
  let r = 2.2;
  const cleanSidx = new Set();
  if (depthFits.length >= 2) {
    h = median(depthFits.map(f => f.h));
    r = median(depthFits.map(f => f.r));
    for (const f of depthFits) {
      if (Math.abs(f.h - h) < 0.8 && Math.abs(f.r - r) < 0.8) cleanSidx.add(f.sidx);
    }
  }
  const cleanStationIndex = [...cleanSidx].sort((a, b) => a - b).map(sidx => stations[sidx].i);
  // 只有与拟合晶格吻合的亮窗中心才算节距/相位来源。
  const usedCenters = centers.filter(c => Math.abs(((c - t0) / pitch) - Math.round((c - t0) / pitch)) < 0.18);
  // 严格的可信闭孔中心：必须落在被纵深完整亮窗确认的干净站附近。
  const closedCenters = centers.filter(c => stations.some((st, idx) => cleanSidx.has(idx) && Math.abs(c - st.t) < 0.8));
  return {
    ok: true, pitch: Number(pitch.toFixed(3)), t0: Number(t0.toFixed(3)),
    h: Number(h.toFixed(3)), r: Number(r.toFixed(3)),
    stations, centers, usedCenters, closedCenters, cleanStationIndex,
    brightThreshold: Number(brightT.toFixed(1))
  };
}

// 名义内弯（朝向票内的半圆壁）可读性：暗壁占比 + 径向反差。
export function arcEvidence(asset, frame, lat, sidx, q, gates, surviveDepth = null) {
  const paperLevel = gates?.paperLevel ?? 88;
  const darkGap = q?.arcDarkGap ?? 22;
  const gradThreshold = q?.arcGradient ?? 0.5;
  const st = lat.stations[sidx]; // sidx 为 lat.stations 数组下标
  if (!st) return { score: 0, darkFraction: 0, gradient: 0, readable: false, surviving: 0, samples: [] };
  const samples = [];
  const contrasts = [];
  let dark = 0, gradSum = 0, n = 0, surviving = 0;
  for (let k = 0; k <= 14; k += 1) {
    const phi = Math.PI * (0.08 + 0.84 * k / 14); // 内半弧 φ∈(0,π)
    const ct = Math.cos(phi), sd = Math.sin(phi);
    const arcT = st.t + lat.r * ct, arcD = lat.h + lat.r * sd;
    if (surviveDepth !== null && arcD < surviveDepth - 0.3) continue; // 已被裁线去除的弧不算物证
    surviving += 1;
    const gArc = sampleFrame(asset, frame, arcT, arcD);
    const gOut = sampleFrame(asset, frame, st.t + (lat.r + 0.9) * ct, lat.h + (lat.r + 0.9) * sd);
    const gIn = sampleFrame(asset, frame, st.t + (lat.r - 0.9) * ct, lat.h + (lat.r - 0.9) * sd);
    if (gArc === null) continue;
    n += 1;
    if (gArc <= paperLevel - darkGap) dark += 1;
    if (gOut !== null && gIn !== null) {
      const g = Math.min(1, Math.abs(gOut - gIn) / 110);
      contrasts.push(g);
      gradSum += g / 2;
    }
    samples.push({ phi: Number(phi.toFixed(2)), t: Number(arcT.toFixed(2)), d: Number(arcD.toFixed(2)), g: Math.round(gArc) });
  }
  const darkFraction = n ? dark / n : 0;
  const gradient = n ? gradSum / n : 0;
  const strongFraction = contrasts.length ? contrasts.filter(v => v >= 0.55).length / contrasts.length : 0;
  const sortedC = [...contrasts].sort((a, b) => a - b);
  const medianContrast = sortedC.length ? sortedC[sortedC.length >> 1] : 0;
  const readable = surviving >= 5 && (darkFraction >= 0.5 || strongFraction >= 0.5 || medianContrast >= 0.4 || gradient >= gradThreshold);
  return {
    score: Number(Math.max(darkFraction, strongFraction, medianContrast).toFixed(3)),
    darkFraction: Number(darkFraction.toFixed(3)), gradient: Number(gradient.toFixed(3)),
    strongFraction: Number(strongFraction.toFixed(3)), medianContrast: Number(medianContrast.toFixed(3)),
    readable, surviving, samples
  };
}

// 原版纸边 L0（d≈0）实物边可读性：目标站两侧跨一个节距的若干剖面均见
// 纸外暗场 -> 纸面的强过渡，才允许确认「原版留光」（留光须见实物边）。
export function originalEdgeEvidence(asset, frame, lat, sidx, q) {
  const st = lat.stations[sidx]; // sidx 为 lat.stations 数组下标
  const probes = [];
  let hits = 0, total = 0;
  for (const u of [-0.5, -0.25, 0, 0.25, 0.5]) {
    const t = st.t + u * lat.pitch;
    const gOut = sampleFrame(asset, frame, t, -1.0);
    const gIn = sampleFrame(asset, frame, t, 1.0);
    const contrast = (gIn === null || gOut === null) ? 0 : gIn - gOut;
    total += 1;
    if (contrast >= q.edgeGradient) hits += 1;
    probes.push({ t: Number(t.toFixed(2)), gOut: gOut === null ? null : Math.round(gOut), gIn: gIn === null ? null : Math.round(gIn), contrast: Math.round(contrast) });
  }
  const fraction = hits / total;
  return { readable: fraction >= 0.8, fraction: Number(fraction.toFixed(2)), probes };
}

// 统计某站名义盘在指定裁线深度保留侧内的各类读数占比。sidx 为 lat.stations 数组下标。
export function diskReadStats(grid, lat, sidx, cDepth) {
  const row = grid.matrix[sidx];
  const st = lat.stations[sidx];
  if (!row || !st) return null;
  const R_TOL = 0.35; // 门限网格离散带来的名义盘容差
  let inDiskKept = 0, backing = 0, paper = 0, uncertain = 0, inDiskAll = 0;
  const nodes = [];
  for (const node of row) {
    const rho = Math.hypot(node.t - st.t, node.d - lat.h);
    if (rho <= lat.r + R_TOL) {
      inDiskAll += 1;
      if (node.d >= cDepth - 1e-6) {
        inDiskKept += 1;
        if (node.cls === CLS.BACKING) backing += 1;
        else if (node.cls === CLS.PAPER) paper += 1;
        else uncertain += 1;
        nodes.push({ j: node.j, d: node.d, g: node.g === null ? null : Math.round(node.g), cls: node.cls, restored: node.restored });
      }
    }
  }
  return {
    inDiskAll, inDiskKept, backing, paper, uncertain,
    backingFraction: inDiskKept ? backing / inDiskKept : 0,
    paperFraction: inDiskKept ? paper / inDiskKept : 0,
    nodes
  };
}
