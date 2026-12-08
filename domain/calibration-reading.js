import {sample} from './interpolate.js';
import {contrast} from './contrast.js';
import {threshold} from './threshold.js';
import {findHoles} from './holes.js';
import {gaps} from './gaps.js';
import {grade} from './gaps.js';
import {estimate} from './pitch.js';
import {
  edgeFrame,
  pointInRegion,
  regionBBox,
  extractCrop,
  distance
} from './calibration-geometry.js';

function positiveNumber(value, fallback, min = 0, max = Number.POSITIVE_INFINITY) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(max, Math.max(min, n));
}

function normalizeSettings(order) {
  const r = order.reading ?? order.sampling ?? order.edgeReading ?? order.holeReading ?? {};
  const halfWidth = positiveNumber(r.normalHalfWidthMm ?? r.halfWidthMm ?? r.normalHalf ?? r.stripHalfWidthMm, 1, 0, 50);
  const normalStep = positiveNumber(r.normalStepMm ?? r.normalStep ?? r.stripStepMm, 0.5, 0.01, 20);
  const offsets = [];
  for (let n = -halfWidth; n <= halfWidth + normalStep * 0.25; n += normalStep) {
    offsets.push(Number(n.toFixed(6)));
  }
  if (!offsets.some(n => Math.abs(n) < 1e-9)) offsets.push(0);
  offsets.sort((a, b) => a - b);

  return {
    tangentStepMm: positiveNumber(r.tangentStepMm ?? r.stepMm ?? r.tangentStep ?? r.step, 0.5, 0.01, 50),
    normalOffsetsMm: Array.isArray(r.normalOffsetsMm) && r.normalOffsetsMm.length
      ? r.normalOffsetsMm.map(Number).filter(Number.isFinite)
      : Array.isArray(r.normalOffsets) && r.normalOffsets.length
        ? r.normalOffsets.map(Number).filter(Number.isFinite)
        : offsets,
    thresholdFraction: Math.min(.95, Math.max(.05, Number(r.threshold ?? r.thresholdFraction ?? .52) || .52)),
    minHoleWidthMm: positiveNumber(r.minHoleWidthMm ?? r.minWidthMm ?? r.minHoleWidth, .35, .01, 20),
    maxHoleWidthMm: positiveNumber(r.maxHoleWidthMm ?? r.maxWidthMm ?? r.maxHoleWidth, 3.5, .01, 50),
    minPitchMm: positiveNumber(r.minPitchMm ?? r.minPitch, 1, .01, 100),
    maxPitchMm: positiveNumber(r.maxPitchMm ?? r.maxPitch, 12, .01, 200),
    minContrast: positiveNumber(r.minimumContrast ?? r.minContrast, 16, 0, 255),
    minCoverage: Math.min(1, Math.max(0, Number(r.minCoverage ?? r.requiredCoverage ?? 1) || 1)),
    includeCrops: r.includeCrops !== false,
    cropPadding: positiveNumber(r.cropPadding ?? 2, 1, 0, 50)
  };
}

function normalizeRegions(order) {
  const raw = order.unreadable ?? order.unreadableRegions ?? order.occlusions ?? order.blockedRegions ?? order.obscuredRegions ?? [];
  const list = Array.isArray(raw) ? raw : [raw];
  return list.filter(Boolean).map((region, index) => ({
    id: String(region.id ?? region.code ?? `U${index + 1}`),
    ...region
  }));
}

function hitRegions(point, regions) {
  return regions.filter(region => pointInRegion(point, region)).map(region => region.id);
}

function sourceGrayAt(image, pixel) {
  const x = Math.round(pixel[0]);
  const y = Math.round(pixel[1]);
  if (x < 0 || y < 0 || x > image.width - 1 || y > image.height - 1) return null;
  return image.gray[y * image.width + x];
}

