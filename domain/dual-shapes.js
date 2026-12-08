// 孔轮廓的行区间枚举与连续性约束。

import { shapeCentroid } from './dual-geometry.js';

const EPS = 1e-9;

export function groupByY(pixels) {
  const map = new Map();
  for (const p of pixels) {
    const key = String(p.y);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(p);
  }
  return map;
}

export function gridRows(window) {
  if (window.bounds && Number.isFinite(window.bounds.y) && Number.isFinite(window.bounds.height) && window.bounds.height > 0) {
    const y0 = Math.round(window.bounds.y);
    const y1 = Math.round(window.bounds.y + window.bounds.height);
    return Array.from({ length: Math.max(1, y1 - y0) }, (_, i) => ({ index: i, y: y0 + i }));
  }
  const ys = [...new Set([...window.transmission.pixels, ...window.reflection.pixels].map(p => Math.round(p.y)))].sort((a, b) => a - b);
  return ys.map((y, i) => ({ index: i, y }));
}

export function columnDomain(window) {
  if (window.bounds && Number.isFinite(window.bounds.x) && Number.isFinite(window.bounds.width) && window.bounds.width > 0) {
    return { min: Math.round(window.bounds.x), max: Math.round(window.bounds.x + window.bounds.width) - 1 };
  }
  const xs = [...window.transmission.pixels, ...window.reflection.pixels].map(p => Math.round(p.x));
  if (!xs.length) return { min: 0, max: 0 };
  return { min: Math.min(...xs), max: Math.max(...xs) };
}

function intervalWidth(a, b, mode) {
  return mode === 'span' ? b - a : b - a + 1;
}

export function intervalsCompatible(prev, next, maxShift, eps = EPS) {
  if (Math.abs(prev.a - next.a) > maxShift + eps) return false;
  if (Math.abs(prev.b - next.b) > maxShift + eps) return false;
  return Math.max(prev.a, next.a) <= Math.min(prev.b, next.b) + eps;
}

function reflectionRowCost(y, a, b, reflectionByY) {
  const pixels = reflectionByY.get(String(y)) ?? reflectionByY.get(y) ?? [];
  let cost = 0;
  const mismatches = [];
  for (const p of pixels) {
    const inside = p.x >= a - EPS && p.x <= b + EPS;
    if (p.label === 'paper' && inside) {
      cost += 1;
      mismatches.push({ ...p, opposite: 'reflection-paper-inside-hole' });
    } else if (p.label === 'suspect' && !inside) {
      cost += 1;
      mismatches.push({ ...p, opposite: 'reflection-suspect-outside-hole' });
    }
  }
  return { cost, mismatches };
}

export function buildRowCandidates(window, params) {
  const rows = gridRows(window);
  const domain = columnDomain(window);
  const txByY = groupByY(window.transmission.pixels);
  const rxByY = groupByY(window.reflection.pixels);
  const candidatesByRow = [];

  for (const row of rows) {
    const txPixels = txByY.get(String(row.y)) ?? txByY.get(row.y) ?? [];
    const plate = txPixels.filter(p => p.label === 'plate');
    const paper = txPixels.filter(p => p.label === 'paper');
    const candidates = [];

    for (let a = domain.min; a <= domain.max; a += 1) {
      for (let b = a; b <= domain.max; b += 1) {
        const width = intervalWidth(a, b, params.widthMode);
        if (width < params.widthMin - EPS || width > params.widthMax + EPS) continue;

        let transmissionOk = true;
        for (const p of plate) {
          if (p.x < a - EPS || p.x > b + EPS) { transmissionOk = false; break; }
        }
        if (transmissionOk) {
          for (const p of paper) {
            if (p.x >= a - EPS && p.x <= b + EPS) { transmissionOk = false; break; }
          }
        }
        if (!transmissionOk) continue;

        const reflection = reflectionRowCost(row.y, a, b, rxByY);
        candidates.push({ y: row.y, a, b, width, cost: reflection.cost, mismatches: reflection.mismatches });
      }
    }

    candidates.sort((p, q) => p.cost - q.cost || p.a - q.a || p.b - q.b);
    candidatesByRow.push({ ...row, plate, paper, candidates });
  }

  return { rows, candidatesByRow };
}

function shapeFromPath(path) {
  return { rows: path.map(({ y, a, b }) => ({ y, a, b })) };
}

function requiredPlateRange(built) {
  const indices = built.candidatesByRow
    .map((row, index) => row.plate.length > 0 ? index : -1)
    .filter(index => index >= 0);
  return indices.length ? { has: true, first: Math.min(...indices), last: Math.max(...indices) } : { has: false, first: -1, last: -1 };
}

