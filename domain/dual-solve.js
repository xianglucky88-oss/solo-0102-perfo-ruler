// 同一票边双图联读的全边可行解释、分类与齿距极值求解。

import { normalizeDualInput, fail } from './dual-normalize.js';
import { makeEdgeMapper, mergeIntervals, projectRegion, shapeCentroid } from './dual-geometry.js';
import { analyzeHole, enumerateHoleShapes, shapeMismatchPixels, diagnoseTransmissionConflict } from './dual-shapes.js';

const EVIDENCE_LIMIT = 80;

function summarizePixels(pixels, limit = EVIDENCE_LIMIT) {
  const counts = {};
  const byLabel = {};
  for (const p of pixels) {
    counts[p.label] = (counts[p.label] ?? 0) + 1;
    byLabel[p.label] ??= [];
    if (byLabel[p.label].length < limit) byLabel[p.label].push({ x: p.x, y: p.y, label: p.label });
  }
  return { count: pixels.length, counts, samples: Object.fromEntries(Object.entries(byLabel).map(([k, v]) => [k, v])) };
}

function windowSpan(window, mapper) {
  if (window.edgeRange) return [Math.min(window.edgeRange[0], window.edgeRange[1]), Math.max(window.edgeRange[0], window.edgeRange[1])];
  if (window.bounds) {
    const corners = [
      { x: window.bounds.x, y: window.bounds.y },
      { x: window.bounds.x + window.bounds.width, y: window.bounds.y },
      { x: window.bounds.x, y: window.bounds.y + window.bounds.height },
      { x: window.bounds.x + window.bounds.width, y: window.bounds.y + window.bounds.height }
    ].map(p => mapper.map(p));
    return [Math.min(...corners), Math.max(...corners)];
  }
  const ss = [...window.transmission.pixels, ...window.reflection.pixels].map(p => mapper.map(p));
  if (!ss.length) return [0, 0];
  return [Math.min(...ss), Math.max(...ss)];
}

function buildDualUnreadableGaps(norm, mapper, spans) {
  const intervals = { transmission: [], reflection: [] };
  const addRegion = (key, region) => {
    try { intervals[key].push(projectRegion(region, mapper)); } catch { /* 非法区域不参与覆盖推断 */ }
  };

  for (const key of ['transmission', 'reflection']) {
    for (const region of norm.invalidRegions[key] ?? []) addRegion(key, region);
    for (const item of norm.windows) {
      for (const region of item.invalidRegions[key] ?? []) addRegion(key, region);
    }
    intervals[key] = mergeIntervals(intervals[key], norm.params.epsilon);
  }

  // 两张图同时无效的沿边区间，才构成双图不可读段。
  const gaps = [];
  let i = 0, j = 0;
  while (i < intervals.transmission.length && j < intervals.reflection.length) {
    const [a0, a1] = intervals.transmission[i];
    const [b0, b1] = intervals.reflection[j];
    const lo = Math.max(a0, b0), hi = Math.min(a1, b1);
    if (hi - lo > norm.params.epsilon) gaps.push([lo, hi]);
    if (a1 < b1) i += 1; else j += 1;
  }

  for (const segment of norm.dualUnreadableSegments) gaps.push(projectRegion(segment, mapper));
  for (const item of norm.windows) {
    for (const segment of item.dualUnreadableSegments ?? []) gaps.push(projectRegion(segment, mapper));
    const hasReadable = item.transmission.counts.readable > 0 || item.reflection.counts.readable > 0;
    if (!hasReadable) gaps.push(spans.get(item.id) ?? windowSpan(item, mapper));
  }
  return mergeIntervals(gaps, norm.params.epsilon);
}

function findGapBetween(sA, sB, gaps, eps) {
  const lo = Math.min(sA, sB), hi = Math.max(sA, sB);
  for (const [g0, g1] of gaps) {
    if (Math.min(hi, g1) - Math.max(lo, g0) > eps) return { from: g0, to: g1, overlapStart: Math.max(lo, g0), overlapEnd: Math.min(hi, g1) };
  }
  return null;
}