function enrichHoles(holes, edge, frame, image, calibrationId) {
  return holes.map((hole, index) => {
    const physical = edge.at(hole.position, 0);
    const centerPixel = frame.map(physical);
    const nearestPixel = [Math.round(centerPixel[0]), Math.round(centerPixel[1])];
    return {
      id: `${calibrationId}-H${String(index + 1).padStart(2, '0')}`,
      index: index + 1,
      tMm: hole.position,
      widthMm: hole.width,
      centerPhysical: physical,
      centerPixel,
      nearestPixel,
      sourceGray: sourceGrayAt(image, nearestPixel),
      sourceRef: {
        imageId: image.id,
        coordinateSystem: 'original-pixel-center',
        x: nearestPixel[0],
        y: nearestPixel[1]
      }
    };
  });
}

function buildObstructionSegments(rows, edge, frame, regions, image, settings, calibrationId) {
  const segments = [];
  let start = -1;
  const flush = (endIndex) => {
    if (start < 0) return;
    const groupRows = rows.slice(start, endIndex + 1);
    const blockedSamples = groupRows.flatMap(row => row.blockedSamples);
    const regionIds = [...new Set(blockedSamples.flatMap(sample => sample.regionIds))];
    const firstT = groupRows[0].t;
    const lastT = groupRows.at(-1).t;
    const centerStart = frame.map(edge.at(firstT, 0));
    const centerEnd = frame.map(edge.at(lastT, 0));
    const points = [centerStart, centerEnd, ...blockedSamples.map(sample => sample.pixel)];
    const xs = points.map(p => p[0]);
    const ys = points.map(p => p[1]);
    const bbox = {
      x: Math.min(...xs),
      y: Math.min(...ys),
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys)
    };
    const crop = settings.includeCrops ? extractCrop(image, {...bbox, padding: settings.cropPadding}) : null;
    segments.push({
      id: `${calibrationId}:OBS-${String(segments.length + 1).padStart(2, '0')}`,
      calibrationId,
      regionIds,
      tangentRangeMm: [firstT, lastT],
      centerPixelStart: centerStart,
      centerPixelEnd: centerEnd,
      blockedSampleCount: blockedSamples.length,
      bbox,
      crop,
      sourceRef: {
        imageId: image.id,
        kind: 'obscured-original-segment',
        bbox: {
          x: Math.max(0, Math.floor(bbox.x - settings.cropPadding)),
          y: Math.max(0, Math.floor(bbox.y - settings.cropPadding)),
          width: Math.min(image.width, Math.ceil(bbox.width + settings.cropPadding * 2)),
          height: Math.min(image.height, Math.ceil(bbox.height + settings.cropPadding * 2))
        }
      }
    });
    start = -1;
  };

  rows.forEach((row, index) => {
    if (row.blockedSamples.length > 0) {
      if (start < 0) start = index;
    } else if (start >= 0) {
      flush(index - 1);
    }
  });
  if (start >= 0) flush(rows.length - 1);
  return segments;
}

