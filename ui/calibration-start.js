import {byId, node} from './document.js';
import {showTable} from './table.js';
import {showDownloads} from './actions.js';
import {analyzeCalibrationWorkOrder, exportCalibrationReport} from '../domain/calibration-work-order.js';
import {enumerateCalibrations} from '../domain/calibration-evidence.js';
import {regionBBox} from '../domain/calibration-geometry.js';
import {
  createUniqueWorkOrder,
  createRangeWorkOrder,
  createLegacyWorkOrder
} from '../domain/calibration-fixture.js';

const editor = byId('calSource');
const status = byId('calStatus');
const decisionBox = byId('calDecision');
const canvas = byId('calScan');
const palette = ['#ff3b5c', '#00b8d9', '#7cff6b', '#ffb020', '#b57bff', '#ff7ad9'];
let lastResult = null;

const statusText = {
  single: '单值：所有标定完整可读且计数一致',
  range: '范围：所有标定完整可读，但计数存在分歧',
  indeterminate_unreadable: '不确定：至少一条标定穿过不可读区或覆盖不足',
  no_calibration: '无可用标定：保留原图并报告缺失/冲突',
  'legacy-single-ruler': '旧版单尺扫描：按等比尺标读数'
};

function drawRegions(context, order) {
  const regions = order.unreadable ?? order.unreadableRegions ?? order.occlusions ?? order.blockedRegions ?? [];
  for (const region of Array.isArray(regions) ? regions : [regions]) {
    if (!region) continue;
    context.fillStyle = 'rgba(255,0,0,.16)';
    context.strokeStyle = 'rgba(255,31,31,.95)';
    context.lineWidth = 1.5;
    const type = String(region.type ?? region.kind ?? (Array.isArray(region) ? 'rect' : 'rect')).toLowerCase();
    context.beginPath();
    if (type === 'circle') {
      const center = region.center ?? [region.x, region.y];
      context.arc(Number(center[0]), Number(center[1]), Number(region.radius ?? region.r ?? 0), 0, Math.PI * 2);
      context.fill(); context.stroke();
    } else if (type === 'polygon' || Array.isArray(region)) {
      const points = type === 'polygon' ? region.points : region;
      points.forEach((p, i) => i ? context.lineTo(Number(p[0]), Number(p[1])) : context.moveTo(Number(p[0]), Number(p[1])));
      context.closePath(); context.fill(); context.stroke();
    } else {
      const box = regionBBox(region);
      if (box) {
        context.fillRect(box.x, box.y, box.width, box.height);
        context.strokeRect(box.x, box.y, box.width, box.height);
      }
    }
  }
}

