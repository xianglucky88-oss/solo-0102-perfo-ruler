// 整版/联票量测报告生成：把 analyzeSheet 的结果整理为中文 Markdown 与精简 JSON 摘要。
function f1(v){return v==null?'-':(Math.round(v*10)/10).toFixed(1);}
function f2(v){return v==null?'-':(Math.round(v*100)/100).toFixed(2);}

export function buildMarkdownReport({input,result,truth=null}){
  const r=result,rd=r.readings,o=r.options;
  const L=[];
  const push=(...s)=>L.push(...s);
  push('# 联票共缝与整版孔数量测报告');
  push('');
  push(`- 图像：${r.image.width}×${r.image.height} 单通道透射灰度；素材版本 v${input.version}`);
  push(`- 尺标：${input.scale.from.join(',')}→${input.scale.to.join(',')}，标注 ${input.scale.mm} mm = ${r.scale.pixels} px，**${f2(r.scale.pixelsPerMm)} 像素/毫米**`);
  push(`- 亮度门限：**T=${f2(r.gate.gate)}**（来源：${r.gate.source==='explicit'?'分析配置显式给定':'条带像素 p10/p90 分位自适应'}${r.gate.dark!=null?`，p10=${f1(r.gate.dark)} p90=${f1(r.gate.bright)}`:''}）`);
  push(`- 采样条带半宽 ${o.bandHalf} px；**两侧试探深度 ±${o.probeDepth} px**（四连通亮片须在同一沿列连续贯穿）；亮片最小面积 ${o.minArea} px²`);
  push(`- 匹配容差：τ=clamp(${o.toleranceFactor}·pitch, ${o.toleranceMin}, ${o.toleranceMax})，且 ≤0.45p；最优解 SS 等价容差 ${o.ssTol} px²`);
  push(`- 最优解释：最大可解释实孔数 **${r.solve.optimum.count}**，最小沿线偏差平方和 ${f2(r.solve.optimum.ss)}；代表性最优解 ${r.solve.solutionCount} 组；所有最优解共有的具体归属 ${r.solve.commonAtomCount} 条`);
  push('');

  push('## 1. 有序四角与票面清单（左上→右上→右下→左下）');
  push('');
  push('| 票面 | 归属对象 | 有序四角 (px) |');
  push('| --- | --- | --- |');
  for(const fc of r.corners.faces??[]){
    push(`| ${fc.id} | ${fc.role==='sheet'?'整版':'联票'} | ${fc.corners.map(p=>`(${f1(p[0])},${f1(p[1])})`).join(' ')} |`);
  }
  if(r.corners.sheet) push(`| 整版外框 | sheet | ${r.corners.sheet.map(p=>`(${p[0]},${p[1]})`).join(' ')} |`);
  push('');
  push(`票面重叠更正：检出跨对象重叠多边形 ${rd.overlaps.length} 处（不同对象票面交叠区域按同一全局归属处理，亮片不重复计孔）。`);
  for(const ov of rd.overlaps) push(`- ${ov.faceA}（整版）∩ ${ov.faceB}（联票）：面积约 ${ov.area} px²，多边形 ${ov.polygon.length} 点`);
  push('');

  push('## 2. 冲齿线、有限节距、起齿备选、容差与二十毫米齿数（holes/20 mm）');
  push('');
  push('| 线 | 角色/族 | 类型 | 长度 px | 节距 p px | 起齿 first | τ px | 齿位 | 共识实孔 | 孔/20mm | 归属数(各最优解) |');
  push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for(const l of rd.lineReadings){
    const role=l.role==='sheet'?'整版':'联票';
    const type=l.unreadableRegions?.length?`含不可读段×${l.unreadableRegions.length}`:(l.internal?'共缝序列':'外缘量法');
    push(`| ${l.lineId} | ${role}/${l.family} | ${type} | ${f1(l.frame?l.frame.hi-l.frame.lo:l.length)} | ${f2(l.pitch)} | ${f2(l.first)} | ${f2(l.tau)} | ${l.slotCount} | ${l.confirmedHoleCount} | **${f2(l.gaugeHolesPer20mm)}** | ${l.assignedCountByOptima.join('/')} |`);
  }
  push('');
  push('各线考虑的有限节距备选（数据聚类 + 范围约束）与起齿相位见 `sheet-report.json` 的 `solve.lineParams`；所选参数在全部代表性最优解中一致。');
  push('');
  push('邻孔间距（仅列共识相邻孔对的中位实测间距）：');
  for(const l of rd.lineReadings){
    if(l.medianNeighborPx!=null) push(`- ${l.lineId}：中位邻孔距 ${f2(l.medianNeighborPx)} px ≈ ${f2(l.medianNeighborPx/r.scale.pixelsPerMm)} mm（p=${f2(l.pitch)}，理论 ${f2(l.pitch/r.scale.pixelsPerMm)} mm），合格邻对 ${l.neighborPairs.filter(q=>q.conforms).length}/${l.neighborPairs.length}`);
  }
  push('');

  push('## 3. 不可读区（全程可读判定的依据）');
  push('');
  if(rd.unreadableRegions.length){
    push('| 区域 | 冲齿线 | 沿程区间 s0–s1 | 图像包围盒 | 原因 |');
    push('| --- | --- | --- | --- | --- |');
    for(const u of rd.unreadableRegions) push(`| ${u.id} | ${u.lineId} | ${u.s0}–${u.s1} | [${u.bbox.join(', ')}] | ${u.reason} |`);
  }else push('未检出不可读区。');
  push('');
  push(`待核开口共 ${rd.pendingOpenings.length} 处：`);
  const byKind={};
  for(const p of rd.pendingOpenings){byKind[p.kind]??=[];byKind[p.kind].push(`${p.lineId}#${p.ord}@(${Math.round(p.x)},${Math.round(p.y)})`);}
  for(const [k,arr] of Object.entries(byKind)) push(`- ${k}（${arr.length}）：${arr.slice(0,12).join('；')}${arr.length>12?' …':''}`);
  push('');

  push('## 4. 漏孔与邻孔读数（仅报各最优解共同确定者）');
  push('');
  push(`**确认漏孔 ${rd.confirmedMissing.length} 处**（路径全程可读、邻域无合格亮片、前后邻齿为共识孔、缺口与节距吻合）：`);
  if(rd.confirmedMissing.length===0) push('- 无');
  for(const m of rd.confirmedMissing){
    const span=(rd.lineReadings.find(l=>l.lineId===m.lineId)?.missingSpans??[]).find(s=>s.missingOrd===m.ord);
    push(`- ${m.lineId} 第 ${m.ord} 齿位 @(${Math.round(m.x)},${Math.round(m.y)})；跨距签名 ${span?`${span.ordStep} 齿、实测 ${f1(span.spanPx)} px / 理论 ${f1(span.expectedPx)} px、吻合=${span.matches}`:'单齿'}`);
  }
  push('');
  push(`交会/合并开口（有邻近亮片证据但归属跨线或未过双侧贯穿，不确认漏孔）：${rd.crossOpenings.length} 处。`);
  for(const c of rd.crossOpenings) push(`- ${c.lineId}#${c.ord}@(${Math.round(c.x)},${Math.round(c.y)})：${c.nearby.map(n=>`亮片${n.patchId}→${n.consensusOwner??'未定'}`).join('，')}`);
  push('');

  push('## 5. 歧义亮片与两组证据（所有最优解不共有之归属）');
  push('');
  if(rd.ambiguous.length===0) push('无：全部具体归属在最优解集合中一致。');
  for(const a of rd.ambiguous){
    push(`### 亮片 #${a.patchId} 质心 (${f1(a.centroid[0])},${f1(a.centroid[1])})，面积 ${a.area} px²`);
    push(`可支持方向：${a.candidateLines.join('、')}；在 ${a.totalOptima} 组代表最优解中归属 ${a.assignedInOptima} 组。两组证据：`);
    for(const e of a.evidence) push(`- 证据组：归 ${e.lineId} 第 ${e.ord} 齿位（沿线 s=${f2(e.s)}，偏差平方 ${f2(e.d2)}，最优解票数 ${e.votes}）`);
    push('');
  }
  push('规则执行：同一亮片可支持不同方向，但全局最多归属一次；整版孔数对该亮片只计一次。交会亮片的票面归属仅在整版最优解释一致时确认；上述歧义项按要求保留两组证据，不做单值确认。');
  push('');

  push('## 6. 各枚票面孔数与整版/联票去重孔数');
  push('');
  push('每枚邮票按其四周边界所属冲齿线段统计（共缝孔在相邻票面的对应边上各计一次，符合单枚齿孔计数习惯）；整版/联票总数按全局唯一亮片归属去重。');
  push('');
  push('| 票面 | 对象 | 上 | 右 | 下 | 左 | 单枚合计(各最优解) | 确认值 |');
  push('| --- | --- | --- | --- | --- | --- | --- | --- |');
  for(const s of rd.stampCounts){
    const side=s.sides.map(sd=>sd.unanimous?sd.confirmedCount:`${sd.countsByOptima.join('/')}?`);
    push(`| ${s.faceId} | ${s.role==='sheet'?'整版':'联票'} | ${side[0]} | ${side[1]} | ${side[2]} | ${side[3]} | ${s.totalByOptima.join('/')} | ${s.totalConfirmed??'不唯一'} |`);
  }
  push('');
  push('注：边格中 `a/b/…?` 表示该边计数在不同最优解间因交会亮片跨线归属而变化（`?` 标记不唯一）；同一交会孔在相邻两边间移动时，**单枚四边合计保持不变**，故“确认值”列给出各最优解共同确定的单枚孔数。共缝孔在相邻票面的边上各计一次；整版/联票总数按亮片全局唯一归属去重。');
  push('');
  push('| 口径 | 各最优解读数 | 共同确认 |');
  push('| --- | --- | --- |');
  push(`| 整版（6 枚）去重实孔 | ${rd.objectSummary.sheet.values.join('/')} | **${rd.objectSummary.sheet.confirmed}** |`);
  push(`| 联票（3 枚）去重实孔 | ${rd.objectSummary.strip.values.join('/')} | **${rd.objectSummary.strip.confirmed}** |`);
  push(`| 全图合计（亮片全局唯一归属） | ${rd.objectSummary.total.values.join('/')} | **${rd.objectSummary.total.confirmed}** |`);
  push('');
  if(truth){
    push('## 7. 与生成真值的核对（仅本次受控素材）');
    push('');
    push(`- 真值齿孔记录 ${truth.holeRecords.length} 条（含共点合并组）；确认漏孔设计 ${truth.confirmedMissing.length} 处；胶带遮挡 ${truth.occluded.affectedOrds.length} 槽；严格平局交会 ${truth.ambiguousTies.length} 处；一致归属交会 ${truth.crossResolved.length} 处。`);
    push('- 自动化断言见 `tools/sheet-check.js`（`npm run check -- sheet`）。');
    push('');
  }
  push('---');
  push('本报告由 `domain/sheet/` 规则引擎生成：候选→全局字典序优化→全最优解公共归属判定，邻票与整版共用同一解释。');
  return L.join('\n');
}

