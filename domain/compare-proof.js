import {requireValue} from '../core/validation.js';

const EPS = 1e-10;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function mergeIntervals(intervals) {
  const sorted = intervals
    .map(([start, end]) => [Math.min(start, end), Math.max(start, end)])
    .sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const interval of sorted) {
    const last = merged.at(-1);
    if (!last || interval[0] > last[1] + EPS) merged.push([...interval]);
    else last[1] = Math.max(last[1], interval[1]);
  }
  return merged;
}

function intervalsCovered(interval, ranges) {
  if (!Array.isArray(ranges) || ranges.length === 0) return false;
  const covered = mergeIntervals(ranges);
  const [start, end] = interval;
  return covered.some(([lo, hi]) => lo <= start + EPS && hi >= end - EPS);
}

function intervalsOverlap(a, b) {
  return Math.max(a[0], b[0]) <= Math.min(a[1], b[1]) + EPS;
}

function normalizeHoles(holes, label) {
  requireValue(Array.isArray(holes) && holes.length > 0, `${label}须包含孔记录`);
  return holes
    .map((hole, index) => ({
      ...hole,
      id: hole.id ?? `${label}-${index + 1}`,
      position: Number(hole.position),
      complete: hole.complete !== false,
      readable: hole.readable !== false,
    }))
    .filter(hole => Number.isFinite(hole.position) && hole.complete && hole.readable)
    .sort((left, right) => left.position - right.position);
}

function orientPoints(holes, orientation, proofLength) {
  requireValue(['normal', 'reverse'].includes(orientation), '摆向只能是 normal 或 reverse');
  return holes
    .map(hole => ({
      ...hole,
      r: orientation === 'reverse' ? proofLength - hole.position : hole.position,
    }))
    .sort((left, right) => left.r - right.r);
}

function evaluateMatching(indices, a, b, slipRange, tolerance, orientation) {
  let slipLow = slipRange[0];
  let slipHigh = slipRange[1];
  let sumD = 0;
  const pairs = [];

  for (const {ai, bj} of indices) {
    const aHole = a[ai];
    const bHole = b[bj];
    const d = aHole.position - bHole.r;
    sumD += d;
    slipLow = Math.max(slipLow, d - tolerance);
    slipHigh = Math.min(slipHigh, d + tolerance);
    pairs.push({
      aId: aHole.id,
      aPosition: aHole.position,
      bId: bHole.id,
      bRawPosition: bHole.position,
      bAlignedCoordinate: bHole.r,
      d,
    });
  }

  if (slipLow > slipHigh + EPS) return null;

  const count = pairs.length;
  const unconstrainedSlip = sumD / count;
  const slip = clamp(unconstrainedSlip, slipLow, slipHigh);
  const sse = pairs.reduce((total, pair) => total + (pair.d - slip) ** 2, 0);

  return {
    orientation,
    count,
    slip,
    feasibleSlip: [slipLow, slipHigh],
    sse,
    pairs: pairs.map(pair => ({...pair, residual: pair.d - slip})),
  };
}

function enumerateMatchings(a, b, slipRange, tolerance, orientation) {
  const solutions = [];

  function walk(startA, startB, current) {
    if (current.length > 0) {
      const solution = evaluateMatching(current, a, b, slipRange, tolerance, orientation);
      if (solution) solutions.push(solution);
    }

    // Choose the next ordered one-to-one pair. This enumerates each monotone
    // matching exactly once while allowing unmatched holes on either side.
    for (let ai = startA; ai < a.length; ai += 1) {
      for (let bj = startB; bj < b.length; bj += 1) {
        walk(ai + 1, bj + 1, [...current, {ai, bj}]);
      }
    }
  }

  walk(0, 0, []);
  return solutions;
}

/**
 * Compare two calibrated perforation sequences.
 *
 * Coordinates are in the common ruler coordinate. For a reversed scan of a
 * proof whose axis length is proofLength, the reversed coordinate is
 * proofLength - rawPosition; the signed slip is then added in the direction
 * of increasing A coordinates.
 *
 * Optimization is lexicographic: maximize trusted pair count, then minimize
 * the sum of squared coordinate residuals. Every globally optimal
 * orientation/slip/matching is retained.
 */