function analyzeWindow(window, params, mapper) {
  const hole = analyzeHole(window, params);
  const absentCost = window.reflection.counts.suspect;
  const absentValid = window.transmission.counts.plate === 0;
  const hardConflict = window.transmission.counts.plate > 0 && !hole.exists
    ? diagnoseTransmissionConflict(window, params, hole)
    : null;

  const minHoleCost = hole.exists ? hole.minCost : null;
  const options = [];
  if (absentValid) options.push({ kind: 'absent', cost: absentCost });
  if (hole.exists) options.push({ kind: 'hole', cost: minHoleCost, shape: hole.shape });
  options.sort((a, b) => a.cost - b.cost || (a.kind === 'absent' ? -1 : 1));
  const minOption = options[0] ?? null;
  const minCentroid = hole.exists ? shapeCentroid(hole.shape, mapper) : null;

  const absentMismatches = window.reflection.pixels.filter(p => p.label === 'suspect');
  const holeMismatches = hole.exists ? shapeMismatchPixels(hole.shape, window.reflection.pixels) : [];

  return {
    id: window.id,
    window,
    absent: {
      valid: absentValid,
      cost: absentCost,
      mismatchEvidence: summarizePixels(absentMismatches)
    },
    hole: {
      exists: hole.exists,
      minCost: minHoleCost,
      minShape: hole.shape,
      minCentroid,
      mismatchEvidence: summarizePixels(holeMismatches)
    },
    minAllCost: minOption?.cost ?? Infinity,
    minOption,
    hardConflict
  };
}

function explanationChoice(analysis, status, shapeChoice, mapper) {
  const w = analysis.window;
  if (status === 'confirmed-no-hole' || shapeChoice?.kind === 'absent') {
    return {
      windowId: w.id,
      interpretation: 'no-hole',
      status,
      reflectionCost: analysis.absent.cost,
      shape: null,
      centroid: null,
      reflectionOppositeEvidence: analysis.absent.mismatchEvidence
    };
  }
  const shape = shapeChoice?.shape ?? analysis.hole.minShape;
  const cost = shapeChoice?.cost ?? analysis.hole.minCost;
  const centroid = shapeCentroid(shape, mapper);
  const mismatches = shapeMismatchPixels(shape, w.reflection.pixels);
  return {
    windowId: w.id,
    interpretation: 'hole',
    status,
    reflectionCost: cost,
    shape,
    centroid: { x: centroid.x, y: centroid.y, s: centroid.s },
    reflectionOppositeEvidence: summarizePixels(mismatches)
  };
}

function buildFullExplanation({ id, bound, ordered, statusById, analyses, endpointChoices, mapper, budget }) {
  const choices = [];
  let total = 0;
  for (const item of ordered) {
    const a = analyses.get(item.w.id);
    const status = statusById.get(item.w.id);
    const endpoint = endpointChoices?.[item.w.id];
    let choice;
    if (endpoint) {
      choice = explanationChoice(a, status, { kind: 'hole', shape: endpoint.shape, cost: endpoint.cost }, mapper);
    } else if (status === 'confirmed-hole') {
      choice = explanationChoice(a, status, { kind: 'hole', shape: a.hole.minShape, cost: a.hole.minCost }, mapper);
    } else if (status === 'confirmed-no-hole') {
      choice = explanationChoice(a, status, { kind: 'absent' }, mapper);
    } else {
      choice = explanationChoice(a, status, a.minOption, mapper);
    }
    total += choice.reflectionCost;
    choices.push(choice);
  }
  return {
    id,
    bound,
    budget,
    totalReflectionCost: total,
    remainingBudget: budget - total,
    feasible: total <= budget,
    choices
  };
}

function upperBoundCost(sorted, targetCost) {
  let lo = 0, hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid].cost <= targetCost) lo = mid + 1; else hi = mid;
  }
  return lo;
}

