// 双扫齿孔直径引擎：
// 首扫 + 旋转复扫，经同名登记统一到首扫毫米帧，用目录候选直径逐一过圆壁证据。
// 唯一能同时解释两图所有合格实见弦端的直径才报单值；否则逐径附两图证据与登记。

import { requireValue } from '../../core/validation.js';
import { centroid, chordCenters } from './geometry.js';
import { evaluateRegistration } from './registration.js';
import {
  buildLines,
  distinctQualifiedDepths,
  evaluateCircle,
  fitAndCheck,
  prepareObservations,
} from './observations.js';

const POLARITIES = new Set(['bright-on-dark', 'dark-on-bright']);

function finiteNumber(value, label) {
  requireValue(Number.isFinite(value), `${label}须为有限数`);
  return value;
}

function point(value, label) {
  requireValue(Array.isArray(value) && value.length === 2 &&
    Number.isFinite(value[0]) && Number.isFinite(value[1]), `${label}须为两点毫米坐标`);
  return [value[0], value[1]];
}

function validateImage(image) {
  requireValue(image && typeof image.id === 'string' && image.id.length > 0, '图像缺少 id');
  requireValue(['first', 'second'].includes(image.role), `图像 ${image.id} 的 role 无效`);
  finiteNumber(image.scaleBar?.from, `${image.id} 尺标 from`);
  finiteNumber(image.scaleBar?.to, `${image.id} 尺标 to`);
  finiteNumber(image.scaleBar?.mm, `${image.id} 尺标 mm`);
  requireValue(image.scaleBar.to > image.scaleBar.from, `${image.id} 尺标长度无效`);
  requireValue(image.scaleBar.mm > 0, `${image.id} 尺标毫米须为正`);
  requireValue(Number.isFinite(image.occlusion?.fraction) &&
    image.occlusion.fraction >= 0 && image.occlusion.fraction <= 1,
    `${image.id} 遮挡比例须在 0 至 1 之间`);
  point(image.edgeDirection, `${image.id} 实体边方向`);
  finiteNumber(image.bandWidthMm, `${image.id} 取样带宽`);
  requireValue(image.bandWidthMm > 0, `${image.id} 取样带宽须为正`);
  finiteNumber(image.grayThreshold, `${image.id} 灰度门限`);
  requireValue(POLARITIES.has(image.polarity), `${image.id} 极性无效`);
  requireValue(Array.isArray(image.scanLines) && image.scanLines.length > 0,
    `${image.id} 至少需要一条截线`);
  image.scanLines.forEach((line, i) => {
    point(line.anchor, `${image.id} 截线 ${i} 锚点`);
    point(line.dir, `${image.id} 截线 ${i} 方向`);
    requireValue(Math.hypot(line.dir[0], line.dir[1]) > 0, `${image.id} 截线 ${i} 方向为零向量`);
    finiteNumber(line.depth, `${image.id} 截线 ${i} 深度`);
  });
  requireValue(Array.isArray(image.observations), `${image.id} 缺少观测数组`);
  image.observations.forEach((obs, i) => {
    point(obs.point, `${image.id} 观测 ${i} 坐标`);
    requireValue(['left', 'right'].includes(obs.side), `${image.id} 观测 ${i} 侧壁无效`);
    finiteNumber(obs.depth, `${image.id} 观测 ${i} 深度`);
    requireValue(Number.isInteger(obs.lineIndex), `${image.id} 观测 ${i} 截线索引须为整数`);
  });
}

function defaultTolerances(input) {
  const t = input.tolerances ?? {};
  return {
    wallMm: finiteNumber(t.wallMm ?? 2.0, '圆壁横向容差 wallMm'),
    lineMm: finiteNumber(t.lineMm ?? 0.25, '截线归属容差 lineMm'),
    registrationMm: finiteNumber(t.registrationMm ?? 1.0, '登记容差 registrationMm'),
    angleRad: finiteNumber(t.angleRad ?? 0.05, '方向容差 angleRad'),
    diameterMm: finiteNumber(t.diameterMm ?? 0.05, '目录直径归并容差 diameterMm'),
  };
}

