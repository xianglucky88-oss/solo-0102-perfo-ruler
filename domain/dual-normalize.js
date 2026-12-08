// 双图联读：输入规范化与标签语义。
// 约定所有坐标均为两张已对齐图像中的像素坐标；沿实体边的坐标由 edge mapper 投影。

export const TRANSMISSION_LABELS = {
  plate: 'plate',
  backing: 'plate',
  background: 'plate',
  '底板': 'plate',
  底板: 'plate',
  paper: 'paper',
  '纸面': 'paper',
  纸面: 'paper',
  uncertain: 'unknown',
  unknown: 'unknown',
  '不确定': 'unknown',
  不确定: 'unknown'
};

export const REFLECTION_LABELS = {
  suspect: 'suspect',
  candidate: 'suspect',
  hole: 'suspect',
  '疑孔': 'suspect',
  疑孔: 'suspect',
  '疑似孔': 'suspect',
  疑似孔: 'suspect',
  paper: 'paper',
  '纸面': 'paper',
  纸面: 'paper'
};

export function fail(code, message, details = {}) {
  const error = new Error(message);
  error.code = code;
  error.details = details;
  return error;
}

function number(value, fallback, label) {
  if (value === undefined || value === null) return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) throw fail('invalid-input', `${label}必须是有限数值`, { value });
  return n;
}

function normalizeLabel(value, table, context) {
  if (value === undefined || value === null) return null;
  const key = String(value).trim();
  const hit = table[key] ?? table[key.toLowerCase?.()];
  if (!hit) throw fail('invalid-input', `${context}包含未知标签 ${String(value)}`);
  return hit;
}

function pointXY(p) {
  if (Array.isArray(p)) return { x: Number(p[0]), y: Number(p[1]) };
  return { x: Number(p.x ?? p[0]), y: Number(p.y ?? p[1]) };
}

function expandRuns(row, imageKey, windowId) {
  const runs = [];
  for (const run of row.runs ?? row.intervals ?? []) {
    const x0 = Number(run.x0 ?? run.from ?? run.start ?? run[0]);
    const x1 = Number(run.x1 ?? run.to ?? run.end ?? run[1] ?? x0);
    const label = normalizeLabel(run.label ?? run.tag, imageKey === 'transmission' ? TRANSMISSION_LABELS : REFLECTION_LABELS,
      `窗口 ${windowId} 的 ${imageKey} 游程`);
    const step = x1 >= x0 ? 1 : -1;
    for (let x = x0; Number.isInteger(x) && x !== x1 + step; x += step) {
      runs.push({ x, y: Number(row.y ?? run.y ?? 0), label });
    }
  }
  return runs;
}