function optimizePair(leftCandidates, rightCandidates, remainingCost) {
  const rights = [...rightCandidates].sort((a, b) => a.cost - b.cost || a.s - b.s);
  const prefixMin = [], prefixMax = [];
  let minEntry = null, maxEntry = null;
  for (const c of rights) {
    if (!prefixMin.length || c.s < minEntry.s || (c.s === minEntry.s && c.cost < minEntry.cost)) minEntry = c;
    if (!prefixMax.length || c.s > maxEntry.s || (c.s === maxEntry.s && c.cost < maxEntry.cost)) maxEntry = c;
    prefixMin.push(minEntry);
    prefixMax.push(maxEntry);
  }

  let minPair = null, maxPair = null;
  for (const li of leftCandidates) {
    const k = upperBoundCost(rights, remainingCost - li.cost);
    if (k <= 0) continue;
    const jMin = prefixMin[k - 1];
    const dMin = jMin.s - li.s;
    if (!minPair || dMin < minPair.distance || (dMin === minPair.distance && li.cost + jMin.cost < minPair.totalCost)) {
      minPair = { left: li, right: jMin, distance: dMin, totalCost: li.cost + jMin.cost };
    }
    const jMax = prefixMax[k - 1];
    const dMax = jMax.s - li.s;
    if (!maxPair || dMax > maxPair.distance || (dMax === maxPair.distance && li.cost + jMax.cost < maxPair.totalCost)) {
      maxPair = { left: li, right: jMax, distance: dMax, totalCost: li.cost + jMax.cost };
    }
  }
  return { minPair, maxPair, eligible: Boolean(minPair && maxPair) };
}