function drawOverlay(order, result) {
  const image = result.image;
  if (!image) return;
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d');
  const rgba = new Uint8ClampedArray(image.width * image.height * 4);
  image.gray.forEach((level, i) => {
    rgba[i * 4] = level;
    rgba[i * 4 + 1] = level;
    rgba[i * 4 + 2] = level;
    rgba[i * 4 + 3] = 255;
  });
  context.putImageData(new ImageData(rgba, image.width, image.height), 0, 0);
  drawRegions(context, order);

  const calibrations = result.evidence?.calibrations ?? [];
  if (!calibrations.length) return;
  const enumeration = enumerateCalibrations(order, image);
  const frames = new Map(enumeration.calibrations.map(cal => [cal.id, cal.frame]));
  const readings = new Map((result.readings ?? []).map(reading => [reading.calibrationId, reading]));

  calibrations.forEach((calibration, index) => {
    const color = palette[index % palette.length];
    const frame = frames.get(calibration.id);
    const reading = readings.get(calibration.id);
    const selection = calibration.selection;
    context.strokeStyle = color;
    context.fillStyle = color;
    context.lineWidth = 1.4;
    context.setLineDash([6, 4]);
    context.beginPath();
    context.moveTo(...selection.origin.point);
    context.lineTo(...selection.horizontalEnd.point);
    context.moveTo(...selection.origin.point);
    context.lineTo(...selection.verticalEnd.point);
    context.stroke();
    context.setLineDash([]);

    for (const role of ['origin', 'horizontalEnd', 'verticalEnd']) {
      const p = selection[role].point;
      context.fillStyle = '#ffffff';
      context.strokeStyle = color;
      context.lineWidth = 1.5;
      context.fillRect(p[0] - 3, p[1] - 3, 6, 6);
      context.strokeRect(p[0] - 3, p[1] - 3, 6, 6);
    }

    context.font = '9px sans-serif';
    for (const evidence of calibration.exact ?? []) {
      const p = evidence.pixel;
      context.strokeStyle = color;
      context.lineWidth = 1.2;
      context.beginPath();
      context.moveTo(p[0], p[1] - 4);
      context.lineTo(p[0] + 4, p[1]);
      context.lineTo(p[0], p[1] + 4);
      context.lineTo(p[0] - 4, p[1]);
      context.closePath();
      context.stroke();
      context.fillStyle = color;
      context.fillText(String(evidence.markId), p[0] + 5, p[1] - 5);
    }

    const edgeInput = result.edge?.input;
    if (frame && edgeInput) {
      const a = frame.map(edgeInput.a ?? edgeInput.from);
      const b = frame.map(edgeInput.b ?? edgeInput.to);
      context.strokeStyle = color;
      context.lineWidth = 2.2;
      context.beginPath();
      context.moveTo(...a);
      context.lineTo(...b);
      context.stroke();
    }

    for (const hole of reading?.holes ?? []) {
      const p = hole.centerPixel;
      context.beginPath();
      context.arc(p[0], p[1], 2.6, 0, Math.PI * 2);
      context.fillStyle = color;
      context.fill();
      context.lineWidth = .8;
      context.strokeStyle = '#ffffff';
      context.stroke();
    }

    for (const segment of reading?.obstructionSegments ?? []) {
      context.strokeStyle = 'rgba(255,0,0,.78)';
      context.lineWidth = 4;
      context.lineCap = 'round';
      context.beginPath();
      context.moveTo(...segment.centerPixelStart);
      context.lineTo(...segment.centerPixelEnd);
      context.stroke();
      const box = segment.bbox;
      context.lineWidth = 1.2;
      context.setLineDash([3, 3]);
      context.strokeRect(box.x, box.y, box.width, box.height);
      context.setLineDash([]);
      context.lineCap = 'butt';
    }

    const labelPoint = frame && edgeInput ? frame.map(edgeInput.a ?? edgeInput.from) : selection.origin.point;
    context.font = 'bold 11px sans-serif';
    context.lineWidth = 3;
    context.strokeStyle = '#ffffff';
    context.fillStyle = color;
    const label = `${calibration.id} · ${reading?.holeCount ?? '?'}孔 · ${reading?.readable ? '可读' : '不可读'}`;
    context.strokeText(label, labelPoint[0] + 4, labelPoint[1] - 6);
    context.fillText(label, labelPoint[0] + 4, labelPoint[1] - 6);
  });
}

