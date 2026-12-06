// 实见弦端（observed chord endpoints）：每个点必须落在自己的截线上，
// 并标注圆壁侧（left/right）、实体深度与取证位置。旁孔、纸斑、图边、破损边无资格。

import {
  centroid,
  chordCenters,
  cross,
  fitCircleFixedRadius,
  inwardNormal,
  lineDistance,
  radialDeviation,
  sideHalfPlane,
  sub,
  unit,
} from './geometry.js';

// 无资格来源白名单之外一律拒绝。
export const DISQUALIFIED = new Set(['adjacent-hole', 'paper-spot', 'image-edge', 'damaged-edge']);
export const SIDES = new Set(['left', 'right']);

export function normalizeObservation(raw, imageId, lineIndex, tolerances) {
  const issues = [];
  const point = Array.isArray(raw.point) && raw.point.length === 2 &&
    Number.isFinite(raw.point[0]) && Number.isFinite(raw.point[1])
    ? [raw.point[0], raw.point[1]]
    : null;
  if (!point) issues.push('弦端坐标无效');
  if (!SIDES.has(raw.side)) issues.push(`圆壁侧须是 left 或 right，收到 ${raw.side}`);
  if (!Number.isFinite(raw.depth)) issues.push('实体深度须为有限毫米数');
  const source = String(raw.source ?? 'hole-wall');
  const eligible = source === 'hole-wall' && !DISQUALIFIED.has(source);
  if (!eligible) issues.push(`来源 ${source} 无资格作为实见弦端`);

  const evidence = {
    imageId,
    lineIndex,
    point,
    localPoint: raw.localPoint ? [...raw.localPoint] : null,
    side: raw.side,
    depth: raw.depth,
    source,
    eligible: false, // 截线归属通过后再置位。
    lineResidual: null,
    note: raw.note ?? '',
    issues,
  };
  return evidence;
}

// 把一张图的原始观测绑定到其截线，并把复扫点映射到首扫帧。
export function prepareObservations(image, lines, mapPoint, tolerances) {
  const out = [];
  image.observations.forEach((raw) => {
    const lineIndex = Number(raw.lineIndex);
    const line = lines[lineIndex];
    const ev = normalizeObservation(raw, image.id, lineIndex, tolerances);
    if (!line) {
      ev.issues.push(`截线索引 ${raw.lineIndex} 不存在`);
      out.push(ev);
      return;
    }
    ev.line = line;
    const local = ev.point;
    ev.localPoint = local ? [...local] : ev.localPoint;
    const mapped = local && mapPoint ? mapPoint(local) : local;
    ev.point = mapped;
    if (mapped) {
      ev.lineResidual = lineDistance(mapped, line);
      if (ev.lineResidual > tolerances.lineMm) {
        ev.issues.push(`弦端偏离自身截线 ${ev.lineResidual.toFixed(3)} mm`);
      }
    }
    ev.eligible = ev.issues.length === 0;
    out.push(ev);
  });
  return out;
}

// 构造统一截线（首扫帧）。复扫截线先做刚性映射，再与首扫截线按方向核验。
// overrideReadings 为登记自带的复扫读数时，对应截线在局部帧先把锚点移到读数点，
// 使映射后的截线穿过该弦端。无登记时仅返回首扫截线，secondLines 为空数组。
export function buildLines(images, registration, overrideReadings = null) {
  const first = images.find((item) => item.role === 'first');
  const second = images.find((item) => item.role === 'second');
  const firstLines = first.scanLines.map((line) => ({
    anchor: [...line.anchor],
    dir: [...line.dir],
    depth: line.depth,
    sourceImage: first.id,
  }));
  if (!registration || !second) {
    return { lines: firstLines, firstLines, secondLines: [] };
  }
  const secondLines = second.scanLines.map((line, i) => {
    const reading = overrideReadings
      ? (overrideReadings.find((o) => o.lineIndex === i) ?? overrideReadings[0])
      : null;
    const localAnchor = reading ? reading.point : line.anchor;
    return {
      anchor: registration.apply(localAnchor),
      dir: rotateDir(line.dir, registration.theta),
      depth: line.depth,
      sourceImage: second.id,
    };
  });
  return { lines: [...firstLines, ...secondLines], firstLines, secondLines };
}

function rotateDir(dir, theta) {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return [dir[0] * c - dir[1] * s, dir[0] * s + dir[1] * c];
}

// 至少三个不同实体深度存在合格实见弦端。
export function distinctQualifiedDepths(observations) {
  const depths = new Set();
  observations.forEach((ev) => {
    if (ev.eligible) depths.add(ev.depth);
  });
  return [...depths].sort((a, b) => a - b);
}

// 单侧可见只约束该侧：按每个观测的侧壁检查圆心朝孔内半平面。
export function sideConstraintOk(center, observations) {
  const failures = [];
  observations.forEach((ev) => {
    if (!ev.eligible) return;
    const margin = sideHalfPlane(center, ev.line, ev.side, ev.point);
    if (margin < -1e-6) {
      failures.push({ evidence: ev, margin });
    }
  });
  return { ok: failures.length === 0, failures };
}

