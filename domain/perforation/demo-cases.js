// 双扫齿孔直径的合成样例：
// 真实实体为圆心 (0,0)、直径 26 mm（r=13）的孔；复扫相对首扫顺时针旋转 90°。
// 所有坐标毫米。实体截线在首扫帧均为竖直线（沿齿边方向），
// 左、右壁弦端都在竖截线上，圆壁法向为水平方向。
// 复扫把实体旋转 90° 后，竖截线在其局部帧表现为水平线，经登记映回首扫帧恢复竖直。

function imageMeta(id, role, extra = {}) {
  return {
    id,
    role,
    scaleBar: { from: 0, to: 50, mm: 10 }, // 5 单位 / mm，两图一致。
    occlusion: { fraction: 0, note: '无遮挡' },
    // 首扫实体边沿 y 轴；复扫顺时针转 90° 后，同一实体边沿局部 -x 轴。
    edgeDirection: role === 'first' ? [0, 1] : [-1, 0],
    bandWidthMm: 1.2,
    grayThreshold: 128,
    polarity: 'bright-on-dark',
    holeLocation: { note: role === 'first' ? '首扫孔位' : '复扫孔位' },
    scanLines: [],
    observations: [],
    ...extra,
  };
}

// 复扫局部坐标：顺时针 90° 帧，local = R(+90) first = (-y, x)。
function toLocal([x, y]) {
  return [-y, x];
}

// 首扫左壁弦端：题目明确的 (-5,-12)、(-5,12)（x=-5 竖截线，深度 ±12）。
// includeDepthZero 时再加深度 0 的左壁点 (-13,0)，用于把 30 mm 圆挡在容差边界外。
function firstImage({ includeDepthZero = true } = {}) {
  const image = imageMeta('scan-first', 'first');
  const rows = [
    { point: [-5, -12], depth: -12, anchor: [-5, -12] },
  ];
  if (includeDepthZero) rows.push({ point: [-13, 0], depth: 0, anchor: [-13, 0] });
  rows.push({ point: [-5, 12], depth: 12, anchor: [-5, 12] });
  rows.forEach((row) => {
    image.scanLines.push({ anchor: row.anchor, dir: [0, 1], depth: row.depth });
  });
  rows.forEach((row, i) => {
    image.observations.push({
      lineIndex: i,
      point: row.point,
      localPoint: [...row.point],
      side: 'left',
      depth: row.depth,
      source: 'hole-wall',
    });
  });
  // 无资格物证：纸斑，须被排除。
  image.observations.push({
    lineIndex: rows.length - 1, point: [-3.6, 12], localPoint: [-3.6, 12],
    side: 'right', depth: 12, source: 'paper-spot',
  });
  return image;
}

// 复扫：实体上的竖截线随实体顺时针转 90°，在局部帧成为水平截线；
// 经登记映回首扫帧恢复为竖截线，壁法向水平、指向孔心。
// 复扫图：固定一条深度 0 竖截线（局部帧为水平线）。
// 各登记组通过 secondReadings 给出该登记下深度 0 的右壁读数（13/15/19/23）。
// ±12 深度的实见弦端由首扫 (-5,±12) 承担，三个不同实体深度仍齐全。
function secondImage() {
  const image = imageMeta('scan-second', 'second');
  // 截线锚点取局部原点，映回首扫帧为过 (0,0) 的竖直线，右壁点经登记落到该线上。
  image.scanLines.push({ anchor: [0, 0], dir: [-1, 0], depth: 0 });
  // 无资格物证：旁孔与破损边（来源即排除，不参与定圆）。
  image.observations.push({
    lineIndex: 0, point: toLocal([20, 0]), localPoint: toLocal([20, 0]),
    side: 'right', depth: 0, source: 'adjacent-hole',
  });
  image.observations.push({
    lineIndex: 0, point: toLocal([13.5, 0]), localPoint: toLocal([13.5, 0]),
    side: 'right', depth: 0, source: 'damaged-edge',
  });
  return image;
}

