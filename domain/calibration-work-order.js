import {enumerateCalibrations} from './calibration-evidence.js';
import {readCalibratedEdge} from './calibration-reading.js';
import {aggregateDecision} from './calibration-decision.js';
import {analyze as analyzeLegacy} from './engine.js';
import {toPoint} from './calibration-geometry.js';

export const CALIBRATION_SCHEMA = 'calibration-work-order-analysis/1';

export function normalizeImage(order) {
  const width = Number(order.width);
  const height = Number(order.height);
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new Error('工单须给出正整数 width 与 height');
  }
  if (!Array.isArray(order.gray) || order.gray.length !== width * height) {
    throw new Error(`灰度样本长度须为 ${width * height}，实际为 ${Array.isArray(order.gray) ? order.gray.length : '非数组'}`);
  }
  const gray = Uint8Array.from(order.gray, value => {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0 || n > 255) throw new Error('灰度值须在 0 至 255 之间');
    return Math.round(n);
  });
  return {id: String(order.imageId ?? order.imageRef?.id ?? order.id ?? 'original-scan'), width, height, gray};
}

export function isLegacyScanOrder(order = {}) {
  return order.version === 1 &&
    Array.isArray(order.gray) &&
    Array.isArray(order.corners) &&
    order.corners.length === 4 &&
    Boolean(order.scale && (order.scale.from ?? order.scale.to));
}

function normalizeEdgeInput(order) {
  const edge = order.edge ?? order.slantedEdge ?? order.toothEdge ?? order.readingEdge;
  if (!edge) throw new Error('工单缺少同一条斜齿边 edge 定义');
  const physical = edge.physical ?? edge.entity ?? edge.world;
  if (physical && (physical.from || physical.to || physical.a || physical.b)) {
    return {
      id: edge.id ?? 'slanted-edge',
      a: physical.from ?? physical.a ?? physical.start,
      b: physical.to ?? physical.b ?? physical.end
    };
  }
  if (edge.a && edge.b) return edge;
  if (edge.from && edge.to) return edge;
  throw new Error('斜齿边须给出实体端点 physical.from/physical.to 或 a/b');
}

function jsonSafe(value) {
  return JSON.parse(JSON.stringify(value, (_key, item) => {
    if (item instanceof Uint8Array) return Array.from(item);
    if (typeof item === 'function') return undefined;
    return item;
  }));
}

export function analyzeCalibrationWorkOrder(order = {}) {
  if (isLegacyScanOrder(order)) {
    const legacy = analyzeLegacy(order);
    const top = legacy.readings[0];
    return {
      schema: 'legacy-stamp-scan-analysis/1',
      mode: 'single-ruler-proportional',
      image: legacy.image,
      legacy,
      decision: {
        status: 'legacy-single-ruler',
        definiteTotal: true,
        metric: 'holesPer20mm',
        value: top?.gauge ?? null,
        actualHoleCount: top?.holes?.length ?? null,
        calibration: legacy.scale,
        message: '只有单尺的旧扫描件沿用原四边流程，按尺标等比换算孔距与每 20 mm 孔数。'
      },
      traceability: {
        imageId: legacy.image ? `scan-${legacy.image.width}x${legacy.image.height}` : 'original-scan',
        note: '旧流程结果中的 holes.position 与 edge 坐标均为原图像素坐标。'
      }
    };
  }

  const image = normalizeImage(order);
  const edgeInput = normalizeEdgeInput(order);
  const evidence = enumerateCalibrations(order, image);
  const readings = evidence.calibrations.map(calibration =>
    readCalibratedEdge({image, frame: calibration.frame, edgeInput, order, calibrationId: calibration.id})
  );
  const decision = aggregateDecision({evidence, readings, order});

  return {
    schema: CALIBRATION_SCHEMA,
    mode: 'multi-evidence-calibration',
    image,
    edge: {
      id: edgeInput.id ?? order.edge?.id ?? 'slanted-edge',
      input: edgeInput
    },
    evidence: {
      comboCount: evidence.comboCount,
      validCount: evidence.validCount,
      missing: evidence.missing,
      rejectionCounts: evidence.rejectionCounts,
      rejectedExamples: evidence.rejected,
      conflicts: evidence.conflicts,
      calibrations: evidence.calibrations.map(cal => cal.summary)
    },
    readings,
    decision,
    traceability: {
      imageId: image.id,
      imageSize: {width: image.width, height: image.height},
      coordinateMapping: '工单实体坐标经每条候选标定映射到原图像素中心；每个孔和遮挡段都带 centerPixel/nearestPixel/sourceRef。',
      originalImagePreserved: decision.status === 'no_calibration' || decision.status === 'indeterminate_unreadable'
    }
  };
}

export function exportCalibrationReport(result) {
  return jsonSafe(result);
}

export function parseWorkOrderJson(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new Error(`工单 JSON 解析失败：${error.message}`);
  }
  return analyzeCalibrationWorkOrder(value);
}

export {toPoint};
