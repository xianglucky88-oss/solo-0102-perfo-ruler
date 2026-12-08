export const GEOM_EPS = 1e-9;
export const EXACT_CENTER_EPS = 1e-8;
export const COLLINEAR_EPS = 1e-7;

export function toPoint(value, label = '坐标') {
  if (!Array.isArray(value) || value.length < 2) return null;
  const x = Number(value[0]);
  const y = Number(value[1]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return [x, y];
}

export const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
export const subtract = (a, b) => [a[0] - b[0], a[1] - b[1]];
export const scalePoint = (a, k) => [a[0] * k, a[1] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
export const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
export const distance = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
export const midpoint = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

export function samePoint(a, b, eps = EXACT_CENTER_EPS) {
  return Math.abs(a[0] - b[0]) <= eps && Math.abs(a[1] - b[1]) <= eps;
}

export function pointKey(p, digits = 9) {
  return `${Number(p[0]).toFixed(digits)},${Number(p[1]).toFixed(digits)}`;
}

export function isNonCollinear(points, eps = COLLINEAR_EPS) {
  if (!Array.isArray(points) || points.length < 3) return false;
  const origin = points[0];
  for (let i = 1; i < points.length; i += 1) {
    for (let j = i + 1; j < points.length; j += 1) {
      const area = Math.abs(cross(subtract(points[i], origin), subtract(points[j], origin)));
      if (area > eps) return true;
    }
  }
  return false;
}

/**
 * Build the affine frame fixed by three physical correspondences.
 * The physical points are origin, positive horizontal end and positive
 * vertical end. Pixel points are the selected finite candidates.
 */
export function affineFrame(physical, pixel) {
  const [po, ph, pv] = physical.map(toPoint);
  const [qo, qh, qv] = pixel.map(toPoint);
  if (!po || !ph || !pv || !qo || !qh || !qv) return null;

  const p1 = subtract(ph, po);
  const p2 = subtract(pv, po);
  const q1 = subtract(qh, qo);
  const q2 = subtract(qv, qo);
  const physicalDet = cross(p1, p2);
  const pixelDet = cross(q1, q2);
  if (Math.abs(physicalDet) <= GEOM_EPS || Math.abs(pixelDet) <= GEOM_EPS) return null;

  const map = (p) => {
    const d = subtract(toPoint(p), po);
    const alpha = (p2[1] * d[0] - p2[0] * d[1]) / physicalDet;
    const beta = (-p1[1] * d[0] + p1[0] * d[1]) / physicalDet;
    return [
      qo[0] + alpha * q1[0] + beta * q2[0],
      qo[1] + alpha * q1[1] + beta * q2[1]
    ];
  };

  const inverse = (p) => {
    const d = subtract(toPoint(p), qo);
    const alpha = (q2[1] * d[0] - q2[0] * d[1]) / pixelDet;
    const beta = (-q1[1] * d[0] + q1[0] * d[1]) / pixelDet;
    return [
      po[0] + alpha * p1[0] + beta * p2[0],
      po[1] + alpha * p1[1] + beta * p2[1]
    ];
  };

  return {
    model: 'affine-axis-frame',
    physical: [po, ph, pv],
    pixel: [qo, qh, qv],
    physicalVectors: [p1, p2],
    pixelVectors: [q1, q2],
    physicalDet,
    pixelDet,
    determinant: pixelDet / physicalDet,
    map,
    inverse
  };
}

export function edgeFrame(a, b) {
  const start = toPoint(a);
  const end = toPoint(b);
  if (!start || !end) throw new Error('斜齿边端点坐标无效');
  const size = distance(start, end);
  if (!(size > GEOM_EPS)) throw new Error('斜齿边长度须大于零');
  const unit = scalePoint(subtract(end, start), 1 / size);
  return {
    a: start,
    b: end,
    size,
    unit,
    normal: [-unit[1], unit[0]],
    at(t, normalOffset = 0) {
      return [
        start[0] + unit[0] * t + this.normal[0] * normalOffset,
        start[1] + unit[1] * t + this.normal[1] * normalOffset
      ];
    }
  };
}

export function pointInRect(p, rect) {
  const x = Number(rect.x ?? rect.left ?? rect[0]);
  const y = Number(rect.y ?? rect.top ?? rect[1]);
  const width = Number(rect.width ?? rect.w ?? rect[2]);
  const height = Number(rect.height ?? rect.h ?? rect[3]);
  return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(width) && Number.isFinite(height) &&
    p[0] >= x - GEOM_EPS && p[0] <= x + width + GEOM_EPS &&
    p[1] >= y - GEOM_EPS && p[1] <= y + height + GEOM_EPS;
}

export function pointInCircle(p, circle) {
  const c = toPoint(circle.center ?? circle.point ?? [circle.x, circle.y]);
  const radius = Number(circle.radius ?? circle.r ?? circle.tolerance ?? 0);
  return Boolean(c) && radius >= -GEOM_EPS && distance(p, c) <= radius + GEOM_EPS;
}

export function pointInPolygon(p, polygon) {
  const points = Array.isArray(polygon) ? polygon : polygon.points;
  if (!Array.isArray(points) || points.length < 3) return false;
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = toPoint(points[j]);
    const b = toPoint(points[i]);
    if (!a || !b) return false;
    const intersects = ((a[1] > p[1]) !== (b[1] > p[1])) &&
      (p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1] || GEOM_EPS) + a[0]);
    if (intersects) inside = !inside;
  }
  return inside;
}

