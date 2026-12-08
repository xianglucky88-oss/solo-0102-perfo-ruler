import {edgeFrame} from './calibration-geometry.js';
import {demo} from '../domain/demo.js';

function makeGray(width, height, base = 205) {
  return new Array(width * height).fill(base);
}

function clampByte(value) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function put(gray, width, height, x, y, value) {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || iy < 0 || ix >= width || iy >= height) return;
  gray[iy * width + ix] = clampByte(value);
}

function deterministicNoise(x, y) {
  const h = (x * 73856093) ^ (y * 19349663);
  return ((h >>> 0) % 7) - 3;
}

function paintBackground(gray, width, height, base = 188) {
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      gray[y * width + x] = clampByte(base + deterministicNoise(x, y));
    }
  }
}

function distanceToSegment(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lengthSq = dx * dx + dy * dy;
  let t = lengthSq ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSq : 0;
  t = Math.max(0, Math.min(1, t));
  const x = a[0] + t * dx;
  const y = a[1] + t * dy;
  return Math.hypot(p[0] - x, p[1] - y);
}

function drawLine(gray, width, height, a, b, color = 45, thickness = 2) {
  const minX = Math.max(0, Math.floor(Math.min(a[0], b[0]) - thickness));
  const maxX = Math.min(width - 1, Math.ceil(Math.max(a[0], b[0]) + thickness));
  const minY = Math.max(0, Math.floor(Math.min(a[1], b[1]) - thickness));
  const maxY = Math.min(height - 1, Math.ceil(Math.max(a[1], b[1]) + thickness));
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      if (distanceToSegment([x + .5, y + .5], a, b) <= thickness / 2 + .25) {
        gray[y * width + x] = clampByte(color + deterministicNoise(x, y) * .3);
      }
    }
  }
}

function drawCircle(gray, width, height, center, radius, color = 238) {
  const minX = Math.max(0, Math.floor(center[0] - radius - 1));
  const maxX = Math.min(width - 1, Math.ceil(center[0] + radius + 1));
  const minY = Math.max(0, Math.floor(center[1] - radius - 1));
  const maxY = Math.min(height - 1, Math.ceil(center[1] + radius + 1));
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      if (Math.hypot(x + .5 - center[0], y + .5 - center[1]) <= radius) {
        gray[y * width + x] = clampByte(color + deterministicNoise(x, y) * .8);
      }
    }
  }
}

function drawCross(gray, width, height, center, radius = 4, color = 42) {
  drawLine(gray, width, height, [center[0] - radius, center[1]], [center[0] + radius, center[1]], color, 1.4);
  drawLine(gray, width, height, [center[0], center[1] - radius], [center[0], center[1] + radius], color, 1.4);
  drawCircle(gray, width, height, center, 1.2, color);
}

function drawRect(gray, width, height, rect, color = 55) {
  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(width - 1, Math.ceil(rect.x + rect.width));
  const y1 = Math.min(height - 1, Math.ceil(rect.y + rect.height));
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) gray[y * width + x] = clampByte(color + deterministicNoise(x, y));
  }
}

const EDGE_PHYSICAL = {from: [5, 20], to: [75, 45]};
const EDGE = edgeFrame(EDGE_PHYSICAL.from, EDGE_PHYSICAL.to);

// A skewed affine frame with integer ruler correspondences:
// O=(35,190), H=(195,190) for 80 physical units, V=(65,70) for 60 units.
export const T1 = (p) => [35 + 2 * p[0] + .5 * p[1], 190 - 2 * p[1]];

// A second, deliberately close-but-distinct evidence frame for ambiguity tests.
export const T2 = (p) => [210 + 1.6 * p[0] - .3 * p[1], 220 + .25 * p[0] - 1.4 * p[1]];

const MARK_PHYSICAL = [
  {id: '1', p: [10, 10], decoy: [250, 220]},
  {id: '2', p: [30, 12], decoy: [270, 225]},
  {id: '3', p: [55, 8], decoy: [285, 210]},
  {id: '4', p: [70, 25], decoy: [280, 95]},
  {id: '5', p: [20, 45], decoy: [120, 60]},
  {id: '6', p: [50, 50], decoy: [250, 70]}
];

const UNIQUE_HOLE_T = [6, 12, 18, 24, 30, 42, 48, 54, 60, 66];
const RANGE_HOLE_T = [4, 10, 16, 22, 28, 34, 40, 46, 52, 58, 64, 70];