export function readCalibratedEdge({image, frame, edgeInput, order, calibrationId}) {
  const edge = edgeFrame(edgeInput.a ?? edgeInput.from ?? edgeInput.start ?? edgeInput,
    edgeInput.b ?? edgeInput.to ?? edgeInput.end ?? edgeInput);
  const settings = normalizeSettings(order);
  const regions = normalizeRegions(order);
  const rowCount = Math.max(2, Math.ceil(edge.size / settings.tangentStepMm) + 1);
  const rows = [];
  let totalSamples = 0;
  let validSamples = 0;

  for (let i = 0; i < rowCount; i += 1) {
    const t = Math.min(edge.size, i * settings.tangentStepMm);
    const samples = settings.normalOffsetsMm.map(offset => {
      const physical = edge.at(t, offset);
      const pixel = frame.map(physical);
      const gray = sample(image, pixel[0], pixel[1]);
      const regionIds = hitRegions(pixel, regions);
      const readableGray = regionIds.length ? null : gray;
      totalSamples += 1;
      if (readableGray !== null) validSamples += 1;
      return {offsetMm: offset, physical, pixel, gray, value: readableGray, regionIds, blocked: regionIds.length > 0 || gray === null};
    });
    const values = samples.filter(s => s.value !== null).map(s => s.value);
    const value = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
    const centerSample = samples.reduce((best, current) =>
      Math.abs(current.offsetMm) < Math.abs(best.offsetMm) ? current : best, samples[0]);
    rows.push({
      t,
      value,
      samples,
      centerBlocked: centerSample.blocked,
      blockedSamples: samples.filter(s => s.blocked)
    });
  }

  const tones = contrast(rows.map(row => ({t: row.t, value: row.value})));
  const cut = threshold(tones, settings.thresholdFraction);
  const rawHoles = findHoles(rows, cut, settings.minHoleWidthMm, settings.maxHoleWidthMm, settings.tangentStepMm);
  const holes = enrichHoles(rawHoles, edge, frame, image, calibrationId);
  const separations = gaps(holes.map(hole => ({position: hole.tMm})));
  const pitch = estimate(separations, settings.minPitchMm, settings.maxPitchMm);

  let missingHoleCount = 0;
  const missingIntervals = [];
  const gapEvidence = separations.map((gap, index) => {
    const graded = pitch ? grade(gap, pitch) : {...gap, step: null, error: null, ok: false};
    const result = {...gap, gapIndex: index, ...graded};
    if (graded.ok && graded.step > 1) {
      const missing = graded.step - 1;
      missingHoleCount += missing;
      const startPhysical = edge.at(gap.start, 0);
      const endPhysical = edge.at(gap.end, 0);
      missingIntervals.push({
        ...result,
        missingHoles: missing,
        physicalStart: startPhysical,
        physicalEnd: endPhysical,
        pixelStart: frame.map(startPhysical),
        pixelEnd: frame.map(endPhysical)
      });
    }
    return result;
  });

  const obstructionSegments = buildObstructionSegments(rows, edge, frame, regions, image, settings, calibrationId);
  const sampleCoverage = totalSamples ? validSamples / totalSamples : 0;
  const coverageOk = tones.coverage >= settings.minCoverage;
  const sampleCoverageOk = sampleCoverage >= settings.minCoverage;
  const contrastOk = tones.range >= settings.minContrast;
  const obstructionOk = obstructionSegments.length === 0;
  const readable = obstructionOk && coverageOk && sampleCoverageOk && contrastOk;
  const reasons = [];
  if (!obstructionOk) reasons.push('read-line-crosses-unreadable-region');
  if (!coverageOk) reasons.push(`tangent-row-coverage ${tones.coverage.toFixed(3)} below ${settings.minCoverage}`);
  if (!sampleCoverageOk) reasons.push(`normal-sample-coverage ${sampleCoverage.toFixed(3)} below ${settings.minCoverage}`);
  if (!contrastOk) reasons.push(`gray-contrast ${tones.range.toFixed(2)} below ${settings.minContrast}`);

  return {
    calibrationId,
    readable,
    state: readable ? '完整可读' : obstructionSegments.length ? '读线穿过不可读区' : '读数证据不足',
    reasons,
    settings,
    tones,
    coverage: tones.coverage,
    sampleCoverage,
    threshold: cut,
    profile: rows.map(row => ({tMm: row.t, value: row.value})),
    holes,
    holeCount: holes.length,
    gaps: gapEvidence,
    pitchMm: pitch,
    holesPer20mm: pitch ? 20 / pitch : null,
    missingHoleCount: pitch ? missingHoleCount : null,
    missingIntervals,
    obstructionSegments,
    obstructionCount: obstructionSegments.length,
    edge: {
      id: edgeInput.id ?? order.edge?.id ?? 'slanted-edge',
      a: edge.a,
      b: edge.b,
      lengthMm: edge.size,
      unit: edge.unit,
      normal: edge.normal
    }
  };
}

export function regionSummary(order) {
  return normalizeRegions(order).map(region => ({id: region.id, ...region, bbox: regionBBox(region)}));
}

export {distance};