export function pointInRegion(p, region) {
  if (!region || typeof region !== 'object') return false;
  const type = String(region.type ?? region.kind ?? 'rect').toLowerCase();
  if (type === 'circle') return pointInCircle(p, region);
  if (type === 'polygon') return pointInPolygon(p, region);
  if (type === 'rect' || type === 'box' || type === 'bounds') return pointInRect(p, region);
  if (Array.isArray(region)) return pointInRect(p, region);
  return false;
}

export function regionBBox(region) {
  if (!region) return null;
  const type = String(region.type ?? region.kind ?? 'rect').toLowerCase();
  if (type === 'circle') {
    const c = toPoint(region.center ?? region.point ?? [region.x, region.y]);
    const r = Number(region.radius ?? region.r ?? 0);
    return c ? {x: c[0] - r, y: c[1] - r, width: r * 2, height: r * 2} : null;
  }
  if (type === 'polygon' || Array.isArray(region)) {
    const points = type === 'polygon' ? region.points : region;
    const pts = (points ?? []).map(toPoint).filter(Boolean);
    if (!pts.length) return null;
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    return {x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys)};
  }
  const x = Number(region.x ?? region.left ?? region[0]);
  const y = Number(region.y ?? region.top ?? region[1]);
  const width = Number(region.width ?? region.w ?? region[2]);
  const height = Number(region.height ?? region.h ?? region[3]);
  return [x, y, width, height].every(Number.isFinite) ? {x, y, width, height} : null;
}

export function clampBBoxToImage(bbox, image, padding = 1) {
  if (!bbox) return null;
  const x0 = Math.max(0, Math.floor(bbox.x - padding));
  const y0 = Math.max(0, Math.floor(bbox.y - padding));
  const x1 = Math.min(image.width - 1, Math.ceil(bbox.x + bbox.width + padding));
  const y1 = Math.min(image.height - 1, Math.ceil(bbox.y + bbox.height + padding));
  if (x1 < x0 || y1 < y0) return null;
  return {x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1};
}

export function extractCrop(image, bbox) {
  const box = clampBBoxToImage(bbox, image, 1);
  if (!box) return null;
  const gray = [];
  for (let y = box.y; y < box.y + box.height; y += 1) {
    for (let x = box.x; x < box.x + box.width; x += 1) gray.push(image.gray[y * image.width + x]);
  }
  return {...box, gray};
}