export function compareProofs(input = {}) {
  const {
    a: rawA,
    b: inputB,
    proofLength = 24,
    slipRange = [-1, 1],
    tolerance = 1,
    minCommonLength = 22,
    commonLength = null,
    orientations = ['reverse', 'normal'],
  } = input;

  requireValue(Number.isFinite(proofLength) && proofLength > 0, '校样长度须为正数');
  requireValue(Array.isArray(slipRange) && slipRange.length === 2, '滑移区间须为 [min,max]');
  requireValue(Number.isFinite(slipRange[0]) && Number.isFinite(slipRange[1]) && slipRange[0] <= slipRange[1], '滑移区间无效');
  requireValue(Number.isFinite(tolerance) && tolerance >= 0, '逐孔容差须非负');
  requireValue(Number.isFinite(minCommonLength) && minCommonLength >= 0, '最短共同测段无效');

  const a = normalizeHoles(rawA, '甲');
  const bHoles = normalizeHoles(inputB, '乙');
  const byOrientation = {};
  const allSolutions = [];

  for (const orientation of orientations) {
    const b = orientPoints(bHoles, orientation, proofLength);
    const solutions = enumerateMatchings(a, b, slipRange, tolerance, orientation);
    byOrientation[orientation] = solutions;
    allSolutions.push(...solutions);
  }

  requireValue(allSolutions.length > 0, '给定容差和滑移区间内没有可配对孔');

  const maxCount = Math.max(...allSolutions.map(solution => solution.count));
  const bestSse = Math.min(...allSolutions
    .filter(solution => solution.count === maxCount)
    .map(solution => solution.sse));
  const optimal = allSolutions
    .filter(solution => solution.count === maxCount && Math.abs(solution.sse - bestSse) < 1e-9)
    .sort((left, right) => {
      if (left.orientation !== right.orientation) return left.orientation.localeCompare(right.orientation);
      return left.slip - right.slip;
    });

  const rangeOverlapLength = proofLength - Math.max(Math.abs(slipRange[0]), Math.abs(slipRange[1]));
  const measuredCommonLength = commonLength === null ? rangeOverlapLength : Number(commonLength);
  const commonSegment = {
    length: measuredCommonLength,
    minimum: minCommonLength,
    ok: measuredCommonLength + EPS >= minCommonLength,
  };

  const confirmedPairs = optimal[0].pairs.filter(pair =>
    optimal.every(solution => solution.pairs.some(other =>
      other.aId === pair.aId && other.bId === pair.bId)),
  );

  const correspondences = {};
  for (const solution of optimal) {
    for (const pair of solution.pairs) {
      if (!correspondences[pair.aId]) correspondences[pair.aId] = new Set();
      correspondences[pair.aId].add(pair.bId);
    }
  }
  const correspondenceMap = Object.fromEntries(
    Object.entries(correspondences).map(([aId, partners]) => [aId, [...partners].sort()]),
  );

  const pairedAIds = new Set(optimal.flatMap(solution => solution.pairs.map(pair => pair.aId)));
  const unpairedA = a.filter(hole => !pairedAIds.has(hole.id)).map(hole => hole.id);

  return {
    aHoles: a,
    byOrientation,
    optimal,
    commonSegment,
    confirmedPairs,
    correspondenceMap,
    unpairedA,
  };
}

/**
 * Check the absence rule for an unpaired A hole.
 *
 * The tolerance window is expanded around each retained optimal slip. For a
 * reversed B axis it is mapped back to B's original scan coordinates.
 * `readableRanges` are inclusive ranges in B's original scan coordinate.
 */