export function normalizeImage(raw, imageKey, windowId = 'edge') {
  const source = raw ?? {};
  const pixels = [];
  const pixelArrays = [
    source.pixels, source.labels, source.data, source.observations,
    Array.isArray(source) ? source : null
  ].filter(Array.isArray);

  for (const list of pixelArrays) {
    for (const item of list) {
      if (item === null || item === undefined) continue;
      if (Array.isArray(item) && item.length >= 3 && typeof item[2] === 'string') {
        const { x, y } = pointXY(item);
        const label = normalizeLabel(item[2], imageKey === 'transmission' ? TRANSMISSION_LABELS : REFLECTION_LABELS,
          `窗口 ${windowId} 的 ${imageKey} 像素`);
        pixels.push({ x, y, label });
      } else if (item && typeof item === 'object' && item.label !== undefined) {
        const { x, y } = pointXY(item);
        const label = normalizeLabel(item.label, imageKey === 'transmission' ? TRANSMISSION_LABELS : REFLECTION_LABELS,
          `窗口 ${windowId} 的 ${imageKey} 像素`);
        pixels.push({ x, y, label });
      }
    }
  }

  for (const row of source.rows ?? []) {
    const y = Number(row.y ?? row.row ?? 0);
    for (const p of row.pixels ?? row.labels ?? row.data ?? []) {
      if (Array.isArray(p) && p.length >= 2) {
        const x = Number(p[0]);
        const hasLabelAtThird = p.length >= 3 && typeof p[2] === 'string';
        const py = Number(hasLabelAtThird ? (p[1] ?? y) : y);
        const labelValue = hasLabelAtThird ? p[2] : p[1];
        const label = normalizeLabel(labelValue, imageKey === 'transmission' ? TRANSMISSION_LABELS : REFLECTION_LABELS,
          `窗口 ${windowId} 的 ${imageKey} 行像素`);
        pixels.push({ x, y: py, label });
      } else if (p && typeof p === 'object') {
        const x = Number(p.x ?? p[0]);
        const py = Number(p.y ?? y);
        const label = normalizeLabel(p.label, imageKey === 'transmission' ? TRANSMISSION_LABELS : REFLECTION_LABELS,
          `窗口 ${windowId} 的 ${imageKey} 行像素`);
        pixels.push({ x, y: py, label });
      }
    }
    pixels.push(...expandRuns({ ...row, y }, imageKey, windowId));
  }

  const invalidRegions = [
    ...(source.invalid ?? []),
    ...(source.invalidRegions ?? []),
    ...(source.invalidAreas ?? [])
  ];

  const counts = { readable: pixels.length, plate: 0, paper: 0, unknown: 0, suspect: 0, invalidPixels: 0 };
  for (const p of pixels) {
    if (imageKey === 'transmission') {
      if (p.label === 'plate') counts.plate += 1;
      else if (p.label === 'paper') counts.paper += 1;
      else counts.unknown += 1;
    } else if (p.label === 'suspect') counts.suspect += 1;
    else counts.paper += 1;
  }

  return { pixels, invalidRegions, counts, width: source.width ?? null, height: source.height ?? null };
}

function pickImage(window, keys) {
  for (const key of keys) if (window[key] !== undefined && window[key] !== null) return window[key];
  return null;
}

