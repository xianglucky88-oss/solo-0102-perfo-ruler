import {
  affineFrame,
  isNonCollinear,
  pointInRegion,
  samePoint,
  toPoint,
  pointKey,
  distance
} from './calibration-geometry.js';

function finiteNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function toMillimeters(value) {
  if (value == null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const match = value.trim().match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(mm|millimeter|millimetre|cm|centimeter|centimetre|m|meter|metre)?$/i);
    if (!match) return null;
    const n = Number(match[1]);
    const unit = (match[2] ?? 'mm').toLowerCase();
    const factor = unit.startsWith('c') ? 10 : unit === 'm' || unit.startsWith('meter') || unit.startsWith('metre') ? 1000 : 1;
    return n * factor;
  }
  if (typeof value === 'object') {
    const n = finiteNumber(value.value ?? value.number ?? value.length);
    if (n == null) return null;
    const unit = String(value.unit ?? 'mm').toLowerCase();
    const factor = unit.startsWith('c') ? 10 : unit === 'm' || unit.startsWith('meter') || unit.startsWith('metre') ? 1000 : 1;
    return n * factor;
  }
  return null;
}

function unwrapSpec(spec) {
  if (!spec || typeof spec !== 'object') return spec;
  return spec.positiveEnd ?? spec.end ?? spec.positive ?? spec.rulerEnd ?? spec;
}

function candidateArrayFrom(spec) {
  const direct = Array.isArray(spec) ? spec : null;
  const source = direct ?? unwrapSpec(spec);
  if (Array.isArray(source)) return source;
  if (source && typeof source === 'object') {
    for (const key of ['candidates', 'pixelCandidates', 'centers', 'candidateCenters', 'points', 'pixelPoints']) {
      if (Array.isArray(source[key])) return source[key];
    }
    if (Array.isArray(source.candidate)) return source.candidate;
  }
  return null;
}

function normalizeCandidates(raw, role, image) {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  const candidates = [];
  list.forEach((item, index) => {
    const point = toPoint(item?.point ?? item?.center ?? item);
    if (!point) return;
    const outside = image && (point[0] < 0 || point[1] < 0 || point[0] > image.width - 1 || point[1] > image.height - 1);
    candidates.push({index, point, outsideImage: Boolean(outside), raw: item});
  });
  return candidates;
}

function resolveRole(order, role, spec, direct) {
  const rawCandidates = candidateArrayFrom(spec) ?? (Array.isArray(direct) ? direct : direct?.candidates);
  const candidates = normalizeCandidates(rawCandidates, role, order._image);
  return {spec, direct, candidates};
}

function resolveRulers(order, image) {
  const rulers = order.rulers ?? order.rulerSystem ?? order.calibrationRulers ?? {};
  const originSpec = rulers.origin ?? order.origin ?? order.originRuler ?? order.originSpec ?? null;
  const horizontalSpec = rulers.horizontal ?? rulers.x ?? rulers.horizontalRuler ??
    order.horizontalRuler ?? order.horizontal ?? order.horizontalScale ?? null;
  const verticalSpec = rulers.vertical ?? rulers.y ?? rulers.verticalRuler ??
    order.verticalRuler ?? order.vertical ?? order.verticalScale ?? null;

  const roles = {
    origin: resolveRole(order, 'origin', originSpec,
      order.originCandidates ?? order.originPixelCandidates ?? order.originCenters ?? order.originCandidateCenters),
    horizontal: resolveRole(order, 'horizontal', horizontalSpec,
      order.horizontalEndCandidates ?? order.horizontalCandidateCenters ?? order.horizontalCandidates ??
      order.xEndCandidates ?? order.horizontalPixelCandidates),
    vertical: resolveRole(order, 'vertical', verticalSpec,
      order.verticalEndCandidates ?? order.verticalCandidateCenters ?? order.verticalCandidates ??
      order.yEndCandidates ?? order.verticalPixelCandidates)
  };

  const originPhysical = toPoint(
    (roles.origin.spec && !Array.isArray(roles.origin.spec) ? roles.origin.spec.physical ?? roles.origin.spec.entity : null) ??
    order.originPhysical ?? [0, 0]
  ) ?? [0, 0];

  const horizontalSpecObject = horizontalSpec && typeof horizontalSpec === 'object' && !Array.isArray(horizontalSpec) ? horizontalSpec : {};
  const verticalSpecObject = verticalSpec && typeof verticalSpec === 'object' && !Array.isArray(verticalSpec) ? verticalSpec : {};
  const horizontalLength = toMillimeters(
    horizontalSpecObject.length ?? horizontalSpecObject.lengthMm ?? horizontalSpecObject.mm ??
    horizontalSpecObject.physicalLength ?? rulers.horizontalLength ?? order.horizontalLengthMm ?? order.horizontalLength
  );
  const verticalLength = toMillimeters(
    verticalSpecObject.length ?? verticalSpecObject.lengthMm ?? verticalSpecObject.mm ??
    verticalSpecObject.physicalLength ?? rulers.verticalLength ?? order.verticalLengthMm ?? order.verticalLength
  );

  const horizontalPhysicalEnd = toPoint(
    horizontalSpecObject.physicalEnd ?? horizontalSpecObject.endPhysical ?? horizontalSpecObject.positiveEndPhysical ??
    horizontalSpecObject.physical ?? order.horizontalPhysicalEnd ??
    (horizontalLength == null ? null : [originPhysical[0] + horizontalLength, originPhysical[1]])
  );
  const verticalPhysicalEnd = toPoint(
    verticalSpecObject.physicalEnd ?? verticalSpecObject.endPhysical ?? verticalSpecObject.positiveEndPhysical ??
    verticalSpecObject.physical ?? order.verticalPhysicalEnd ??
    (verticalLength == null ? null : [originPhysical[0], originPhysical[1] + verticalLength])
  );

  return {
    roles,
    physical: [originPhysical, horizontalPhysicalEnd, verticalPhysicalEnd],
    lengths: {horizontalMm: horizontalLength, verticalMm: verticalLength}
  };
}

