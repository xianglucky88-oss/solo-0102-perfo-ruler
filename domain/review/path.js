// 全段可行裁线搜索：
//  - 等距站点各选一个等距进深档（标签 k -> 深度 d_k）；
//  - 硬约束：相邻站点 |d_{i+1}-d_i| <= stepLimit（相邻位移）；
//  - 硬约束：整段 Σ|d_{i+1}-d_i| <= budget（实际累计横移，进退均计）；
//  - 证据代价沿裁线折线段采样纸面/背景过渡，并掩蔽名义孔圆周弧梯度
//    （开口孔壁不能当刀口）。
import { sampleFrame, pointAt } from './frame.js';

export function depthGrades(q) {
  const out = [];
  for (let d = q.dMin; d <= q.dMax + 1e-9; d += q.dd) out.push(Number(d.toFixed(4)));
  return out;
}

// 某 (t,d) 是否落在任一名义孔圆周附近（孔壁），用于把弧形壁梯度排除出刀口证据。
export function nearHoleWall(lat, t, d, tol = 1.05) {
  for (const st of lat.stations) {
    const rho = Math.hypot(t - st.t, d - lat.h);
    if (Math.abs(rho - lat.r) <= tol) return true;
  }
  return false;
}

function contrastAt(asset, frame, lat, q, gates, t, c) {
  // 在候选深度附近找最强的“暗场->亮面”过渡；若峰值落在名义孔壁上则不计为刀口。
  let best = 0;
  for (let shift = -0.6; shift <= 0.6 + 1e-9; shift += 0.2) {
    const cc = c + shift;
    const gOut = sampleFrame(asset, frame, t, cc - 0.8);
    const gIn = sampleFrame(asset, frame, t, cc + 0.8);
    if (gOut === null || gIn === null) continue;
    if (nearHoleWall(lat, t, cc)) continue;
    best = Math.max(best, gIn - gOut);
  }
  return best;
}

// 单个裁线探针点 (t,c) 的物证代价（0 最贴合）：两侧类别相容性 + 刀口过渡对齐。
export function probePenalty(asset, frame, lat, q, gates, t, c) {
  const gOut = sampleFrame(asset, frame, t, c - 1.1);
  const gIn = sampleFrame(asset, frame, t, c + 1.1);
  let penalty = 0;
  // 裁线废弃侧应为纸外暗场（门限下归不确定/暗）；保留侧应为纸面或孔底。
  if (gOut !== null && gOut >= gates.paperLow) penalty += 1;
  if (gIn !== null && gIn < gates.paperLow) penalty += 1;
  const contrast = contrastAt(asset, frame, lat, q, gates, t, c);
  penalty += Math.max(0, 1 - contrast / 95) * 0.6;
  // 锐对齐：在候选深度 ±1.2px 内寻找未被孔壁掩蔽的最强过渡峰。
  let bestPeak = null, bestContrast = 0;
  for (let d = c - 1.2; d <= c + 1.2 + 1e-9; d += 0.25) {
    if (nearHoleWall(lat, t, d)) continue;
    const a = sampleFrame(asset, frame, t, d - 0.8);
    const b = sampleFrame(asset, frame, t, d + 0.8);
    if (a === null || b === null) continue;
    const v = b - a;
    if (v > bestContrast) { bestContrast = v; bestPeak = d; }
  }
  if (bestPeak !== null && bestContrast > q.edgeGradient) {
    penalty += Math.min(1, Math.abs(bestPeak - c) / 1.2) * 0.5;
  }
  return penalty;
}

// 单个裁线折线段（含端点附近探针）的证据代价，越小越贴合实物边。
export function segmentCost(asset, frame, lat, q, gates, tA, cA, tB, cB) {
  const probes = [0, 0.25, 0.5, 0.75, 1];
  let cost = 0;
  for (const u of probes) {
    const t = tA + (tB - tA) * u;
    const c = cA + (cB - cA) * u;
    cost += probePenalty(asset, frame, lat, q, gates, t, c);
  }
  return cost / probes.length;
}

export function pathToPolyline(frame, lat, depths, labels) {
  return labels.map((k, idx) => {
    const st = lat.stations[idx];
    const d = depths[k];
    const p = pointAt(frame, st.t, d);
    return { i: st.i, sidx: idx, t: st.t, d, label: k, x: Number(p[0].toFixed(2)), y: Number(p[1].toFixed(2)) };
  });
}

export function pathTv(depths, labels) {
  let tv = 0;
  for (let i = 1; i < labels.length; i += 1) tv += Math.abs(depths[labels[i]] - depths[labels[i - 1]]);
  return Number(tv.toFixed(3));
}