function renderDecision(result) {
  const decision = result.decision ?? {};
  decisionBox.textContent = `${statusText[decision.status] ?? decision.status ?? ''} ${decision.message ?? ''}`.trim();
  const rows = [
    ['状态码', decision.status ?? result.schema],
    ['给出确定总数', decision.definiteTotal === true ? '是' : '否'],
    ['单值', decision.value ?? '—']
  ];
  if (decision.range?.actualHoles) {
    rows.push(['实孔可达范围', `${decision.range.actualHoles.min}–${decision.range.actualHoles.max}`]);
  }
  if (decision.range?.missingHoles) {
    rows.push(['缺孔可达范围', `${decision.range.missingHoles.min}–${decision.range.missingHoles.max}`]);
  }
  if (decision.message) rows.push(['说明', decision.message]);
  showTable(byId('calSummary'), ['项目', '结果'], rows);

  const calibrations = new Map((result.evidence?.calibrations ?? []).map(cal => [cal.id, cal]));
  const tableRows = (result.readings ?? []).map(reading => {
    const cal = calibrations.get(reading.calibrationId);
    return [
      reading.calibrationId,
      cal?.exactMarkIds?.length ?? '—',
      cal?.windowEvidence?.uniqueHitCount ?? '—',
      reading.readable ? '完整可读' : reading.state,
      reading.holeCount,
      reading.missingHoleCount,
      reading.pitchMm == null ? '—' : reading.pitchMm.toFixed(2),
      reading.holesPer20mm == null ? '—' : reading.holesPer20mm.toFixed(2),
      reading.obstructionCount,
      reading.state
    ];
  });
  if (!tableRows.length && result.legacy?.readings) {
    for (const edge of result.legacy.readings) {
      tableRows.push([edge.edge.label, '旧单尺', '—', edge.state, edge.holes.length, '—', edge.pitch?.toFixed(2) ?? '—', edge.gauge?.toFixed(2) ?? '—', '—', edge.state]);
    }
  }
  showTable(byId('calTable'), ['标定/边', '精确刻痕', '窗命中', '可读', '实孔', '缺孔', '节距 mm', '孔/20mm', '遮挡段', '状态'], tableRows);

  const evidenceRows = [];
  for (const item of result.evidence?.missing ?? result.decision?.missingRulerEvidence ?? []) {
    evidenceRows.push(['缺失尺标', `${item.role ?? ''}：${item.message ?? JSON.stringify(item)}`]);
  }
  for (const conflict of result.decision?.conflictingEvidence ?? result.evidence?.conflicts ?? []) {
    evidenceRows.push(['冲突物证', `${conflict.kind ?? ''}：${conflict.message ?? ''} ${JSON.stringify(conflict.reasonCounts ?? {})}`]);
  }
  if (!evidenceRows.length) evidenceRows.push(['证据状态', '已列出的标定均通过规则；详见报告中的 exactEvidence 与 windowEvidence。']);
  showTable(byId('calEvidence'), ['类别', '内容'], evidenceRows);

  showDownloads(byId('calDownloads'), [{
    label: '下载标定报告 JSON',
    file: () => ({
      name: 'calibration-report.json',
      mime: 'application/json',
      bytes: JSON.stringify(exportCalibrationReport(lastResult), null, 2)
    })
  }]);
}

function render(order) {
  lastResult = analyzeCalibrationWorkOrder(order);
  drawOverlay(order, lastResult);
  renderDecision(lastResult);
  status.textContent = '已分析';
}

function loadText(text) {
  const order = JSON.parse(text);
  editor.value = text;
  render(order);
}

const samples = [
  ['unique', '唯一单值示例', () => createUniqueWorkOrder()],
  ['range', '数量分歧范围', createRangeWorkOrder],
  ['occluded', '遮挡不确定', () => createUniqueWorkOrder({occluded: true})],
  ['none', '无标定', () => createUniqueWorkOrder({exactEvidence: false})],
  ['legacy', '旧单尺', createLegacyWorkOrder]
];
const sampleBox = byId('calSamples');
for (const [id, label, factory] of samples) {
  const button = node('button', label);
  button.type = 'button';
  button.addEventListener('click', () => {
    const order = factory();
    loadText(JSON.stringify(order, null, 2));
  });
  sampleBox.append(button);
}

byId('calApply').addEventListener('click', () => {
  try {
    loadText(editor.value);
  } catch (error) {
    status.textContent = error.message;
  }
});
byId('calUpload').addEventListener('change', async event => {
  const file = event.currentTarget.files[0];
  if (!file) return;
  try {
    loadText(await file.text());
  } catch (error) {
    status.textContent = error.message;
  } finally {
    event.currentTarget.value = '';
  }
});

try {
  loadText(JSON.stringify(createUniqueWorkOrder(), null, 2));
} catch (error) {
  status.textContent = error.message;
}