export function normalizeMarks(order) {
  const rawMarks = order.marks ?? order.checkMarks ?? order.checks ?? order.calibrationMarks ?? order.numberedMarks ?? [];
  if (!Array.isArray(rawMarks)) return [];
  return rawMarks.map((mark, index) => {
    const id = String(mark.id ?? mark.number ?? mark.label ?? mark.code ?? `M${index + 1}`);
    const physical = toPoint(mark.physical ?? mark.entity ?? mark.world ?? mark.coordinate ?? mark.position);
    const rawCandidates = mark.candidates ?? mark.pixelCandidates ?? mark.centers ?? mark.candidateCenters ??
      (Array.isArray(mark.pixel) ? mark.pixel : mark.pixelCenter ? [mark.pixelCenter] : null);
    const candidates = normalizeCandidates(rawCandidates, `mark:${id}`, order._image);
    return {id, index, physical, candidates, raw: mark};
  }).filter(mark => mark.physical && mark.candidates.length > 0);
}

function normalizeRegion(region) {
  if (!region) return null;
  if (Array.isArray(region)) return {type: 'rect', rect: region};
  if (typeof region !== 'object') return null;
  if (region.type || region.kind) return {...region};
  if (Array.isArray(region.points)) return {type: 'polygon', points: region.points};
  if (region.center || region.x != null && region.y != null && (region.radius != null || region.r != null)) {
    return {type: 'circle', center: region.center ?? [region.x, region.y], radius: region.radius ?? region.r};
  }
  if (region.x != null || region.left != null) {
    return {
      type: 'rect',
      x: region.x ?? region.left,
      y: region.y ?? region.top,
      width: region.width ?? region.w,
      height: region.height ?? region.h
    };
  }
  return {...region};
}

export function normalizeWindows(order, marksById) {
  const rawWindows = order.windows ?? order.toleranceWindows ?? order.checkWindows ?? order.windowEvidence ?? [];
  if (!Array.isArray(rawWindows)) return [];
  return rawWindows.map((window, index) => {
    const id = String(window.id ?? window.markId ?? window.number ?? window.mark ?? window.code ?? `W${index + 1}`);
    let physical = toPoint(window.physical ?? window.entity ?? window.world ?? window.coordinate);
    const linkedMark = (window.markId && marksById.get(String(window.markId))) || marksById.get(id);
    if (!physical && linkedMark) physical = linkedMark.physical;

    const tolerance = finiteNumber(window.tolerance ?? window.radius ?? window.windowRadius ?? window.tol) ?? 0;
    let region = normalizeRegion(window.region ?? window.window ?? window.area ?? window.bounds ?? window.box ?? window);

    if (window.center) {
      region = {
        type: 'circle',
        center: toPoint(window.center),
        radius: finiteNumber(window.radius ?? window.r ?? window.tolerance ?? tolerance) ?? tolerance
      };
    } else if (Array.isArray(window.candidates) && window.candidates.length) {
      region = {
        type: 'candidate-windows',
        candidates: window.candidates.map(toPoint).filter(Boolean),
        radius: finiteNumber(window.tolerance ?? window.radius ?? window.r ?? tolerance) ?? tolerance
      };
    } else if (window.candidate) {
      region = {
        type: 'candidate-windows',
        candidates: [toPoint(window.candidate)].filter(Boolean),
        radius: finiteNumber(window.tolerance ?? window.radius ?? window.r ?? tolerance) ?? tolerance
      };
    } else if (region?.type === 'circle' && !(Number.isFinite(region.radius) && region.radius > 0)) {
      region.radius = tolerance;
    }

    const hasUsableRegion = region && (
      region.type === 'circle' ||
      region.type === 'polygon' ||
      region.type === 'candidate-windows' ||
      (region.type === 'rect' && Number.isFinite(region.width) && Number.isFinite(region.height))
    );
    if (!hasUsableRegion && linkedMark?.candidates?.length && tolerance > 0) {
      region = {
        type: 'candidate-windows',
        candidates: linkedMark.candidates.map(candidate => candidate.point),
        radius: tolerance
      };
    }

    return {id, index, physical, region, tolerance, raw: window};
  });
}

