// 沿实体边坐标与无效段投影。

const EPS = 1e-9;

export function pointXY(p) {
  if (Array.isArray(p)) return { x: Number(p[0]), y: Number(p[1]) };
  return { x: Number(p.x ?? p[0]), y: Number(p.y ?? p[1]) };
}

export function makeEdgeMapper(edgeInput = {}) {
  const edge = edgeInput ?? {};
  let origin = Number(edge.origin ?? edge.offset ?? 0);
  let axis = edge.axis ?? 'x';
  let ux = 1;
  let uy = 0;

  const a = edge.a ?? edge.from ?? edge.start ?? (edge.points ? edge.points[0] : null);
  const b = edge.b ?? edge.to ?? edge.end ?? (edge.points ? edge.points[1] : null);
  if (edge.unit && Array.isArray(edge.unit)) {
    ux = Number(edge.unit[0]); uy = Number(edge.unit[1]);
  } else if (a && b) {
    const pa = pointXY(a), pb = pointXY(b);
    const dx = pb.x - pa.x, dy = pb.y - pa.y;
    const size = Math.hypot(dx, dy) || 1;
    ux = dx / size; uy = dy / size;
    origin = 0; // 投影公式直接使用相对于 a 的向量
    return {
      axis: 'edge',
      originPoint: pa,
      unit: [ux, uy],
      length: size,
      map(p) {
        const q = pointXY(p);
        return (q.x - pa.x) * ux + (q.y - pa.y) * uy;
      },
      mapRawRelative(p) {
        const q = pointXY(p);
        return (q.x - pa.x) * ux + (q.y - pa.y) * uy;
      }
    };
  } else if (edge.direction && Array.isArray(edge.direction)) {
    const d = pointXY({ x: edge.direction[0], y: edge.direction[1] });
    const size = Math.hypot(d.x, d.y) || 1;
    ux = d.x / size; uy = d.y / size;
  }

  if (axis === 'y') return { axis: 'y', origin, unit: [0, 1], length: Infinity, map: p => Number(pointXY(p).y) + origin };
  return { axis: 'x', origin, unit: [1, 0], length: Infinity, map: p => Number(pointXY(p).x) + origin };
}

export function rectCorners(region) {
  if (Array.isArray(region) && region.length === 4 && region.every(v => typeof v === 'number' || Number.isFinite(Number(v)))) {
    const [x, y, w, h] = region.map(Number);
    return [{ x, y }, { x: x + w, y }, { x, y: y + h }, { x: x + w, y: y + h }];
  }
  const x = Number(region.x ?? region.left ?? 0);
  const y = Number(region.y ?? region.top ?? 0);
  const w = Number(region.width ?? region.w ?? 0);
  const h = Number(region.height ?? region.h ?? 0);
  return [{ x, y }, { x: x + w, y }, { x, y: y + h }, { x: x + w, y: y + h }];
}

export function projectRegion(region, mapper) {
  if (region && typeof region === 'object' && (region.from !== undefined || region.start !== undefined || region.s0 !== undefined)) {
    return [Number(region.from ?? region.start ?? region.s0), Number(region.to ?? region.end ?? region.s1 ?? region.from)];
  }
  if (Array.isArray(region) && region.length === 2 && region.every(v => typeof v === 'number' || Number.isFinite(Number(v)))) {
    return [Math.min(Number(region[0]), Number(region[1])), Math.max(Number(region[0]), Number(region[1]))];
  }
  const corners = region?.points ? region.points.map(pointXY) : rectCorners(region);
  const ss = corners.map(p => mapper.map(p));
  return [Math.min(...ss), Math.max(...ss)];
}

export function mergeIntervals(intervals, eps = EPS) {
  const clean = intervals
    .map(([a, b]) => [Math.min(Number(a), Number(b)), Math.max(Number(a), Number(b))])
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b - a >= -eps)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [];
  for (const [a, b] of clean) {
    const last = merged[merged.length - 1];
    if (!last || a > last[1] + eps) merged.push([a, b]);
    else last[1] = Math.max(last[1], b);
  }
  return merged;
}

export function intervalsOverlap(a0, a1, b0, b1, eps = EPS) {
  return Math.min(a1, b1) - Math.max(a0, b0) > eps;
}

export function intervalOverlapLength(a0, a1, b0, b1, eps = EPS) {
  return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0) + eps);
}

export function shapeCentroid(shape, mapper) {
  let area = 0;
  let mx = 0, my = 0;
  for (const row of shape.rows) {
    const width = row.b - row.a + (shape.widthMode === 'cells' ? 1 : 0);
    const cx = (row.a + row.b) / 2;
    area += width;
    mx += cx * width;
    my += row.y * width;
  }
  const x = mx / area;
  const y = my / area;
  return { x, y, s: mapper.map({ x, y }), area };
}
