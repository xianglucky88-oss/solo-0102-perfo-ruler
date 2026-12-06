// 复扫登记：每组三个同名点。前两点定实体位置与方向，第三点仅核验。
// 帧约定：first=首扫（基准毫米坐标），second=复扫（旋转后毫米坐标）。

import {
  angleBetween,
  distance,
  rigidTransform,
  rotate,
  unit,
} from './geometry.js';

function asPoint(value, label) {
  if (!Array.isArray(value) || value.length !== 2 ||
      !Number.isFinite(value[0]) || !Number.isFinite(value[1])) {
    throw new Error(`${label} 须是两个有限毫米坐标`);
  }
  return [value[0], value[1]];
}

// 评价一组登记，返回结构化结论，绝不抛错，由调用方决定是否采用。
export function evaluateRegistration(group, images, tolerances) {
  const issues = [];
  if (!group || !Array.isArray(group.points) || group.points.length !== 3) {
    return { ok: false, issues: ['登记组须含恰好三个同名点'], group: group ?? null };
  }
  const firstPts = [];
  const secondPts = [];
  group.points.forEach((pair, i) => {
    if (!pair || !pair.first || !pair.second) {
      issues.push(`第 ${i + 1} 个同名点缺少首扫或复扫坐标`);
      return;
    }
    firstPts.push(asPoint(pair.first, `第 ${i + 1} 个首扫登记点`));
    secondPts.push(asPoint(pair.second, `第 ${i + 1} 个复扫登记点`));
  });
  if (issues.length) return { ok: false, issues, group };

  // 毫米尺度一致：两个定位点在各自毫米坐标系下的间距必须相等。
  const spanFirst = distance(firstPts[0], firstPts[1]);
  const spanSecond = distance(secondPts[0], secondPts[1]);
  const scaleMismatch = Math.abs(spanFirst - spanSecond);
  if (scaleMismatch > tolerances.registrationMm) {
    issues.push(`两图毫米尺度不一致：定位点间距差 ${scaleMismatch.toFixed(3)} mm`);
  }

  let transform = null;
  try {
    transform = rigidTransform(firstPts.slice(0, 2), secondPts.slice(0, 2));
  } catch (error) {
    return { ok: false, issues: [...issues, error.message], group };
  }

  // 第三点核验：变换后的复扫第三点须与首扫第三点重合。
  const checkMapped = transform.apply(secondPts[2]);
  const checkResidual = distance(checkMapped, firstPts[2]);
  if (checkResidual > tolerances.registrationMm) {
    issues.push(`第三登记点核验残差 ${checkResidual.toFixed(3)} mm 超门限`);
  }

  // 毫米尺度下方向一致：各图给出的实体边方向，经登记旋回首扫帧后须同向。
  const directionChecks = checkDirections(images, transform.theta, tolerances.angleRad);
  directionChecks.forEach((item) => {
    if (!item.ok) issues.push(item.reason);
  });

  return {
    ok: issues.length === 0,
    issues,
    group,
    theta: transform.theta,
    translation: transform.translation,
    checkResidual,
    scaleMismatch,
    directionChecks,
    apply: transform.apply.bind(transform),
  };
}

function checkDirections(images, theta, angleTol) {
  const first = images.find((item) => item.role === 'first');
  const second = images.find((item) => item.role === 'second');
  if (!first?.edgeDirection || !second?.edgeDirection) {
    return [{ ok: false, reason: '两图均须给出毫米坐标下的实体边方向' }];
  }
  const firstDir = unit(first.edgeDirection);
  const secondDirMapped = rotate(unit(second.edgeDirection), theta);
  const phi = angleBetween(firstDir, secondDirMapped);
  return [{
    ok: Math.abs(phi) <= angleTol,
    angleRad: phi,
    reason: Math.abs(phi) <= angleTol
      ? undefined
      : `两图毫米尺度方向差 ${phi.toFixed(4)} rad 超门限`,
  }];
}