function windowMatches(frame, window) {
  if (!window.physical) return {hit: false, predicted: null, error: null, reason: '缺少刻痕实体坐标'};
  const predicted = frame.map(window.physical);
  const region = window.region;
  if (!region) return {hit: false, predicted, error: null, reason: '缺少容差窗区域'};
  if (region.type === 'candidate-windows') {
    let best = Infinity;
    for (const candidate of region.candidates ?? []) best = Math.min(best, distance(predicted, candidate));
    return {hit: best <= Number(region.radius ?? window.tolerance ?? 0) + 1e-9, predicted, error: Number.isFinite(best) ? best : null};
  }
  const hit = pointInRegion(predicted, region);
  return {hit, predicted, error: null};
}

function buildConflicts({missing, rejectionCounts, rejected, comboCount}) {
  const evidenceFailures = Object.entries(rejectionCounts)
    .filter(([reason]) => !reason.startsWith('missing:'))
    .sort((a, b) => b[1] - a[1]);
  const structural = missing.map(item => item.message);
  if (!structural.length && comboCount > 0) {
    return [{
      kind: 'check-mark-conflict',
      message: '所有尺标候选组合都无法同时满足至少三枚不共线编号刻痕的精确候选落点。',
      reasonCounts: Object.fromEntries(evidenceFailures),
      examples: rejected.slice(0, 10)
    }];
  }
  return [{
    kind: 'ruler-evidence-missing',
    message: '尺标角色或长度证据不完整，无法构造双尺标定。',
    missing,
    reasonCounts: Object.fromEntries(evidenceFailures),
    examples: rejected.slice(0, 10)
  }];
}

