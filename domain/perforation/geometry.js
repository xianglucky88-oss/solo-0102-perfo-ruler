// 双扫齿孔直径：纯几何工具（向量、截线、刚性变换、圆拟合与圆壁偏差）。
// 所有坐标均为毫米。角度一律用弧度，方向向量不要求单位化，内部按需归一化。

export const EPS = 1e-9;

export function add(a, b) {
  return [a[0] + b[0], a[1] + b[1]];
}
export function sub(a, b) {
  return [a[0] - b[0], a[1] - b[1]];
}
export function scale(a, k) {
  return [a[0] * k, a[1] * k];
}
export function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1];
}
export function cross(a, b) {
  return a[0] * b[1] - a[1] * b[0];
}
export function norm(a) {
  return Math.hypot(a[0], a[1]);
}
export function unit(a) {
  const n = norm(a);
  if (n < EPS) throw new Error('零向量不能归一化');
  return [a[0] / n, a[1] / n];
}
export function distance(a, b) {
  return norm(sub(a, b));
}

// 点 p 绕原点旋转 theta。
export function rotate(p, theta) {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
}

// 截线：anchor 为线上一点，dir 为方向（无需单位化）。
export function lineDirection(line) {
  return unit(line.dir);
}
// 截线的左侧法向（dir 逆时针转 90°）。
export function leftNormal(line) {
  const d = lineDirection(line);
  return [-d[1], d[0]];
}
// 点到截线的有号横向距离：dir 左侧为正，右侧为负。
export function signedLateral(p, line) {
  return dot(sub(p, line.anchor), leftNormal(line));
}
// 点到截线的垂直距离（绝对值）。
export function lineDistance(p, line) {
  return Math.abs(signedLateral(p, line));
}

// 由两个对应点对求旋转角：使 first 帧中的向量 a1->a2 与 second 帧 b1->b2 同向。
export function angleBetween(directionInFirst, directionInSecond) {
  const a = unit(directionInFirst);
  const b = unit(directionInSecond);
  let phi = Math.atan2(cross(a, b), dot(a, b));
  // 归一到 (-pi, pi]。
  while (phi <= -Math.PI) phi += 2 * Math.PI;
  while (phi > Math.PI) phi -= 2 * Math.PI;
  return phi;
}

// 无向方位差：second 向量相对 first 向量的实际旋转角，归一到 [0, 2pi)。
// 刚性登记需要物理旋转量（含整周方向），不能用有向夹角。
export function orientationAngle(directionInFirst, directionInSecond) {
  const a = unit(directionInFirst);
  const b = unit(directionInSecond);
  let phi = Math.atan2(cross(a, b), dot(a, b));
  if (phi < 0) phi += 2 * Math.PI;
  return phi;
}

// 复扫毫米坐标 -> 首扫毫米坐标的刚性变换（仅旋转加平移，不含缩放）。
// firstPoints/secondPoints 为两个同名登记点，先定实体位置方向。
export function rigidTransform(firstPoints, secondPoints) {
  if (firstPoints.length !== 2 || secondPoints.length !== 2) {
    throw new Error('刚性登记需要恰好两个定位点');
  }
  const a1 = firstPoints[0];
  const a2 = firstPoints[1];
  const b1 = secondPoints[0];
  const b2 = secondPoints[1];
  if (distance(a1, a2) < EPS || distance(b1, b2) < EPS) {
    throw new Error('登记定位点重合，无法定方向');
  }
  // second 帧相对 first 帧的物理旋转方位角为 phi（second_dir = R(phi) first_dir），
  // 而登记变换是逆映射 first = R(theta) second，故 theta = -phi。
  const phi = orientationAngle(sub(a2, a1), sub(b2, b1));
  const theta = -phi;
  // p_first = R(theta) p_second + t，由第一对点解 t。
  const t = sub(a1, rotate(b1, theta));
  return {
    theta,
    translation: t,
    apply(p) {
      return add(rotate(p, theta), t);
    },
  };
}

// 两点弦的中垂线候选圆心：半径 r，返回零到两个候选。
export function chordCenters(p, q, r) {
  const half = distance(p, q) / 2;
  if (half > r + EPS) return [];
  const mid = scale(add(p, q), 0.5);
  const dir = unit(sub(q, p));
  const normal = [-dir[1], dir[0]];
  const h = Math.sqrt(Math.max(0, r * r - half * half));
  if (h < EPS) return [mid];
  return [add(mid, scale(normal, h)), add(mid, scale(normal, -h))];
}

// 固定半径 r 的代数圆心：方程 |p-c|^2 = r^2 展开为
// 2 p·c = |p|^2 + |c|^2 - r^2。固定 r 时用减法消去 |c|^2：
// 以第一个点为基准，对其余点建立关于 c 的线性方程并最小二乘求解。
export function fitCircleFixedRadius(points, r) {
  if (points.length < 2) return null;
  const p0 = points[0];
  let a11 = 0;
  let a12 = 0;
  let a22 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 1; i < points.length; i += 1) {
    const p = points[i];
    const dx = 2 * (p[0] - p0[0]);
    const dy = 2 * (p[1] - p0[1]);
    const rhs = p[0] * p[0] + p[1] * p[1] - p0[0] * p0[0] - p0[1] * p0[1];
    a11 += dx * dx;
    a12 += dx * dy;
    a22 += dy * dy;
    b1 += dx * rhs;
    b2 += dy * rhs;
  }
  const det = a11 * a22 - a12 * a12;
  if (Math.abs(det) < EPS) {
    // 退化（点共线等）：回退到质心。
    return centroid(points);
  }
  // 未知数 c 为绝对圆心，直接求解。
  const cx = (a22 * b1 - a12 * b2) / det;
  const cy = (a11 * b2 - a12 * b1) / det;
  return [cx, cy];
}

export function centroid(points) {
  const sum = points.reduce((acc, p) => add(acc, p), [0, 0]);
  return scale(sum, 1 / points.length);
}

// 点相对候选圆的径向偏差：| |p-c| - r |。
export function radialDeviation(p, center, r) {
  return Math.abs(distance(p, center) - r);
}

// 圆壁半平面：圆心须在弦端的朝孔内一侧，即 (center - point)·inwardNormal >= 0。
// 与截线方向无关，单侧可见时只约束该侧（返回有号量，>= 0 即合法）。
export function sideHalfPlane(center, line, side, point) {
  const n = inwardNormal(line, side);
  return (center[0] - point[0]) * n[0] + (center[1] - point[1]) * n[1];
}

// 朝孔内的单位法向：
// 截线左法向为 n。left 壁是位于截线左法向一侧的孔壁，孔内在其反面，即 -n；
// right 壁位于右法向一侧，孔内朝 +n。
export function inwardNormal(line, side) {
  const n = leftNormal(line);
  return side === 'left' ? [-n[0], -n[1]] : n;
}