export function analyzeHole(window, params) {
  const built = buildRowCandidates(window, params);
  const required = requiredPlateRange(built);
  let best = null;

  // 透射底板标签是硬正证据：孔形行区间必须覆盖所有含底板标签的行。
  // 枚举可选的连续起点；核心底板行区间之间不能断行。
  const startLimit = required.has ? required.first : built.candidatesByRow.length - 1;
  for (let start = 0; start <= startLimit; start += 1) {
    let previous = new Map();
    for (let r = start; r < built.candidatesByRow.length; r += 1) {
      const rowData = built.candidatesByRow[r];
      const current = new Map();
      const offer = (state) => {
        const key = `${state.last.a}:${state.last.b}`;
        const old = current.get(key);
        if (!old || state.cost < old.cost || (state.cost === old.cost && state.path.length > old.path.length)) {
          current.set(key, state);
        }
      };

      if (r === start) {
        for (const cand of rowData.candidates) {
          offer({ cost: cand.cost, last: cand, path: [{ y: cand.y, a: cand.a, b: cand.b, cost: cand.cost }] });
        }
      } else {
        for (const oldState of previous.values()) {
          for (const cand of rowData.candidates) {
            if (!intervalsCompatible(oldState.last, cand, params.maxEndpointShift, params.epsilon)) continue;
            offer({
              cost: oldState.cost + cand.cost,
              last: cand,
              path: [...oldState.path, { y: cand.y, a: cand.a, b: cand.b, cost: cand.cost }]
            });
          }
        }
      }
      previous = current;

      const coversRequiredRows = !required.has || r >= required.last;
      if (coversRequiredRows) {
        for (const state of current.values()) {
          if (!best || state.cost < best.cost || (state.cost === best.cost && state.path.length > best.path.length)) best = state;
        }
      }
    }
  }

  if (!best) return { exists: false, minCost: null, shape: null, built };
  return { exists: true, minCost: best.cost, shape: shapeFromPath(best.path), path: best.path, built };
}

export function enumerateHoleShapes(window, params, limit = 20000) {
  const built = buildRowCandidates(window, params);
  const required = requiredPlateRange(built);
  const shapes = [];
  let truncated = false;
  let stopped = false;

  const dfs = (start, r, path, cost) => {
    if (stopped || r >= built.candidatesByRow.length) return;
    const rowData = built.candidatesByRow[r];
    for (const cand of rowData.candidates) {
      if (path.length && !intervalsCompatible(path[path.length - 1], cand, params.maxEndpointShift, params.epsilon)) continue;
      const nextPath = [...path, { y: cand.y, a: cand.a, b: cand.b }];
      const nextCost = cost + cand.cost;
      const coversRequired = !required.has || r >= required.last;
      if (coversRequired) shapes.push({ rows: nextPath, cost: nextCost });
      if (shapes.length >= limit) { truncated = true; stopped = true; return; }
      dfs(start, r + 1, nextPath, nextCost);
      if (stopped) return;
    }
  };

  const startLimit = required.has ? required.first : built.candidatesByRow.length - 1;
  for (let start = 0; start <= startLimit && !stopped; start += 1) {
    dfs(start, start, [], 0);
  }
  shapes.sort((a, b) => a.cost - b.cost || shapeCentroid(a, { map: p => p.x }).s - shapeCentroid(b, { map: p => p.x }).s);
  return { shapes, truncated, built };
}

export function shapeMismatchPixels(shape, reflectionPixels) {
  const byY = groupByY(reflectionPixels);
  const out = [];
  for (const row of shape.rows) {
    const pixels = byY.get(String(row.y)) ?? byY.get(row.y) ?? [];
    for (const p of pixels) {
      const inside = p.x >= row.a - 1e-9 && p.x <= row.b + 1e-9;
      if (p.label === 'paper' && inside) out.push({ ...p, opposite: 'reflection-paper-inside-hole' });
      if (p.label === 'suspect' && !inside) out.push({ ...p, opposite: 'reflection-suspect-outside-hole' });
    }
  }
  return out;
}

export function diagnoseTransmissionConflict(window, params, analysis) {
  const tx = window.transmission;
  if (tx.counts.plate === 0) return null;
  const built = analysis?.built ?? buildRowCandidates(window, params);
  const badRows = built.candidatesByRow
    .map((row, r) => ({ r, y: row.y, plate: row.plate, paper: row.paper, candidateCount: row.candidates.length }))
    .filter(row => row.plate.length > 0 && row.candidateCount === 0);

  let transitionFailure = null;
  if (analysis && !analysis.exists && badRows.length === 0) {
    for (let r = 1; r < built.candidatesByRow.length; r += 1) {
      const prev = built.candidatesByRow[r - 1];
      const cur = built.candidatesByRow[r];
      let any = false;
      for (const a of prev.candidates) for (const b of cur.candidates) {
        if (intervalsCompatible(a, b, params.maxEndpointShift, params.epsilon)) { any = true; break; }
      }
      if (!any && (prev.plate.length || cur.plate.length)) {
        transitionFailure = {
          fromY: prev.y, toY: cur.y,
          previousCandidates: prev.candidates.length,
          currentCandidates: cur.candidates.length,
          maxEndpointShift: params.maxEndpointShift
        };
        break;
      }
    }
  }

  return {
    code: 'transmission-shape-incompatible',
    windowId: window.id,
    reason: badRows.length ? 'transmission-label-cannot-fit-row-width' : 'hole-rows-cannot-connect',
    constraints: { holeWidth: [params.widthMin, params.widthMax], widthMode: params.widthMode, maxEndpointShift: params.maxEndpointShift },
    badRows,
    transitionFailure,
    evidence: tx.pixels.filter(p => p.label === 'plate' || p.label === 'paper').slice(0, 200)
  };
}