export function buildSummary(result){
  const rd=result.readings;
  return {
    scale:result.scale,gate:result.gate.gate,options:{bandHalf:result.options.bandHalf,probeDepth:result.options.probeDepth},
    optimum:result.solve.optimum,
    counts:{sheet:rd.objectSummary.sheet.confirmed,strip:rd.objectSummary.strip.confirmed,total:rd.objectSummary.total.confirmed,
      sheetValues:rd.objectSummary.sheet.values,stripValues:rd.objectSummary.strip.values},
    stamps:rd.stampCounts.map(s=>({faceId:s.faceId,role:s.role,total:s.totalConfirmed,totalByOptima:s.totalByOptima})),
    gauges:rd.lineReadings.map(l=>({lineId:l.lineId,pitch:l.pitch,gauge:l.gaugeHolesPer20mm,confirmedHoles:l.confirmedHoleCount})),
    confirmedMissing:rd.confirmedMissing.map(m=>({line:m.lineId,ord:m.ord,x:m.x,y:m.y})),
    pendingCount:rd.pendingOpenings.length,unreadableRegions:rd.unreadableRegions,
    ambiguous:rd.ambiguous.map(a=>({patchId:a.patchId,centroid:a.centroid,evidence:a.evidence})),
    overlaps:rd.overlaps.length
  };
}