export function normalizeDualInput(rawInput) {
  if (!rawInput || typeof rawInput !== 'object') throw fail('invalid-input', '输入必须是 JSON 对象');
  const rawWindows = rawInput.windows ?? rawInput.candidateWindows ?? rawInput.candidates ?? rawInput.edges?.[0]?.windows;
  if (!Array.isArray(rawWindows) || rawWindows.length === 0) {
    throw fail('invalid-input', '至少需要一个不重叠候选窗 windows');
  }

  const geometry = rawInput.geometry ?? rawInput.shape ?? rawInput.parameters ?? rawInput.settings ?? {};
  const holeWidth = geometry.holeWidth ?? geometry.width ?? rawInput.holeWidth;
  const maxEndpointShift = geometry.maxEndpointShift ?? geometry.maxShift ?? geometry.endpointShiftLimit ?? rawInput.maxEndpointShift;
  if (holeWidth === undefined || holeWidth === null) throw fail('invalid-input', '缺少给定孔宽 holeWidth');
  if (maxEndpointShift === undefined || maxEndpointShift === null) throw fail('invalid-input', '缺少相邻端点位移上限 maxEndpointShift');

  const widthMode = geometry.widthMode ?? geometry.widthConvention ?? 'cells';
  let widthMin;
  let widthMax;
  if (Array.isArray(holeWidth)) {
    widthMin = Number(holeWidth[0]); widthMax = Number(holeWidth[1]);
  } else if (typeof holeWidth === 'object') {
    widthMin = Number(holeWidth.min ?? holeWidth[0]);
    widthMax = Number(holeWidth.max ?? holeWidth[1] ?? widthMin);
  } else {
    widthMin = widthMax = Number(holeWidth);
  }
  if (![widthMin, widthMax, maxEndpointShift].every(Number.isFinite) || widthMin <= 0 || widthMax < widthMin || Number(maxEndpointShift) < 0) {
    throw fail('invalid-input', '孔宽或端点位移上限非法');
  }

  const budgetRaw = rawInput.budget ?? rawInput.reflectionBudget ?? rawInput.credit ?? rawInput.quota ?? rawInput.allowance ?? geometry.budget;
  if (budgetRaw === undefined || budgetRaw === null) throw fail('invalid-input', '缺少全边反射额度 reflectionBudget/budget');
  const budget = Number(budgetRaw);
  if (!Number.isFinite(budget) || budget < 0 || !Number.isInteger(budget)) {
    throw fail('invalid-input', '反射额度必须是非负整数像素额度');
  }

  const windows = rawWindows.map((w, index) => {
    if (!w || typeof w !== 'object') throw fail('invalid-input', `第 ${index + 1} 个候选窗不是对象`);
    const id = String(w.id ?? w.windowId ?? `w${index + 1}`);
    const transmissionRaw = pickImage(w, ['transmission', 'transmit', 'ir', 'infrared', '透射', '红外透射']);
    const reflectionRaw = pickImage(w, ['reflection', 'reflect', 'visible', '反射', '反射图']);
    if (!transmissionRaw) throw fail('invalid-input', `窗口 ${id} 缺少透射图证据`);
    if (!reflectionRaw) throw fail('invalid-input', `窗口 ${id} 缺少反射图证据`);
    const bounds = w.bounds ?? w.box ?? w.rect ?? (Array.isArray(w.window) ? w.window : null);
    const edgeRange = w.edgeRange ?? w.range ?? (Array.isArray(w.sRange) ? w.sRange : null);
    const transmission = normalizeImage(transmissionRaw, 'transmission', id);
    const reflection = normalizeImage(reflectionRaw, 'reflection', id);
    return {
      id,
      order: Number(w.order ?? w.index ?? index),
      bounds: bounds ? (Array.isArray(bounds) ? { x: Number(bounds[0]), y: Number(bounds[1]), width: Number(bounds[2]), height: Number(bounds[3]) }
        : { x: Number(bounds.x ?? 0), y: Number(bounds.y ?? 0), width: Number(bounds.width ?? 0), height: Number(bounds.height ?? 0) }) : null,
      edgeRange: edgeRange ? [Number(edgeRange[0]), Number(edgeRange[1])] : null,
      transmission,
      reflection,
      invalidRegions: {
        transmission: [
          ...(rawInput.invalidRegions?.transmission ?? rawInput.invalidRegions?.ir ?? rawInput.invalidRegions?.['透射'] ?? []),
          ...(rawInput.invalid?.transmission ?? rawInput.invalid?.ir ?? rawInput.invalid?.['透射'] ?? []),
          ...(w.invalidRegions?.transmission ?? w.invalidRegions?.ir ?? w.invalidRegions?.['透射'] ?? []),
          ...(w.invalid?.transmission ?? w.invalid?.ir ?? w.invalid?.['透射'] ?? []),
          ...transmission.invalidRegions
        ],
        reflection: [
          ...(rawInput.invalidRegions?.reflection ?? rawInput.invalidRegions?.reflect ?? rawInput.invalidRegions?.['反射'] ?? []),
          ...(rawInput.invalid?.reflection ?? rawInput.invalid?.reflect ?? rawInput.invalid?.['反射'] ?? []),
          ...(w.invalidRegions?.reflection ?? w.invalidRegions?.reflect ?? w.invalidRegions?.['反射'] ?? []),
          ...(w.invalid?.reflection ?? w.invalid?.reflect ?? w.invalid?.['反射'] ?? []),
          ...reflection.invalidRegions
        ]
      },
      dualUnreadableSegments: w.dualUnreadableSegments ?? w.unreadableSegments ?? []
    };
  });

  return {
    version: rawInput.version ?? 1,
    edge: rawInput.edge ?? rawInput.edgeGeometry ?? null,
    params: { widthMin, widthMax, widthMode, maxEndpointShift: Number(maxEndpointShift), epsilon: Number(geometry.epsilon ?? 1e-9) },
    budget,
    windows,
    invalidRegions: {
      transmission: rawInput.invalidRegions?.transmission ?? rawInput.invalidRegions?.ir ?? rawInput.invalid?.transmission ?? [],
      reflection: rawInput.invalidRegions?.reflection ?? rawInput.invalidRegions?.reflect ?? rawInput.invalid?.reflection ?? []
    },
    dualUnreadableSegments: rawInput.dualUnreadableSegments ?? rawInput.unreadableSegments ?? [],
    raw: rawInput
  };
}