// 首扫自身（无登记回退）的圆心候选：取首扫第一条双侧弦，按每个候选半径生成。
function firstScanCenters(observations, r) {
  const byLine = new Map();
  observations.forEach((ev) => {
    if (!ev.eligible) return;
    if (!byLine.has(ev.lineIndex)) byLine.set(ev.lineIndex, []);
    byLine.get(ev.lineIndex).push(ev);
  });
  for (const group of byLine.values()) {
    const left = group.find((ev) => ev.side === 'left');
    const right = group.find((ev) => ev.side === 'right');
    if (left && right) {
      const centers = chordCenters(left.point, right.point, r);
      if (centers.length) return centers;
    }
  }
  const qualified = observations.filter((ev) => ev.eligible).map((ev) => ev.point);
  return qualified.length ? [centroid(qualified)] : [];
}

export function analyzePerforation(input) {
  requireValue(input && input.version === 1, '素材版本须为 1');
  const tolerances = defaultTolerances(input);
  const images = input.images ?? [];
  requireValue(images.length === 2, '须提供首扫与复扫两张图');
  const first = images.find((image) => image.role === 'first');
  const second = images.find((image) => image.role === 'second');
  requireValue(first && second, '两图 role 须分别为 first 与 second');
  images.forEach(validateImage);

  // 尺标毫米尺度一致性：两图自报的单位长度相对差须小于 2%（几何复核在登记处再做）。
  const pixelsPerMm = images.map((image) =>
    (image.scaleBar.to - image.scaleBar.from) / image.scaleBar.mm);
  const scaleConsistent =
    Math.abs(pixelsPerMm[0] - pixelsPerMm[1]) / Math.max(...pixelsPerMm) < 0.02;

  const catalog = (input.catalogDiameters ?? []).filter(Number.isFinite);
  requireValue(catalog.length > 0, '须给出至少一个目录直径候选');

  // 登记评估：可有多组三个同名登记点。
  const registrationResults = (input.registrations ?? []).map((group) =>
    evaluateRegistration(group, images, tolerances));
  const qualifiedRegistrations = registrationResults.filter((r) => r.ok);

  const report = {
    version: 1,
    tolerances,
    images: images.map((image) => ({
      id: image.id,
      role: image.role,
      scaleBar: image.scaleBar,
      pixelsPerMm: (image.scaleBar.to - image.scaleBar.from) / image.scaleBar.mm,
      occlusion: image.occlusion,
      edgeDirection: image.edgeDirection,
      bandWidthMm: image.bandWidthMm,
      grayThreshold: image.grayThreshold,
      polarity: image.polarity,
      holeLocation: image.holeLocation ?? null,
    })),
    scaleConsistent,
    registrations: registrationResults.map((r) => ({
      ok: r.ok,
      issues: r.issues,
      theta: r.theta ?? null,
      translation: r.translation ?? null,
      checkResidual: r.checkResidual ?? null,
      scaleMismatch: r.scaleMismatch ?? null,
      directionChecks: r.directionChecks ?? [],
      group: r.group,
    })),
    pitchChain: input.pitchChain ?? null,
    pitchChainModified: false,
    candidates: [],
    result: null,
    notes: [],
  };

  // 无合格登记：保留首扫，注明原因，复扫不参与几何。
  if (qualifiedRegistrations.length === 0) {
    const built = buildLines(images, null);
    const firstOnly = prepareObservations(first, built.firstLines, (p) => p, tolerances);
    const depths = distinctQualifiedDepths(firstOnly);
    const depthOk = depths.length >= 3;
    const candidates = catalog.map((diameter) => {
      const r = diameter / 2;
      const centers = firstScanCenters(firstOnly, r);
      const variants = centers.map((center) => evaluateCircle(center, r, firstOnly, tolerances));
      const best = variants.sort((a, b) => a.maxDeviation - b.maxDeviation)[0]
        ?? { ok: false, diameter, reason: '无可用圆心' };
      return { diameter, ...best, registration: null };
    });
    report.observations = firstOnly;
    report.depths = depths;
    report.candidates = candidates;
    report.notes.push('无合格登记：保留首扫证据，复扫不参与直径判定。');
    if (!depthOk) report.notes.push(`合格实体深度仅 ${depths.length} 处（要求至少 3 处）。`);
    report.result = {
      mode: 'first-scan-only',
      uniqueDiameter: null,
      reason: 'no-qualified-registration',
    };
    return finalize(report);
  }

  // 逐组合格登记分别检验；同一登记及同一圆心须解释两图所有实见弦端。
  // 登记组可用 secondReadings 给出该登记下复扫局部帧的弦端读数（多组登记各自取证）。
  const perRegistration = qualifiedRegistrations.map((registration) => {
    const override = registration.group?.secondReadings ?? null;
    const built = buildLines(images, registration, override);
    const firstObservations = prepareObservations(first, built.firstLines, (p) => p, tolerances);
    const effectiveSecond = override
      ? { ...second, observations: override }
      : second;
    const secondObservations = prepareObservations(effectiveSecond, built.secondLines,
      registration.apply, tolerances);
    const all = [...firstObservations, ...secondObservations];
    const depths = distinctQualifiedDepths(all);

    const candidates = catalog.map((diameter) => {
      const checked = fitAndCheck(diameter, all, tolerances);
      return {
        ...checked,
        diameter,
        registration: summarizeRegistration(registration),
      };
    });
    return { registration, observations: all, depths, candidates };
  });

  report.observations = perRegistration.flatMap((item) => item.observations);
  report.depths = [...new Set(perRegistration.flatMap((item) => item.depths))]
    .sort((a, b) => a - b);
  report.candidates = perRegistration.flatMap((item) => item.candidates);

  const passing = report.candidates.filter((candidate) => candidate.ok);
  // 目录直径归并（同一物理直径可能重复列出）。
  const uniqueDiameters = [...new Set(passing.map((candidate) =>
    nearestCatalog(candidate.diameter, catalog, tolerances.diameterMm)))];

  const depthOk = report.depths.length >= 3;
  if (!depthOk) {
    report.notes.push(`合格实体深度仅 ${report.depths.length} 处（要求至少 3 处）。`);
  }

  if (passing.length > 0 && uniqueDiameters.length === 1 && depthOk) {
    const winner = passing.find((candidate) =>
      nearestCatalog(candidate.diameter, catalog, tolerances.diameterMm) === uniqueDiameters[0]);
    report.result = {
      mode: 'unique',
      uniqueDiameter: uniqueDiameters[0],
      center: winner.center,
      radius: winner.radius,
      reason: 'single-diameter-explains-both-scans',
    };
  } else if (passing.length > 0) {
    // 登记成立却弧壁互斥：存在多于一个可存活目录直径（可能来自不同登记组）。
    const conflict = uniqueDiameters.length > 1;
    report.result = {
      mode: conflict ? 'arc-conflict' : 'ambiguous',
      uniqueDiameter: null,
      passingDiameters: uniqueDiameters,
      reason: conflict
        ? 'registration-valid-but-arc-walls-conflict'
        : 'multiple-diameters-survive',
    };
    if (conflict) {
      report.notes.push('登记成立但弧壁互斥：保留原节距链，不改动节距证据。');
      report.conflicts = locateConflicts(perRegistration);
    }
  } else {
    report.result = {
      mode: 'arc-conflict',
      uniqueDiameter: null,
      passingDiameters: [],
      reason: 'registration-valid-but-no-diameter-fits',
    };
    report.notes.push('合格登记存在，但没有任何目录直径能同时满足两图弧壁，指出冲突物证。');
    report.conflicts = locateConflicts(perRegistration);
  }
  return finalize(report);
}