export function solveDualEdge(input) {
  let norm;
  try {
    norm = normalizeDualInput(input);
  } catch (error) {
    return { ok: false, stage: 'input', conflict: { code: 'invalid-input', message: error.message, details: error.details ?? {} } };
  }

  const mapper = makeEdgeMapper(norm.edge);
  const spans = new Map(norm.windows.map(w => [w.id, windowSpan(w, mapper)]));
  const ordered = norm.windows
    .map(w => ({ w, span: spans.get(w.id), center: (spans.get(w.id)[0] + spans.get(w.id)[1]) / 2 }))
    .sort((a, b) => a.center - b.center || a.w.order - b.w.order);
  const posById = new Map(ordered.map((item, i) => [item.w.id, i]));
  const gaps = buildDualUnreadableGaps(norm, mapper, spans);

  const analyses = new Map();
  const shapeCache = new Map();
  const conflicts = [];
  for (const item of ordered) {
    const analysis = analyzeWindow(item.w, norm.params, mapper);
    analyses.set(item.w.id, analysis);
    if (analysis.hardConflict) conflicts.push(analysis.hardConflict);
  }

  if (conflicts.length) {
    return {
      ok: false,
      stage: 'shape',
      edgeCoordinate: mapper.axis,
      budget: norm.budget,
      conflict: {
        code: 'transmission-shape-incompatible',
        message: '透射确定标签与给定孔宽/行连续/端点位移约束无法同时吻合',
        locations: conflicts
      },
      dualUnreadableSegments: gaps
    };
  }

  const sumMinAll = ordered.reduce((sum, item) => sum + analyses.get(item.w.id).minAllCost, 0);
  if (sumMinAll > norm.budget) {
    const contributions = ordered.map(item => {
      const a = analyses.get(item.w.id);
      const chosen = a.minOption;
      const evidence = chosen?.kind === 'absent' ? a.absent.mismatchEvidence : a.hole.mismatchEvidence;
      return {
        windowId: item.w.id,
        cheapestInterpretation: chosen?.kind ?? null,
        cost: chosen?.cost ?? null,
        transmission: a.window.transmission.counts,
        reflection: a.window.reflection.counts,
        oppositeReflectionEvidence: evidence
      };
    }).filter(c => c.cost !== null && c.cost > 0);
    return {
      ok: false,
      stage: 'budget',
      edgeCoordinate: mapper.axis,
      budget: norm.budget,
      minimumTotalReflectionCost: sumMinAll,
      shortfall: sumMinAll - norm.budget,
      conflict: {
        code: 'reflection-budget-insufficient',
        message: `全边最少相反反射像素为 ${sumMinAll}，超过共用额度 ${norm.budget}`,
        locations: contributions
      },
      dualUnreadableSegments: gaps
    };
  }

  const statusById = new Map();
  const windowResults = [];
  for (const item of ordered) {
    const w = item.w;
    const a = analyses.get(w.id);
    const others = sumMinAll - a.minAllCost;
    const absentFeasible = a.absent.valid && others + a.absent.cost <= norm.budget;
    const holeFeasible = a.hole.exists && others + a.hole.minCost <= norm.budget;

    let status;
    if (holeFeasible && !absentFeasible) status = 'confirmed-hole';
    else if (absentFeasible && !holeFeasible) status = 'confirmed-no-hole';
    else status = 'uncertain';

    statusById.set(w.id, status);
    windowResults.push({
      id: w.id,
      order: w.order,
      edgeSpan: item.span,
      edgeCenter: item.center,
      status,
      feasibleInterpretations: { hole: holeFeasible, noHole: absentFeasible },
      transmission: w.transmission.counts,
      reflection: w.reflection.counts,
      costs: {
        noHole: a.absent.valid ? a.absent.cost : null,
        minimumHole: a.hole.minCost,
        minimumAny: a.minAllCost
      },
      minimumCentroid: a.hole.minCentroid ? { x: a.hole.minCentroid.x, y: a.hole.minCentroid.y, s: a.hole.minCentroid.s } : null,
      reflectionEvidence: {
        noHoleOpposite: a.absent.valid ? a.absent.mismatchEvidence : null,
        minimumHoleOpposite: a.hole.mismatchEvidence
      }
    });
  }

  const getShapes = (id) => {
    if (!shapeCache.has(id)) {
      const w = ordered.find(item => item.w.id === id).w;
      shapeCache.set(id, enumerateHoleShapes(w, norm.params, 20000));
    }
    return shapeCache.get(id);
  };

  const requiredOtherCost = (excludedIds) => ordered.reduce((sum, item) => {
    const id = item.w.id;
    if (excludedIds.has(id)) return sum;
    const a = analyses.get(id);
    const status = statusById.get(id);
    if (status === 'confirmed-hole') return sum + a.hole.minCost;
    if (status === 'confirmed-no-hole') return sum + a.absent.cost;
    return sum + a.minAllCost;
  }, 0);

  const breaks = [];
  const measurements = [];
  const confirmedHoleCentroids = [];
  let lastConfirmed = null;

  for (const item of ordered) {
    const w = item.w;
    const status = statusById.get(w.id);

    if (status === 'uncertain') {
      if (lastConfirmed) {
        breaks.push({ type: 'uncertain-window', fromWindowId: lastConfirmed.w.id, atWindowId: w.id, reason: '待判窗断开相邻确认孔链' });
      }
      lastConfirmed = null;
      continue;
    }
    if (status === 'confirmed-no-hole') continue;

    if (status === 'confirmed-hole') {
      const shapeResult = getShapes(w.id);
      const candidates = shapeResult.shapes.map(shape => {
        const c = shapeCentroid(shape, mapper);
        return { shape, cost: shape.cost, x: c.x, y: c.y, s: c.s };
      });
      const baseExceptSelf = requiredOtherCost(new Set([w.id]));
      const selfBudget = norm.budget - baseExceptSelf;
      const feasibleCandidates = candidates.filter(c => c.cost <= selfBudget + norm.params.epsilon);
      if (feasibleCandidates.length) {
        confirmedHoleCentroids.push({
          windowId: w.id,
          minS: Math.min(...feasibleCandidates.map(c => c.s)),
          maxS: Math.max(...feasibleCandidates.map(c => c.s)),
          truncatedShapes: shapeResult.truncated,
          shapeCount: shapeResult.shapes.length
        });
      }

      if (lastConfirmed) {
        const gap = findGapBetween(lastConfirmed.center, item.center, gaps, norm.params.epsilon);
        if (gap) {
          breaks.push({ type: 'dual-unreadable-segment', fromWindowId: lastConfirmed.w.id, toWindowId: w.id, gap, reason: '两图不可读段断开' });
        } else {
          const left = lastConfirmed;
          const right = item;
          const leftShapes = getShapes(left.w.id).shapes.map(shape => {
            const c = shapeCentroid(shape, mapper);
            return { shape, cost: shape.cost, x: c.x, y: c.y, s: c.s };
          });
          const rightShapes = getShapes(right.w.id).shapes.map(shape => {
            const c = shapeCentroid(shape, mapper);
            return { shape, cost: shape.cost, x: c.x, y: c.y, s: c.s };
          });
          const baseOther = requiredOtherCost(new Set([left.w.id, right.w.id]));
          const remaining = norm.budget - baseOther;
          const optimized = optimizePair(leftShapes, rightShapes, remaining);

          if (optimized.minPair && optimized.maxPair) {
            const linkId = `pitch-${left.w.id}-${right.w.id}`;
            const intervening = ordered.slice(posById.get(left.w.id) + 1, posById.get(right.w.id)).map(x => ({
              windowId: x.w.id, status: statusById.get(x.w.id)
            }));
            const minExplanation = buildFullExplanation({
              id: `${linkId}#lower-bound`, bound: 'minimum-distance', ordered, statusById, analyses, mapper, budget: norm.budget,
              endpointChoices: { [left.w.id]: optimized.minPair.left, [right.w.id]: optimized.minPair.right }
            });
            const maxExplanation = buildFullExplanation({
              id: `${linkId}#upper-bound`, bound: 'maximum-distance', ordered, statusById, analyses, mapper, budget: norm.budget,
              endpointChoices: { [left.w.id]: optimized.maxPair.left, [right.w.id]: optimized.maxPair.right }
            });
            measurements.push({
              id: linkId,
              leftWindowId: left.w.id,
              rightWindowId: right.w.id,
              coordinate: 'edge-centroid',
              leftCentroid: { s: optimized.minPair.left.s, x: optimized.minPair.left.x, y: optimized.minPair.left.y },
              rightCentroid: { s: optimized.minPair.right.s, x: optimized.minPair.right.x, y: optimized.minPair.right.y },
              centroidsByBound: {
                lower: {
                  left: { x: optimized.minPair.left.x, y: optimized.minPair.left.y, s: optimized.minPair.left.s },
                  right: { x: optimized.minPair.right.x, y: optimized.minPair.right.y, s: optimized.minPair.right.s }
                },
                upper: {
                  left: { x: optimized.maxPair.left.x, y: optimized.maxPair.left.y, s: optimized.maxPair.left.s },
                  right: { x: optimized.maxPair.right.x, y: optimized.maxPair.right.y, s: optimized.maxPair.right.s }
                }
              },
              distanceBounds: {
                min: optimized.minPair.distance,
                max: optimized.maxPair.distance
              },
              budgetCost: {
                lower: optimized.minPair.totalCost + baseOther,
                upper: optimized.maxPair.totalCost + baseOther,
                sharedOtherCost: baseOther
              },
              interveningWindows: intervening,
              shapeEnumerationTruncated: getShapes(left.w.id).truncated || getShapes(right.w.id).truncated,
              lowerBoundExplanation: minExplanation,
              upperBoundExplanation: maxExplanation
            });
          } else {
            breaks.push({ type: 'budget-or-shape-no-pair', fromWindowId: left.w.id, toWindowId: right.w.id, reason: '端点形状无法在全边额度内同时成立', remainingBudgetForEndpoints: remaining });
          }
        }
      }
      lastConfirmed = item;
    }
  }

  const edgePitchBounds = measurements.length ? {
    min: measurements.reduce((best, m) => m.distanceBounds.min < best.value ? { value: m.distanceBounds.min, measurementId: m.id, explanationId: m.lowerBoundExplanation.id } : best,
      { value: Infinity, measurementId: null, explanationId: null }),
    max: measurements.reduce((best, m) => m.distanceBounds.max > best.value ? { value: m.distanceBounds.max, measurementId: m.id, explanationId: m.upperBoundExplanation.id } : best,
      { value: -Infinity, measurementId: null, explanationId: null })
  } : null;
  if (edgePitchBounds) {
    edgePitchBounds.min = Number.isFinite(edgePitchBounds.min.value) ? edgePitchBounds.min : null;
    edgePitchBounds.max = Number.isFinite(edgePitchBounds.max.value) ? edgePitchBounds.max : null;
  }

  return {
    ok: true,
    stage: 'complete',
    version: norm.version,
    edgeCoordinate: mapper.axis,
    parameters: norm.params,
    budget: norm.budget,
    dualUnreadableSegments: gaps,
    classification: {
      confirmedHole: ordered.filter(i => statusById.get(i.w.id) === 'confirmed-hole').map(i => i.w.id),
      confirmedNoHole: ordered.filter(i => statusById.get(i.w.id) === 'confirmed-no-hole').map(i => i.w.id),
      uncertain: ordered.filter(i => statusById.get(i.w.id) === 'uncertain').map(i => i.w.id)
    },
    windows: windowResults,
    confirmedHoleCentroidBounds: confirmedHoleCentroids,
    measurementBreaks: breaks,
    measurements,
    pitchBounds: edgePitchBounds
  };
}

export { normalizeDualInput, makeEdgeMapper };
