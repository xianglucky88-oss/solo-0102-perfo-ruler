import {distance} from './calibration-geometry.js';

function holeTrace(hole) {
  return {
    id: hole.id,
    index: hole.index,
    tMm: hole.tMm,
    widthMm: hole.widthMm,
    centerPhysical: hole.centerPhysical,
    centerPixel: hole.centerPixel,
    nearestPixel: hole.nearestPixel,
    sourceGray: hole.sourceGray,
    sourceRef: hole.sourceRef
  };
}

function rulerSupport(calibration) {
  return {
    calibrationId: calibration.id,
    model: calibration.model,
    selection: calibration.selection,
    physicalFrame: calibration.physicalFrame,
    lengthsMm: calibration.lengthsMm,
    pixelLengths: calibration.pixelLengths,
    pixelsPerPhysicalUnit: calibration.pixelsPerPhysicalUnit,
    exactMarkIds: calibration.exactMarkIds,
    exactEvidence: calibration.exact,
    windowEvidence: calibration.windows,
    determinant: calibration.determinant
  };
}

function readingSupport(reading, calibrationsById) {
  const internalCalibration = calibrationsById.get(reading.calibrationId);
  const calibration = internalCalibration?.summary ?? internalCalibration;
  return {
    calibration: calibration ? rulerSupport(calibration) : {calibrationId: reading.calibrationId},
    holeCount: reading.holeCount,
    missingHoleCount: reading.missingHoleCount,
    pitchMm: reading.pitchMm,
    holesPer20mm: reading.holesPer20mm,
    firstHole: reading.holes[0] ? holeTrace(reading.holes[0]) : null,
    lastHole: reading.holes.at(-1) ? holeTrace(reading.holes.at(-1)) : null,
    actualHoles: reading.holes.map(holeTrace),
    missingIntervals: reading.missingIntervals
  };
}

function countRange(values) {
  const finite = values.filter(Number.isFinite);
  if (!finite.length) return null;
  return {min: Math.min(...finite), max: Math.max(...finite)};
}

export function aggregateDecision({evidence, readings, order = {}}) {
  const calibrationsById = new Map(evidence.calibrations.map(cal => [cal.id, cal]));
  const metric = order.decision?.metric ?? order.targetMetric ?? 'actualHoles';

  if (evidence.calibrations.length === 0) {
    return {
      status: 'no_calibration',
      definiteTotal: false,
      value: null,
      metric,
      range: null,
      retainOriginal: true,
      message: '没有满足双尺端点、非退化和校核刻痕证据的标定；保留原图并报告缺失尺标或冲突物证。',
      missingRulerEvidence: evidence.missing ?? [],
      conflictingEvidence: evidence.conflicts ?? [],
      rejectionCounts: evidence.rejectionCounts ?? {},
      rejectedExamples: evidence.rejected ?? []
    };
  }

  const occlusionReadings = readings.filter(r => r.obstructionSegments.length > 0);
  const unreadableReadings = readings.filter(r => !r.readable);
  if (unreadableReadings.length > 0) {
    const blockers = unreadableReadings.map(reading => ({
      calibrationId: reading.calibrationId,
      state: reading.state,
      reasons: reading.reasons,
      obstructionSegments: reading.obstructionSegments,
      coverage: reading.coverage,
      sampleCoverage: reading.sampleCoverage,
      contrastRange: reading.tones?.range ?? null
    }));
    const obscuredSegments = occlusionReadings.flatMap(r => r.obstructionSegments.map(segment => ({
      ...segment,
      calibrationId: r.calibrationId
    })));
    return {
      status: 'indeterminate_unreadable',
      definiteTotal: false,
      value: null,
      metric,
      range: null,
      retainOriginal: true,
      message: '至少一种证据成立的标定使读线进入不可读区或覆盖/对比度不足，不能给出确定总数。',
      blockingCalibrations: blockers,
      ...(obscuredSegments.length ? {obscuredSegments} : {})
    };
  }

  const actualCounts = readings.map(r => r.holeCount);
  const missingCounts = readings.map(r => r.missingHoleCount);
  const actualRange = countRange(actualCounts);
  const missingRange = countRange(missingCounts);
  const sameActual = actualRange && actualRange.min === actualRange.max;
  const sameMissing = missingRange && missingRange.min === missingRange.max;

  if (sameActual && sameMissing) {
    return {
      status: 'single',
      definiteTotal: true,
      metric,
      value: metric === 'missingHoles' ? missingCounts[0] : actualCounts[0],
      actualHoleCount: actualCounts[0],
      missingHoleCount: missingCounts[0],
      holesPer20mmRange: countRange(readings.map(r => r.holesPer20mm).filter(Number.isFinite)),
      calibrationIds: readings.map(r => r.calibrationId),
      supports: readings.map(r => readingSupport(r, calibrationsById)),
      message: '所有证据标定均完整可读，且实孔数与缺孔数一致，给出单值。'
    };
  }

  const sortedByActual = [...readings].sort((a, b) =>
    a.holeCount - b.holeCount || a.calibrationId.localeCompare(b.calibrationId));
  const sortedByMissing = [...readings].sort((a, b) =>
    (a.missingHoleCount ?? Number.MAX_SAFE_INTEGER) - (b.missingHoleCount ?? Number.MAX_SAFE_INTEGER) ||
    a.calibrationId.localeCompare(b.calibrationId));

  return {
    status: 'range',
    definiteTotal: false,
    metric,
    value: null,
    range: {
      actualHoles: actualRange,
      missingHoles: missingRange,
      holesPer20mm: countRange(readings.map(r => r.holesPer20mm).filter(Number.isFinite))
    },
    message: '所有标定均完整可读，但不同标定得到的孔数或缺孔数有分歧；报告可达范围及支撑两端的尺标与实孔。',
    supportingEnds: {
      actualHoles: {
        minimum: readingSupport(sortedByActual[0], calibrationsById),
        maximum: readingSupport(sortedByActual.at(-1), calibrationsById)
      },
      missingHoles: {
        minimum: readingSupport(sortedByMissing[0], calibrationsById),
        maximum: readingSupport(sortedByMissing.at(-1), calibrationsById)
      }
    },
    allSupports: readings.map(r => readingSupport(r, calibrationsById))
  };
}

export function calibrationPairDistance(calibration) {
  return distance(calibration.selection.origin.point, calibration.selection.horizontalEnd.point);
}