export function enumerateCalibrations(order, image = null) {
  const indexedOrder = {...order, _image: image};
  const rulerData = resolveRulers(indexedOrder, image);
  const {roles, physical, lengths} = rulerData;
  const missing = [];

  if (!roles.origin.candidates.length) {
    missing.push({kind: 'ruler-candidates', role: 'origin', message: '缺少共用原点的有限像素中心候选'});
  }
  if (!roles.horizontal.candidates.length) {
    missing.push({kind: 'ruler-candidates', role: 'horizontal', message: '缺少横尺正端的有限像素中心候选'});
  }
  if (!roles.vertical.candidates.length) {
    missing.push({kind: 'ruler-candidates', role: 'vertical', message: '缺少纵尺正端的有限像素中心候选'});
  }
  if (!(lengths.horizontalMm > 0)) {
    missing.push({kind: 'ruler-length', role: 'horizontal', message: '横尺已知长度缺失或无效'});
  }
  if (!(lengths.verticalMm > 0)) {
    missing.push({kind: 'ruler-length', role: 'vertical', message: '纵尺已知长度缺失或无效'});
  }
  if (!physical[1] || !physical[2]) {
    missing.push({kind: 'ruler-physical-frame', role: 'rulers', message: '无法确定两尺正端的实体坐标'});
  }

  const marks = normalizeMarks(indexedOrder);
  const marksById = new Map(marks.map(mark => [mark.id, mark]));
  const windows = normalizeWindows(indexedOrder, marksById);
  const windowRule = order.windowRule ?? {};
  const requiredWindowHits = finiteNumber(
    order.requiredWindowHits ?? order.minimumWindowHits ?? order.minWindowHits ??
    order.requiredWindows ?? windowRule.minHits ?? windowRule.required
  );
  const exactEps = finiteNumber(order.exactMatchEps) ?? 1e-8;

  const calibrations = [];
  const rejected = [];
  const rejectionCounts = {};
  let comboCount = 0;

  const reject = (selection, reasons) => {
    for (const reason of reasons) rejectionCounts[reason] = (rejectionCounts[reason] ?? 0) + 1;
    if (rejected.length < 100) rejected.push({selection, reasons});
  };

  for (const origin of roles.origin.candidates) {
    for (const horizontal of roles.horizontal.candidates) {
      for (const vertical of roles.vertical.candidates) {
        comboCount += 1;
        const selection = {
          origin: {candidateIndex: origin.index, point: origin.point, outsideImage: origin.outsideImage},
          horizontalEnd: {candidateIndex: horizontal.index, point: horizontal.point, outsideImage: horizontal.outsideImage},
          verticalEnd: {candidateIndex: vertical.index, point: vertical.point, outsideImage: vertical.outsideImage}
        };
        const outside = [origin, horizontal, vertical].filter(c => c.outsideImage);
        if (outside.length) {
          reject(selection, ['selected-ruler-candidate-outside-image']);
          continue;
        }
        const frame = affineFrame(physical, [origin.point, horizontal.point, vertical.point]);
        if (!frame) {
          reject(selection, ['degenerate-ruler-frame']);
          continue;
        }

        const exact = [];
        const usedCenters = new Map();
        let duplicateCenter = false;
        for (const mark of marks) {
          const predicted = frame.map(mark.physical);
          let match = null;
          for (const candidate of mark.candidates) {
            if (samePoint(predicted, candidate.point, exactEps)) {
              match = candidate;
              break;
            }
          }
          if (!match) continue;
          const key = pointKey(match.point, 9);
          if (usedCenters.has(key)) duplicateCenter = true;
          usedCenters.set(key, mark.id);
          exact.push({
            markId: mark.id,
            physical: mark.physical,
            predicted,
            candidateIndex: match.index,
            pixel: match.point,
            error: distance(predicted, match.point)
          });
        }

        const exactIds = [...new Set(exact.map(item => item.markId))];
        const exactPhysicalPoints = exact.map(item => item.physical);
        const reasons = [];
        if (exactIds.length < 3) reasons.push('fewer-than-three-exact-marks');
        if (!isNonCollinear(exactPhysicalPoints)) reasons.push('exact-marks-collinear');
        if (duplicateCenter) reasons.push('distinct-exact-marks-share-pixel-center');

        const windowGroupsMap = new Map();
        for (const window of windows) {
          if (!windowGroupsMap.has(window.id)) {
            windowGroupsMap.set(window.id, {id: window.id, windows: []});
          }
          const evaluation = windowMatches(frame, window);
          windowGroupsMap.get(window.id).windows.push({
            index: window.index,
            physical: window.physical,
            region: window.region,
            ...evaluation
          });
        }
        const windowGroups = [...windowGroupsMap.values()].map(group => ({
          id: group.id,
          hit: group.windows.some(item => item.hit),
          windows: group.windows
        }));
        const windowHitIds = windowGroups.filter(group => group.hit).map(group => group.id);
        const windowPass = requiredWindowHits == null || windowHitIds.length >= requiredWindowHits;
        if (windows.length > 0 && !windowPass) reasons.push('tolerance-window-minimum-not-met');

        if (reasons.length) {
          reject(selection, reasons);
          continue;
        }

        const id = `CAL-${String(calibrations.length + 1).padStart(3, '0')}`;
        const horizontalPixelLength = distance(origin.point, horizontal.point);
        const verticalPixelLength = distance(origin.point, vertical.point);
        const summary = {
          id,
          model: frame.model,
          selection,
          physicalFrame: {
            origin: frame.physical[0],
            horizontalEnd: frame.physical[1],
            verticalEnd: frame.physical[2]
          },
          lengthsMm: lengths,
          pixelLengths: {horizontal: horizontalPixelLength, vertical: verticalPixelLength},
          pixelsPerPhysicalUnit: {
            horizontal: lengths.horizontalMm ? horizontalPixelLength / lengths.horizontalMm : null,
            vertical: lengths.verticalMm ? verticalPixelLength / lengths.verticalMm : null
          },
          determinant: frame.determinant,
          nonDegenerate: true,
          exactMarkIds: exactIds,
          exact: exact.map(item => ({...item})),
          windowEvidence: {
            requiredUniqueHits: requiredWindowHits,
            uniqueHitCount: windowHitIds.length,
            hitIds: windowHitIds,
            groups: windowGroups
          }
        };
        calibrations.push({id, frame, summary});
      }
    }
  }

  const conflicts = calibrations.length === 0
    ? buildConflicts({missing, rejectionCounts, rejected, comboCount})
    : [];

  return {
    comboCount,
    validCount: calibrations.length,
    calibrations,
    missing,
    rejectionCounts,
    rejected,
    conflicts
  };
}
