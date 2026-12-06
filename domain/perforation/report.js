// 双扫齿孔直径的中文报告：把引擎结构化结果整理成可直接阅读的判定说明。
// 不改变任何判定，只做呈现；逐径附两图证据与所用登记。

function fmt(n) {
  return Number.isFinite(n) ? Number(n.toFixed(3)) : n;
}

function evidenceRow(row) {
  const ev = row.evidence;
  return {
    图像: ev.imageId,
    截线: ev.lineIndex,
    深度: ev.depth,
    侧壁: ev.side,
    局部坐标: ev.localPoint,
    统一帧坐标: ev.point ? ev.point.map(fmt) : null,
    来源: ev.source,
    有资格: ev.eligible,
    截线残差mm: ev.lineResidual === null ? null : fmt(ev.lineResidual),
    圆壁偏差mm: row.deviation === null ? null : fmt(row.deviation),
    通过: row.pass,
  };
}

export function perforationReport(result) {
  const lines = [];
  lines.push(`判定模式：${result.result.mode}`);
  if (result.result.mode === 'unique') {
    lines.push(`唯一直径：${result.result.uniqueDiameter} mm，圆心 (${
      fmt(result.result.center[0])}, ${fmt(result.result.center[1])})，半径 ${fmt(result.result.radius)} mm`);
  } else if (result.result.passingDiameters?.length) {
    lines.push(`非唯一，存活目录直径：${result.result.passingDiameters.join('、')} mm（逐径附证据与登记）`);
  } else {
    lines.push(`不输出单一直径：${result.result.reason}`);
  }

  lines.push('');
  lines.push('各图参数：');
  for (const image of result.images) {
    lines.push(`- ${image.id}（${image.role}）：尺标 ${image.scaleBar.from}→${image.scaleBar.to} = ${
      image.scaleBar.mm} mm（${fmt(image.pixelsPerMm)} 单位/mm）；遮挡 ${image.occlusion.fraction}；`
      + `边方向 [${image.edgeDirection}]；带宽 ${image.bandWidthMm} mm；门限 ${image.grayThreshold}；`
      + `极性 ${image.polarity}；孔位 ${image.holeLocation?.note ?? '见坐标'}`);
  }

  lines.push('');
  lines.push('登记：');
  for (const reg of result.registrations) {
    lines.push(`- ${reg.group?.id ?? '未命名'}：${reg.ok ? '合格' : '不合格'}`
      + `${reg.theta === null ? '' : `，旋转 ${fmt(reg.theta)} rad，第三点残差 ${fmt(reg.checkResidual)} mm`}`
      + `${reg.issues.length ? `；问题：${reg.issues.join('；')}` : ''}`);
  }

  lines.push('');
  lines.push(`合格实体深度：${result.depths.join('、')} mm（要求至少 3 个不同深度）`);
  lines.push('目录候选直径逐径证据：');
  for (const candidate of result.candidates) {
    lines.push(`- 直径 ${candidate.diameter} mm，登记 ${candidate.registration?.id ?? '无'}：${
      candidate.ok ? '通过' : '不通过'}，圆心 (${candidate.center ? fmt(candidate.center[0]) : '-'}, ${
      candidate.center ? fmt(candidate.center[1]) : '-'})，最大圆壁偏差 ${fmt(candidate.maxDeviation)} mm`);
    for (const row of candidate.checked ?? []) {
      if (row.skipped) continue;
      const e = evidenceRow(row);
      lines.push(`    · ${e.图像} 深度${e.深度} ${e.侧壁}壁 局部[${e.局部坐标}] 偏差${e.圆壁偏差mm}mm ${
        e.通过 ? '合格' : '超差'}（来源 ${e.来源}${e.有资格 ? '' : '，无资格'}）`);
    }
  }

  if (result.conflicts) {
    lines.push('');
    lines.push('弧壁冲突物证定位：');
    for (const conflict of result.conflicts) {
      lines.push(`- 登记 ${conflict.registration?.id ?? '未命名'}：`);
      for (const e of conflict.worstEvidence) {
        lines.push(`    · 直径${e.diameter} ${e.imageId} 截线${e.lineIndex} 深度${e.depth} ${
          e.side}壁 局部坐标[${e.localPoint.map(fmt)}] 偏差${fmt(e.deviation)}mm 来源${e.source}`);
      }
    }
  }

  lines.push('');
  lines.push(`节距链：${result.pitchChain?.id ?? '未提供'}，${
    result.pitchChainModified ? '已修改' : '原样保留（未改动）'}`);
  for (const note of result.notes) lines.push(`备注：${note}`);

  return {
    mode: result.result.mode,
    uniqueDiameter: result.result.uniqueDiameter,
    text: lines.join('\n'),
  };
}