const READING = {
  tangentStepMm: .5,
  normalOffsetsMm: [-1, 0, 1],
  threshold: .5,
  minHoleWidthMm: .8,
  maxHoleWidthMm: 4.8,
  minPitchMm: 3,
  maxPitchMm: 10,
  minimumContrast: 24,
  minCoverage: 1
};

const OCCLUSION_REGION = {id: 'OCC-1', type: 'rect', x: 96, y: 122, width: 32, height: 20};

function drawHoleRow(gray, width, height, transform, holeTs, radius = 3.4) {
  for (const t of holeTs) {
    const physical = EDGE.at(t, 0);
    drawCircle(gray, width, height, transform(physical), radius, 238);
  }
}

function drawMarksAndRulers(gray, width, height, transform, origin, horizontalEnd, verticalEnd) {
  drawLine(gray, width, height, origin, horizontalEnd, 38, 2.2);
  drawLine(gray, width, height, origin, verticalEnd, 38, 2.2);
  drawCross(gray, width, height, origin, 5);
  drawCross(gray, width, height, horizontalEnd, 5);
  drawCross(gray, width, height, verticalEnd, 5);
  for (const mark of MARK_PHYSICAL) drawCross(gray, width, height, transform(mark.p), 4);
}

export function createUniqueWorkOrder({occluded = false, exactEvidence = true} = {}) {
  const width = 300;
  const height = 240;
  const gray = makeGray(width, height, 188);
  paintBackground(gray, width, height, 188);
  drawMarksAndRulers(gray, width, height, T1, [35, 190], [195, 190], [65, 70]);
  drawHoleRow(gray, width, height, T1, UNIQUE_HOLE_T);
  if (occluded) drawRect(gray, width, height, OCCLUSION_REGION, 58);

  const marks = MARK_PHYSICAL.map(mark => ({
    id: mark.id,
    physical: mark.p,
    candidates: exactEvidence ? [T1(mark.p), mark.decoy] : [mark.decoy, [mark.decoy[0] + 9, mark.decoy[1] - 7]]
  }));

  return {
    version: 1,
    id: 'synthetic-unique-ticket',
    imageId: 'synthetic-unique-ticket',
    width,
    height,
    gray,
    rulers: {
      origin: {physical: [0, 0], candidates: [[35, 190], [150, 220]]},
      horizontal: {lengthMm: 80, candidates: [[195, 190], [120, 60]]},
      vertical: {lengthMm: 60, candidates: [[65, 70], [280, 40]]}
    },
    marks,
    windows: [
      {id: '7', physical: [15, 35], center: T1([15, 35]), tolerance: 2.5},
      {id: '8', physical: [60, 35], center: T1([60, 35]), tolerance: 2.5},
      {id: '7', physical: [15, 35], center: T1([15, 35]), tolerance: 4}
    ],
    requiredWindowHits: 2,
    edge: {id: 'E-slanted', physical: EDGE_PHYSICAL},
    reading: READING,
    unreadable: occluded ? [OCCLUSION_REGION] : []
  };
}

export function createRangeWorkOrder() {
  const width = 360;
  const height = 280;
  const gray = makeGray(width, height, 190);
  paintBackground(gray, width, height, 190);

  // The real-looking first ruler/mark set and the first perforation row.
  drawMarksAndRulers(gray, width, height, T1, [35, 190], [195, 190], [65, 70]);
  drawHoleRow(gray, width, height, T1, UNIQUE_HOLE_T, 3.2);

  // A second candidate geometry is also represented by a readable hole row.
  for (const t of RANGE_HOLE_T) {
    drawCircle(gray, width, height, T2(EDGE.at(t, 0)), 3.1, 236);
  }
  for (const mark of MARK_PHYSICAL) drawCross(gray, width, height, T2(mark.p), 3.5, 70);

  return {
    version: 1,
    id: 'synthetic-range-ticket',
    imageId: 'synthetic-range-ticket',
    width,
    height,
    gray,
    rulers: {
      origin: {physical: [0, 0], candidates: [[35, 190], [210, 220], [150, 250]]},
      horizontal: {lengthMm: 80, candidates: [[195, 190], [338, 240], [120, 60]]},
      vertical: {lengthMm: 60, candidates: [[65, 70], [192, 136], [300, 40]]}
    },
    marks: MARK_PHYSICAL.map(mark => ({
      id: mark.id,
      physical: mark.p,
      candidates: [T1(mark.p), T2(mark.p), mark.decoy]
    })),
    edge: {id: 'E-slanted', physical: EDGE_PHYSICAL},
    reading: {...READING, minCoverage: .98, threshold: .5}
  };
}

export function createLegacyWorkOrder() {
  return demo();
}
