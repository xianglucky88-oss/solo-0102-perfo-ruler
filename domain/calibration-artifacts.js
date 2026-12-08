import {edgeFrame, regionBBox} from './calibration-geometry.js';

const PALETTE = ['#ff3b5c', '#00b8d9', '#7cff6b', '#ffb020', '#b57bff', '#ff7ad9'];

function escapeXml(value) {
  return String(value).replace(/[<>&"']/g, char => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;'
  }[char]));
}

function point(value) {
  return `${Number(value[0]).toFixed(2)},${Number(value[1]).toFixed(2)}`;
}

function regionShape(region, index) {
  const id = escapeXml(region.id ?? `U${index + 1}`);
  const type = String(region.type ?? region.kind ?? (Array.isArray(region) ? 'rect' : 'rect')).toLowerCase();
  if (type === 'circle') {
    const center = region.center ?? [region.x, region.y];
    const radius = Number(region.radius ?? region.r ?? 0);
    return `<circle cx="${Number(center[0]).toFixed(2)}" cy="${Number(center[1]).toFixed(2)}" r="${radius}" fill="#ff0000" fill-opacity=".16" stroke="#ff1f1f" stroke-width="1.5"><title>不可读区 ${id}</title></circle>`;
  }
  if (type === 'polygon' || Array.isArray(region)) {
    const points = type === 'polygon' ? region.points : region;
    return `<polygon points="${(points ?? []).map(point).join(' ')}" fill="#ff0000" fill-opacity=".16" stroke="#ff1f1f" stroke-width="1.5"><title>不可读区 ${id}</title></polygon>`;
  }
  const box = regionBBox(region);
  if (!box) return '';
  return `<rect x="${box.x.toFixed(2)}" y="${box.y.toFixed(2)}" width="${box.width.toFixed(2)}" height="${box.height.toFixed(2)}" fill="#ff0000" fill-opacity=".16" stroke="#ff1f1f" stroke-width="1.5"><title>不可读区 ${id}</title></rect>`;
}