// 评价一个候选（圆心, 半径）对所有合格观测的圆壁横向容差。
// 圆壁横向偏差定义为径向偏差 | |p-c| - r |（沿截线法线即圆壁方向的一阶量）。
export function evaluateCircle(center, r, observations, tolerances) {
  const checked = [];
  let ok = true;
  observations.forEach((ev) => {
    if (!ev.eligible) {
      checked.push({ evidence: ev, pass: false, skipped: true, deviation: null });
      return;
    }
    const deviation = radialDeviation(ev.point, center, r);
    const onLine = ev.lineResidual !== null && ev.lineResidual <= tolerances.lineMm;
    // 精确读数优先：偏差须严格小于圆壁横向容差，恰在边界上的候选不予通过。
    const pass = onLine && deviation < tolerances.wallMm;
    if (!pass) ok = false;
    checked.push({ evidence: ev, pass, skipped: false, deviation, lineResidual: ev.lineResidual });
  });
  const side = sideConstraintOk(center, observations);
  return {
    ok: ok && side.ok,
    center,
    radius: r,
    diameter: r * 2,
    maxDeviation: checked.filter((c) => !c.skipped).reduce(
      (m, c) => Math.max(m, c.deviation), 0),
    sideFailures: side.failures,
    checked,
  };
}

// 给定目录候选直径求圆心：
// 收集多组初值（质心、弦中垂线候选、朝孔内轨迹交点），逐个跑固定半径几何
// 最小二乘拟合，再用全部合格观测的圆壁偏差与侧壁半平面选优。
export function fitAndCheck(diameter, observations, tolerances) {
  const r = diameter / 2;
  const qualified = observations.filter((ev) => ev.eligible);
  if (qualified.length < 2) {
    return { ok: false, diameter, reason: '合格实见弦端不足，无法定圆' };
  }
  const points = qualified.map((ev) => ev.point);
  // 固定半径代数最小二乘给主解；再补朝孔内偏移与弦中垂线候选，
  // 覆盖代数解退化或被离群点带偏的情形，统一用全部观测选优。
  const candidates = new Map();
  const consider = (center) => {
    if (!center || !Number.isFinite(center[0]) || !Number.isFinite(center[1])) return;
    const key = `${center[0].toFixed(3)},${center[1].toFixed(3)}`;
    if (!candidates.has(key)) candidates.set(key, [...center]);
  };
  consider(fitCircleFixedRadius(points, r));
  consider(centroid(points));
  // 每个弦端的朝孔内轨迹线（与截线平行、过偏移 r 的点），两两交点覆盖精确圆心。
  const loci = qualified.map((ev) => inwardLocus(ev, r));
  loci.forEach((locus) => consider(locus.anchor));
  for (let i = 0; i < loci.length; i += 1) {
    for (let j = i + 1; j < loci.length; j += 1) {
      consider(intersectLines(loci[i], loci[j]));
    }
  }
  for (let i = 0; i < qualified.length; i += 1) {
    for (let j = i + 1; j < qualified.length; j += 1) {
      chordCenters(qualified[i].point, qualified[j].point, r).forEach(consider);
    }
  }

  let best = null;
  for (const center of candidates.values()) {
    const result = evaluateCircle(center, r, observations, tolerances);
    result.diameter = diameter;
    if (!best || rank(result, tolerances) < rank(best, tolerances)) best = result;
  }
  return best ?? { ok: false, diameter, reason: '圆心枚举失败' };
}

// 圆心轨迹线：圆心在弦端朝孔内一侧、距弦端恰为 r，构成与截线平行的线。
function inwardLocus(ev, r) {
  const inward = inwardNormal(ev.line, ev.side);
  const anchor = [ev.point[0] + inward[0] * r, ev.point[1] + inward[1] * r];
  return { anchor, dir: unit(ev.line.dir) };
}

function intersectLines(a, b) {
  // 解 a.anchor + t a.dir = b.anchor + u b.dir，令 delta = b.anchor - a.anchor。
  // 数值验证的标准交点式：t = cross(delta, b.dir) / cross(a.dir, b.dir)。
  const denom = cross(a.dir, b.dir);
  if (Math.abs(denom) < 1e-9) return null;
  const delta = sub(b.anchor, a.anchor);
  const t = cross(delta, b.dir) / denom;
  return [a.anchor[0] + a.dir[0] * t, a.anchor[1] + a.dir[1] * t];
}

// 选优排序：侧壁合法优先，其次超容差点数，再合格点偏差平方和（拟合质量），
// 最后才看最大偏差。避免单个离群读数靠压低最大偏差而选偏几何真值。
function rank(result, tolerances) {
  const sidePenalty = result.sideFailures.length * 1e12;
  const rows = result.checked.filter((c) => !c.skipped);
  const failing = rows.filter((c) => c.deviation >= tolerances.wallMm).length;
  const passingSumSq = rows
    .filter((c) => c.deviation < tolerances.wallMm)
    .reduce((acc, c) => acc + c.deviation * c.deviation, 0);
  return sidePenalty + failing * 1e9 + passingSumSq * 1000 + result.maxDeviation;
}
