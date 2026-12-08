// 整版分析参数：尺标沿用 v1 scale；条带/探测/门限/匹配参数集中归一化并给默认值。
export const DEFAULT_SHEET_SETTINGS={
  bandHalf:5,        // 采样条带半宽（像素，法向）
  probeDepth:2.5,    // 条带两侧指定试探深度（像素）：亮片须连续贯穿 -d..+d
  gateFraction:0.62,  // 亮度门限 = p10 + f*(p90-p10)（条带像素灰度）
  gate:null,         // 显式门限（给定则优先，可复现“亮度门限”）
  edgeInset:2,       // 外缘条带向票面内侧平移的像素（外缘量法照常，避免试探深度扫出台纸）
  minArea:10,        // 四连通亮片最小面积（像素）
  minPitch:5,        // 有限节距范围
  maxPitch:14,
  toleranceFactor:0.36, // 容差 = clamp(f*pitch, min, max)，且 < p/2
  toleranceMin:1.8,
  toleranceMax:3.2,
  mergeGap:6,        // 共线边区间首尾相接的合并间隙（像素）
  coincidentEps:2.5,  // 反向重合边的法向距离容差
  unreadableMean:45, // 条带沿程列的跨深中位/均值低于此 → 不可读（胶带等遮挡）
  ssTol:1.0,        // 最优解集合的沿线偏差平方和等价容差（px²，覆盖质心栅格化/相位锚点噪声；远小于 1 齿偏移代价）
  maxOptima:4000     // 全局最优解枚举上限（超出则降级为公共原子精确判定）
};
function num(v,fallback,lo,hi,label){
  if(v===undefined||v===null)return fallback;
  const n=Number(v);
  if(!Number.isFinite(n)||n<lo||n>hi) throw new Error(`${label}超出允许范围 [${lo},${hi}]`);
  return n;
}
export function sheetOptions(input){
  const p=input.sheet?.probe??{};
  const s=input.settings??{};
  return {
    bandHalf:num(p.bandHalf,DEFAULT_SHEET_SETTINGS.bandHalf,1,12,'条带半宽'),
    probeDepth:num(p.probeDepth,DEFAULT_SHEET_SETTINGS.probeDepth,0.5,8,'两侧试探深度'),
    gateFraction:num(p.gateFraction,DEFAULT_SHEET_SETTINGS.gateFraction,0.05,0.95,'门限系数'),
    gate:p.gate==null?null:num(p.gate,0,0,255,'亮度门限'),
    edgeInset:num(p.edgeInset,DEFAULT_SHEET_SETTINGS.edgeInset,0,8,'外缘内缩'),
    minArea:Math.round(num(p.minArea,DEFAULT_SHEET_SETTINGS.minArea,1,500,'亮片最小面积')),
    minPitch:num(s.minPitch??p.minPitch,DEFAULT_SHEET_SETTINGS.minPitch,2,60,'最小节距'),
    maxPitch:num(s.maxPitch??p.maxPitch,DEFAULT_SHEET_SETTINGS.maxPitch,2,80,'最大节距'),
    toleranceFactor:num(p.toleranceFactor,DEFAULT_SHEET_SETTINGS.toleranceFactor,0.1,0.49,'容差系数'),
    toleranceMin:num(p.toleranceMin,DEFAULT_SHEET_SETTINGS.toleranceMin,0.5,6,'容差下限'),
    toleranceMax:num(p.toleranceMax,DEFAULT_SHEET_SETTINGS.toleranceMax,1,10,'容差上限'),
    mergeGap:num(p.mergeGap,DEFAULT_SHEET_SETTINGS.mergeGap,0,30,'共线合并间隙'),
    coincidentEps:num(p.coincidentEps,DEFAULT_SHEET_SETTINGS.coincidentEps,0.5,10,'重合容差'),
    unreadableMean:num(p.unreadableMean,DEFAULT_SHEET_SETTINGS.unreadableMean,0,255,'不可读灰度'),
    ssTol:num(p.ssTol,DEFAULT_SHEET_SETTINGS.ssTol,0,100,'最优偏差等价容差'),
    maxOptima:Math.round(num(p.maxOptima,DEFAULT_SHEET_SETTINGS.maxOptima,1,200000,'最优解枚举上限'))
  };
}
export function toleranceFor(pitch,o){
  return Math.max(o.toleranceMin,Math.min(o.toleranceMax,o.toleranceFactor*pitch));
}