function summarizeRegistration(registration) {
  return {
    id: registration.group?.id ?? null,
    theta: registration.theta,
    translation: registration.translation,
    checkResidual: registration.checkResidual,
  };
}

function nearestCatalog(value, catalog, tol) {
  const hit = catalog.find((d) => Math.abs(d - value) <= tol);
  return hit ?? value;
}

function locateConflicts(perRegistration) {
  // 为每组登记定位最背离圆壁的原图物证（图像、截线、局部坐标）。
  return perRegistration.map((item) => {
    const worst = [];
    item.candidates.forEach((candidate) => {
      if (!candidate.checked) return;
      candidate.checked.forEach((c) => {
        if (c.skipped) return;
        worst.push({
          diameter: candidate.diameter,
          pass: c.pass,
          deviation: c.deviation,
          imageId: c.evidence.imageId,
          lineIndex: c.evidence.lineIndex,
          localPoint: c.evidence.localPoint,
          side: c.evidence.side,
          depth: c.evidence.depth,
          source: c.evidence.source,
        });
      });
    });
    worst.sort((a, b) => (b.deviation ?? 0) - (a.deviation ?? 0));
    return {
      registration: summarizeRegistration(item.registration),
      depths: item.depths,
      worstEvidence: worst.slice(0, 6),
    };
  });
}

function finalize(report) {
  // 圆心可在原齿边外：不做任何边界裁剪，仅保留显式标记。
  report.centerMayLieOutsideEdge = true;
  return report;
}