export function assessUnpairedHole({
  hole,
  comparison,
  b,
  orientation = 'reverse',
  proofLength = 24,
  slipRange = [-1, 1],
  tolerance = 1,
  readableRanges = null,
  damagedRanges = [],
}) {
  requireValue(hole && Number.isFinite(hole.position), '待判孔坐标无效');

  const windows = comparison.optimal.map(solution => {
    const activeOrientation = solution.orientation ?? orientation;
    const alignedLow = hole.position - solution.slip - tolerance;
    const alignedHigh = hole.position - solution.slip + tolerance;
    const rawInterval = activeOrientation === 'reverse'
      ? [proofLength - alignedHigh, proofLength - alignedLow]
      : [alignedLow, alignedHigh];
    return {
      orientation: activeOrientation,
      slip: solution.slip,
      rawInterval: mergeIntervals([rawInterval])[0],
    };
  });

  const unionRawInterval = mergeIntervals(windows.map(window => window.rawInterval))[0] ?? null;
  const readable = readableRanges
    ? windows.every(window => intervalsCovered(window.rawInterval, readableRanges))
    : !windows.some(window => intervalsOverlap(window.rawInterval, damagedRanges));

  const candidates = normalizeHoles(b, '乙')
    .filter(holeB => {
      const bCoordinate = orientation === 'reverse' ? proofLength - holeB.position : holeB.position;
      const requiredSlip = [
        hole.position - bCoordinate - tolerance,
        hole.position - bCoordinate + tolerance,
      ];
      return intervalsOverlap(requiredSlip, slipRange);
    })
    .map(holeB => holeB.id);

  return {
    windows,
    unionRawInterval,
    readable,
    candidates,
    confirmedDifference: readable && candidates.length === 0,
  };
}

/** Whether all endpoints and intermediate positions needed for a pitch are evidenced. */
export function pitchEvidence({
  leftId,
  rightId,
  comparison,
  a,
  b,
  orientation = 'reverse',
  proofLength = 24,
  aReadableRanges = null,
  bReadableRanges = null,
}) {
  const left = a.find(hole => hole.id === leftId);
  const right = a.find(hole => hole.id === rightId);
  requireValue(left && right, '孔距端点不存在');
  const chain = comparison.confirmedPairs.filter(pair =>
    pair.aId === leftId || pair.aId === rightId,
  );
  const leftPartner = chain.find(pair => pair.aId === leftId);
  const rightPartner = chain.find(pair => pair.aId === rightId);
  const endpointsConsistent = chain.length === 2 &&
    comparison.optimal.every(solution =>
      solution.pairs.some(pair => pair.aId === leftId && pair.bId === leftPartner?.bId) &&
      solution.pairs.some(pair => pair.aId === rightId && pair.bId === rightPartner?.bId));

  const bPoints = orientPoints(normalizeHoles(b, '乙'), orientation, proofLength);
  const leftRaw = leftPartner?.bRawPosition;
  const rightRaw = rightPartner?.bRawPosition;
  const leftR = orientation === 'reverse' ? proofLength - leftRaw : leftRaw;
  const rightR = orientation === 'reverse' ? proofLength - rightRaw : rightRaw;
  const [low, high] = Number.isFinite(leftR) && Number.isFinite(rightR)
    ? [Math.min(leftR, rightR), Math.max(leftR, rightR)]
    : [NaN, NaN];
  const intermediateB = Number.isFinite(low)
    ? bPoints.filter(hole => hole.r > low + EPS && hole.r < high - EPS).map(hole => hole.id)
    : [];
  const intermediateA = a.filter(hole => hole.position > left.position + EPS && hole.position < right.position - EPS).map(hole => hole.id);

  const aSegmentReadable = aReadableRanges === null ||
    intervalsCovered([Math.min(left.position, right.position), Math.max(left.position, right.position)], aReadableRanges);
  const bRawInterval = Number.isFinite(leftRaw) && Number.isFinite(rightRaw)
    ? [Math.min(leftRaw, rightRaw), Math.max(leftRaw, rightRaw)]
    : null;
  const bSegmentReadable = bReadableRanges === null ||
    (bRawInterval !== null && intervalsCovered(bRawInterval, bReadableRanges));

  return {
    distance: right.position - left.position,
    endpointsConsistent,
    aSegmentReadable,
    bSegmentReadable,
    intermediateA,
    intermediateB,
    canConfirmPitch: endpointsConsistent && aSegmentReadable && bSegmentReadable &&
      intermediateA.length === 0 && intermediateB.length === 0,
  };
}