export function buildCalibrationSvg({order = {}, result, calibrationFrames = [], pngBuffer = null}) {
  const width = result.image?.width ?? order.width;
  const height = result.image?.height ?? order.height;
  const framesById = new Map(calibrationFrames.map(cal => [cal.id, cal.frame]));
  const readingsById = new Map((result.readings ?? []).map(reading => [reading.calibrationId, reading]));
  const imageHref = pngBuffer ? `data:image/png;base64,${pngBuffer.toString('base64')}` : 'original.png';
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="sans-serif">`,
    `<title>${escapeXml(result.decision?.status ?? 'calibration-overlay')} ${escapeXml(order.id ?? order.imageId ?? '')}</title>`,
    `<rect width="${width}" height="${height}" fill="#111"/>`,
    `<image x="0" y="0" width="${width}" height="${height}" href="${imageHref}"/>`
  ];

  const regions = order.unreadable ?? order.unreadableRegions ?? order.occlusions ?? order.blockedRegions ?? [];
  for (const [index, region] of (Array.isArray(regions) ? regions : [regions]).entries()) {
    if (region) parts.push(regionShape(region, index));
  }

  const edgeInput = result.edge?.input;
  const physicalEdge = edgeInput ? edgeFrame(edgeInput.a ?? edgeInput.from, edgeInput.b ?? edgeInput.to) : null;

  (result.evidence?.calibrations ?? []).forEach((calibration, index) => {
    const color = PALETTE[index % PALETTE.length];
    const frame = framesById.get(calibration.id);
    const reading = readingsById.get(calibration.id);
    const selection = calibration.selection;

    parts.push(`<g data-calibration="${escapeXml(calibration.id)}">`);
    parts.push(`<polyline points="${point(selection.origin.point)} ${point(selection.horizontalEnd.point)}" fill="none" stroke="${color}" stroke-width="1.4" stroke-dasharray="6 4" opacity=".9"/>`);
    parts.push(`<polyline points="${point(selection.origin.point)} ${point(selection.verticalEnd.point)}" fill="none" stroke="${color}" stroke-width="1.4" stroke-dasharray="6 4" opacity=".9"/>`);
    for (const role of ['origin', 'horizontalEnd', 'verticalEnd']) {
      const p = selection[role].point;
      parts.push(`<rect x="${(p[0] - 3).toFixed(2)}" y="${(p[1] - 3).toFixed(2)}" width="6" height="6" fill="#fff" stroke="${color}" stroke-width="1.5"><title>${escapeXml(role)} ${calibration.id}</title></rect>`);
    }

    for (const evidence of calibration.exact ?? []) {
      const p = evidence.pixel;
      parts.push(`<path d="M ${p[0].toFixed(2)} ${(p[1] - 4).toFixed(2)} L ${(p[0] + 4).toFixed(2)} ${p[1].toFixed(2)} L ${p[0].toFixed(2)} ${(p[1] + 4).toFixed(2)} L ${(p[0] - 4).toFixed(2)} ${p[1].toFixed(2)} Z" fill="none" stroke="${color}" stroke-width="1.2"><title>校核刻痕 ${escapeXml(evidence.markId)} → ${point(p)}</title></path>`);
      parts.push(`<text x="${(p[0] + 5).toFixed(2)}" y="${(p[1] - 5).toFixed(2)}" font-size="9" fill="${color}" stroke="#fff" stroke-width="2" paint-order="stroke">${escapeXml(evidence.markId)}</text>`);
    }

    if (frame && physicalEdge) {
      const a = frame.map(physicalEdge.a);
      const b = frame.map(physicalEdge.b);
      parts.push(`<line x1="${a[0].toFixed(2)}" y1="${a[1].toFixed(2)}" x2="${b[0].toFixed(2)}" y2="${b[1].toFixed(2)}" stroke="${color}" stroke-width="2.2" opacity=".95"><title>${escapeXml(calibration.id)} 实体斜齿边映射</title></line>`);
    }

    for (const hole of reading?.holes ?? []) {
      const p = hole.centerPixel;
      parts.push(`<circle cx="${p[0].toFixed(2)}" cy="${p[1].toFixed(2)}" r="2.6" fill="${color}" stroke="#fff" stroke-width=".8"><title>${escapeXml(hole.id)} t=${Number(hole.tMm).toFixed(2)}mm pixel=${point(p)}</title></circle>`);
    }

    for (const segment of reading?.obstructionSegments ?? []) {
      parts.push(`<line x1="${segment.centerPixelStart[0].toFixed(2)}" y1="${segment.centerPixelStart[1].toFixed(2)}" x2="${segment.centerPixelEnd[0].toFixed(2)}" y2="${segment.centerPixelEnd[1].toFixed(2)}" stroke="#ff0000" stroke-width="4" stroke-linecap="round" opacity=".75"><title>${escapeXml(segment.id)} 受遮挡片段 ${segment.tangentRangeMm.map(n => n.toFixed(2)).join('..')}mm</title></line>`);
      const box = segment.bbox;
      parts.push(`<rect x="${box.x.toFixed(2)}" y="${box.y.toFixed(2)}" width="${box.width.toFixed(2)}" height="${box.height.toFixed(2)}" fill="none" stroke="#ff0000" stroke-width="1.2" stroke-dasharray="3 3"/>`);
    }

    const labelPoint = frame && physicalEdge ? frame.map(physicalEdge.a) : selection.origin.point;
    parts.push(`<text x="${(labelPoint[0] + 4).toFixed(2)}" y="${(labelPoint[1] - 6).toFixed(2)}" font-size="11" font-weight="bold" fill="${color}" stroke="#fff" stroke-width="3" paint-order="stroke">${escapeXml(calibration.id)} · ${reading?.holeCount ?? '?'}孔 · ${reading?.readable ? '可读' : '不可读'}</text>`);
    parts.push('</g>');
  });

  const decision = result.decision ?? {};
  const summaryLines = [
    `status: ${decision.status ?? 'unknown'}`,
    decision.value == null ? `range: ${JSON.stringify(decision.range?.actualHoles ?? decision.range ?? null)}` : `value: ${decision.value}`,
    `calibrations: ${result.evidence?.validCount ?? 0}`
  ];
  const legendWidth = 260;
  const legendHeight = 18 + summaryLines.length * 16;
  parts.push(`<g><rect x="6" y="6" width="${legendWidth}" height="${legendHeight}" rx="6" fill="#ffffff" fill-opacity=".82" stroke="#333" stroke-opacity=".25"/>`);
  summaryLines.forEach((line, index) => {
    parts.push(`<text x="14" y="${22 + index * 16}" font-size="12" fill="#111">${escapeXml(line)}</text>`);
  });
  parts.push('</g>');
  parts.push('</svg>');
  return parts.join('\n');
}