// 某登记下复扫深度 0 的观测：一个合格右壁读数，外加旁孔、破损边两类无资格物证。
function rightReadings(firstFrameEnd) {
  const local = toLocal(firstFrameEnd);
  return [
    {
      lineIndex: 0,
      point: local,
      localPoint: [...local],
      side: 'right',
      depth: 0,
      source: 'hole-wall',
    },
    {
      lineIndex: 0, point: toLocal([20, 0]), localPoint: toLocal([20, 0]),
      side: 'right', depth: 0, source: 'adjacent-hole',
    },
    {
      lineIndex: 0, point: toLocal([13.5, 0]), localPoint: toLocal([13.5, 0]),
      side: 'right', depth: 0, source: 'damaged-edge',
    },
  ];
}

// 登记组：三个非共线同名点。前两点定实体位置方向，第三点核验。
// secondReadings 给出该登记下复扫独有的实见弦端读数与无资格物证。
function registrationGroup(id, firstPoints, backEnd) {
  return {
    id,
    points: firstPoints.map((p) => ({ first: p, second: toLocal(p) })),
    secondReadings: rightReadings([backEnd, 0]),
  };
}

// 两个合法登记：reg-13 落 (13,0)，reg-back 落指定后端 (15 或 19)。
function legalGroups(backEnd) {
  const fixed = [[-5, -12], [-5, 12]];
  return [
    registrationGroup('reg-13', [[13, 0], ...fixed], 13),
    registrationGroup('reg-back', [[backEnd, 0], ...fixed], backEnd),
  ];
}

export function caseUnique26() {
  return {
    version: 1,
    tolerances: { wallMm: 1.0, lineMm: 0.25, registrationMm: 1.0, angleRad: 0.05, diameterMm: 0.05 },
    catalogDiameters: [26, 30],
    pitchChain: { id: 'pitch-1', pitches: [12.7, 12.7, 12.7], note: '原节距链' },
    // 两个合法登记分别落 (13,0)、(15,0)：reg-13 读数 13 精确落在 26 mm 圆右端，
    // reg-back 读数 15 对 26 圆偏 2（边界外）、对 30 圆也无法满足左壁，故唯一报 26。
    images: [firstImage(), secondImage()],
    registrations: legalGroups(15),
  };
}

export function caseBothDiameters() {
  const input = caseUnique26();
  // 去掉深度 0 左壁点：首扫仅 (-5,±12)，它们对 26 圆(0,0) 与 30 圆(4,0) 都是精确点。
  input.images[0] = firstImage({ includeDepthZero: false });
  // 后端登记改到 (19,0)：reg-13 读数 13 支撑 26 mm 圆，reg-back 读数 19 支撑
  // 30 mm 圆（中心 (4,0)，精确经过 (-5,±12) 与 (19,0)），两径各有完整证据。
  input.registrations = legalGroups(19);
  input.images[1] = secondImage();
  return input;
}

export function caseShiftedRegistrationOnly() {
  const input = caseUnique26();
  // 仅有错移登记：第三点核验残差超门限，无合格登记，保留首扫并注明。
  input.registrations = [{
    id: 'reg-shifted',
    points: [
      { first: [13, 0], second: toLocal([13, 0]) },
      { first: [-5, -12], second: toLocal([-5, -12]) },
      { first: [-5, 12], second: toLocal([-2, 12]) }, // 错移 3 mm。
    ],
    secondReadings: rightReadings([13, 0]),
  }];
  return input;
}

export function caseArcWallConflict() {
  const input = caseUnique26();
  // 两组合法登记（三点核验均通过）的复扫深度 0 右壁读数都为 23：
  // 对 26 圆偏 10、对 30 圆偏 4，均超容差 -> 登记成立却弧壁互斥，
  // 只能定位冲突物证，原节距链照旧。
  input.registrations = legalGroups(13).map((group) => ({
    ...group,
    secondReadings: rightReadings([23, 0]),
  }));
  input.images[1] = secondImage();
  return input;
}

export const allCases = {
  caseUnique26,
  caseBothDiameters,
  caseShiftedRegistrationOnly,
  caseArcWallConflict,
};