// 约束 DP（单层父链，规模很小）。
// opts: targetSidx / targetPredicate(k,d) 限定目标站标签；budgetPx 覆盖 q.budget；
//       stepLimitPx 覆盖 q.stepLimit；diagnose=true 时返回 step/budget 失败区分。
export function searchPath(opts) {
  const { asset, frame, lat, q, gates } = opts;
  const depths = depthGrades(q);
  const M = depths.length, N = lat.stations.length;
  const dd = q.dd;
  const stepLimitPx = opts.stepLimitPx ?? q.stepLimit;
  const budgetPx = opts.budgetPx ?? q.budget;
  const stepGrades = Math.max(1, Math.round(stepLimitPx / dd));
  const budgetGrades = Number.isFinite(budgetPx) ? Math.floor(budgetPx / dd + 1e-9) : N * (M - 1);
  const B = Math.min(budgetGrades, N * (M - 1));
  const targetSidx = opts.targetSidx ?? null;
  const targetPredicate = opts.targetPredicate ?? null;
  const targetCostFn = opts.targetCostFn ?? null;

  // 段代价表 T[i][kp][k]，i 为到达站数组下标。
  const T = [];
  for (let i = 1; i < N; i += 1) {
    const row = [];
    for (let kp = 0; kp < M; kp += 1) {
      const col = new Array(M).fill(Infinity);
      for (let k = 0; k < M; k += 1) {
        if (Math.abs(k - kp) > stepGrades) continue;
        col[k] = segmentCost(asset, frame, lat, q, gates,
          lat.stations[i - 1].t, depths[kp], lat.stations[i].t, depths[k])
          + 1e-4 * Math.abs(k - kp);
      }
      row.push(col);
    }
    T.push(row);
  }
  const E0 = new Array(M).fill(0);
  for (let k = 0; k < M; k += 1) {
    E0[k] = segmentCost(asset, frame, lat, q, gates,
      lat.stations[0].t, depths[k], lat.stations[0].t + 0.01, depths[k]) * 0.5;
  }

  const allowed = (sidx, k) => !(sidx === targetSidx && targetPredicate && !targetPredicate(k, depths[k]));

  let layer = new Map();
  for (let k = 0; k < M; k += 1) {
    if (!allowed(0, k)) continue;
    const extra = targetSidx === 0 && targetCostFn ? targetCostFn(k, depths[k]) : 0;
    layer.set(`${k}:0`, { cost: E0[k] + extra, k, b: 0, parent: null });
  }
  for (let i = 1; i < N; i += 1) {
    const next = new Map();
    for (const state of layer.values()) {
      for (let k = 0; k < M; k += 1) {
        if (!allowed(i, k)) continue;
        const jump = Math.abs(k - state.k);
        if (jump > stepGrades) continue;
        const b = state.b + jump; // 进退均计：每一级标签变化都计入累计横移
        if (b > B) continue;
        const add = T[i - 1][state.k][k];
        if (!Number.isFinite(add)) continue;
        const extra = i === targetSidx && targetCostFn ? targetCostFn(k, depths[k]) : 0;
        const cost = state.cost + add + extra;
        const key = `${k}:${b}`;
        const old = next.get(key);
        if (!old || cost < old.cost) next.set(key, { cost, k, b, parent: state });
      }
    }
    if (next.size === 0) {
      if (opts.diagnose) {
        // 仅放开累计额度、保留单步上限再搜一次：仍无路 => 原图与单步上限冲突。
        const relaxed = searchPath({ ...opts, budgetPx: Infinity, diagnose: false });
        return relaxed.ok
          ? { ok: false, fail: 'budget', relaxedPath: relaxed }
          : { ok: false, fail: 'step' };
      }
      return { ok: false, fail: 'budget' };
    }
    layer = next;
  }
  let best = null;
  for (const state of layer.values()) {
    if (!best || state.cost < best.cost - 1e-9 ||
      (Math.abs(state.cost - best.cost) < 1e-9 && state.b < best.b)) best = state;
  }
  const labels = new Array(N);
  let cur = best;
  for (let i = N - 1; i >= 0; i -= 1) { labels[i] = cur.k; cur = cur.parent; }
  const tv = pathTv(depths, labels);
  let maxJump = 0;
  for (let i = 1; i < N; i += 1) maxJump = Math.max(maxJump, Math.abs(depths[labels[i]] - depths[labels[i - 1]]));
  const polyline = pathToPolyline(frame, lat, depths, labels);
  let pass = 0, costSum = 0;
  for (let i = 1; i < N; i += 1) {
    const c = segmentCost(asset, frame, lat, q, gates,
      lat.stations[i - 1].t, depths[labels[i - 1]], lat.stations[i].t, depths[labels[i]]);
    costSum += c;
    if (c <= 1.15) pass += 1;
  }
  return {
    ok: true, labels, depths, tv, maxJump,
    cost: Number(best.cost.toFixed(3)),
    meanSegmentCost: Number((costSum / Math.max(1, N - 1)).toFixed(3)),
    consistency: Number((pass / Math.max(1, N - 1)).toFixed(3)),
    polyline
  };
}

// 目标标签集合下证据最优路径的实际累计横移（用于把额度收紧到恰排除某成因）。
export function tvOfBestTargetPath(asset, frame, lat, q, gates, targetSidx, predicate) {
  const res = searchPath({
    asset, frame, lat, q: { ...q, budget: Infinity }, gates,
    targetSidx, targetPredicate: predicate
  });
  return res.ok ? { tv: res.tv, path: res } : null;
}
