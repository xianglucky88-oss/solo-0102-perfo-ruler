// 可重跑的合成邮票边扫描票证生成器。
// 场景在登记帧坐标 (t,d) 中定义（t 沿原版纸边，d 为向票内进深），
// 再逐像素光栅化为单通道灰度；另提供旋转复扫变换。
// 所有案例的 ground truth 放在 truth 字段，仅工具断言使用，复核引擎不读取。

const LEVEL = { BG: 12, PAPER: 88, OCC: 84, WALL: 28, HOLE: 224, GLINT: 236, SMUDGE: 30 };

export const CANON = {
  W: 160, H: 120,
  regA: [4, 20], regB: [136, 20],   // 两个未损登记点（原版纸边 L0 上）
  scale: { from: [28, 108], to: [68, 108], mm: 8 }, // 40px = 8mm -> 5 px/mm
  p: 8, h: 3.2, r: 2.2,
  t0: 20, stationCount: 11          // 站点 t = 20 + 8k, k=0..10
};

export function stationTs(cfg = CANON) {
  return Array.from({ length: cfg.stationCount }, (_, k) => cfg.t0 + k * cfg.p);
}

function noise(x, y) { return (x * 3 + y * 7) % 6; }

// 由帧坐标场景函数光栅化。frameImage: {a:[x,y], e:[ex,ey], n:[nx,ny]}（单位向量）。
export function rasterize(width, height, frameImage, scene) {
  const gray = new Array(width * height);
  const [ax, ay] = frameImage.a;
  const [ex, ey] = frameImage.e;
  const [nx, ny] = frameImage.n;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const rx = x - ax, ry = y - ay;
      const t = rx * ex + ry * ey;
      const d = rx * nx + ry * ny;
      const g = scene(t, d) + noise(x, y);
      gray[y * width + x] = Math.max(0, Math.min(255, Math.round(g)));
    }
  }
  return gray;
}

// 构造标准行场景。
// spec.kinds: 每站 'open' | 'blank' | 'occluded' | 'residual' | 'cutaway'
// spec.cutDepths: 每站裁线进深节点（px，建议落在 dd 档上），站间线性插值。
// spec.glints/smudges 为附加物证/干扰。
export function buildScene(spec) {
  const ts = stationTs();
  const kinds = spec.kinds ?? ts.map(() => 'open');
  const cut = spec.cutDepths ?? ts.map(() => 0);
  const glints = spec.glints ?? [];
  const smudges = spec.smudges ?? [];
  const cutAt = (t) => {
    if (t <= ts[0]) return cut[0];
    if (t >= ts[ts.length - 1]) return cut[cut.length - 1];
    for (let k = 0; k < ts.length - 1; k += 1) {
      if (t >= ts[k] && t <= ts[k + 1]) {
        const u = (t - ts[k]) / (ts[k + 1] - ts[k]);
        return cut[k] + (cut[k + 1] - cut[k]) * u;
      }
    }
    return cut[0];
  };
  return (t, d) => {
    const c = cutAt(t);
    if (d < c - 1e-6) return LEVEL.BG; // 裁线废弃侧（含被裁除的孔形部分）
    let g = LEVEL.PAPER;
    for (let k = 0; k < ts.length; k += 1) {
      const kind = kinds[k];
      if (kind === 'blank') continue;
      const ti = ts[k];
      const rho = Math.hypot(t - ti, d - CANON.h);
      if (rho > CANON.r + 0.05) continue;
      if (kind === 'open' || kind === 'residual' || kind === 'cutaway') {
        g = LEVEL.HOLE; // 保留侧的名义孔形露底；废弃侧已在前面返回 BG
      } else if (kind === 'occluded') {
        if (rho <= CANON.r - 0.3) g = LEVEL.OCC;                 // 遮挡窗：纸面般读数
        else if (rho > CANON.r - 1.15 && rho <= CANON.r + 0.2 && d >= CANON.h - 0.15) {
          g = LEVEL.WALL;                                        // 可读内弯暗壁（耐旋转重采样）
        }
      }
    }
    for (const sm of smudges) {
      if (t >= sm.t0 && t <= sm.t1 && d >= sm.d0 && d <= sm.d1) g = sm.level ?? LEVEL.SMUDGE;
    }
    for (const gl of glints) {
      if (Math.hypot(t - gl.t, d - gl.d) <= gl.r) g = gl.level ?? LEVEL.GLINT;
    }
    return g;
  };
}

function baseQuery(over = {}) {
  return {
    tLo: 16, tHi: 104,
    pitchRange: [5, 12], hRange: [1.5, 6.5],
    dMin: -2, dMax: 9, dd: 0.5, tStep: 0.5,
    stepLimit: 4, budget: 30,
    paperTol: 15, backMargin: 52, backMin: 168,
    edgeGradient: 42, arcDarkGap: 22, arcGradient: 0.5,
    readBackFraction: 0.34, residualMinBacking: 2,
    pathConsistencyMin: 0.6, geoTol: 0.8, cutDeepTol: 0.5, blankDepthTol: 0.8,
    target: { t: 60 },
    ...over
  };
}

function makeCase(id, title, clause, sceneSpec, queryOver, truth) {
  const frameImage = { a: CANON.regA, e: [1, 0], n: [0, 1] };
  const gray = rasterize(CANON.W, CANON.H, frameImage, buildScene(sceneSpec));
  return {
    id, title, clause,
    version: 1, width: CANON.W, height: CANON.H, gray,
    scale: { ...CANON.scale },
    reg: { a: [...CANON.regA], b: [...CANON.regB] },
    query: baseQuery(queryOver),
    truth
  };
}

// 全部规程样例票。
export function buildReviewCases() {
  const T = 5; // 目标站数组下标（t=60）
  const allOpen = () => stationTs().map(() => 'open');
  const zeroCut = () => stationTs().map(() => 0);

  const blankKinds = allOpen(); blankKinds[T] = 'blank';
  const blank = makeCase(
    'case-blank', '原版留光段：目标站名义孔位无孔，原纸边实物边完整',
    '登记定位/实物边/原版留光',
    { kinds: blankKinds, cutDepths: zeroCut() },
    {},
    { verdict: 'original-blank', targetSidx: T, targetT: 60, cutDepths: zeroCut(), note: '整段原边平直，目标站从未打孔' }
  );

  const smudgeKinds = allOpen(); smudgeKinds[T] = 'blank';
  const smudged = makeCase(
    'case-blank-unreadable-edge', '留光段但实物边被污损覆盖：不得确认留光',
    '留光须见实物边/弱证据',
    {
      kinds: smudgeKinds, cutDepths: zeroCut(),
      smudges: [{ t0: 54, t1: 66, d0: -2.5, d1: 2.6, level: 30 }]
    },
    {},
    { verdict: 'uncertain', targetSidx: T, targetT: 60, note: '边过渡被污斑破坏，实物边不可读' }
  );

  const occKinds = allOpen(); occKinds[T] = 'occluded';
  const occluded = makeCase(
    'case-closed-occluded', '遮挡孔窗 + 可读内弯：收紧累计额度恰排除整孔裁除',
    '同因确认/额度收紧/孔窗局部深裁',
    { kinds: occKinds, cutDepths: zeroCut() },
    { stepLimit: 6, budget: Infinity },
    { verdict: 'closed-occluded', targetSidx: T, targetT: 60, cutDepths: zeroCut(), note: '真因为遮挡闭孔，裁线全程贴原版纸边' }
  );

  const resKinds = allOpen(); resKinds[T] = 'residual';
  const resCut = zeroCut(); resCut[T] = 3.5;
  const residual = makeCase(
    'case-post-cut-residual', '后裁 V 形裁线穿过目标名义孔，留内弯残窗',
    '开口孔壁不能当刀口/后裁残孔',
    { kinds: resKinds, cutDepths: resCut },
    { stepLimit: 4, budget: 30 },
    { verdict: 'post-cut-residual', targetSidx: T, targetT: 60, cutDepths: resCut, note: '真裁线节点深度 3.5，孔内壁 5.4 不是刀口' }
  );

  const ambKinds = allOpen(); ambKinds[T] = 'occluded';
  const ambiguous = makeCase(
    'case-ambiguous-restore', '遮挡闭孔带一条高亮纤维读数：残孔/闭孔两解并存',
    '歧义附两裁线/恢复纸面读数排除残孔',
    {
      kinds: ambKinds, cutDepths: zeroCut(),
      glints: [{ t: 60, d: 5.0, r: 0, level: 236 }]
    },
    { stepLimit: 4, budget: 30 },
    { verdictBefore: 'ambiguous', verdictAfterRestore: 'closed-occluded', targetSidx: T, targetT: 60,
      restore: { t: 60, d: 5.0, cls: 'paper' }, note: '唯一亮读位于 (t=60,d=5.0) 单像素，恢复为纸面后残孔不成立' }
  );

  const cutKinds = allOpen(); cutKinds[T] = 'cutaway';
  const cutAwayCut = zeroCut(); cutAwayCut[T] = 6.0; // 深过名义孔内缘 h+r≈5.4
  const cutaway = makeCase(
    'case-whole-cut', '整孔裁除：裁线深过目标名义孔内缘，整孔随废条裁去，新刀口在 d≈6',
    '全段可行裁线/整孔裁除确认',
    { kinds: cutKinds, cutDepths: cutAwayCut },
    { stepLimit: 6, budget: 40 },
    { verdict: 'whole-hole-cut', targetSidx: T, targetT: 60, cutDepths: cutAwayCut, note: '真裁线目标节点 6.0，孔形全部位于废弃侧' }
  );

  const stepKinds = allOpen();
  const stepCut = [0, 0, 0, 0, 0, 6.0, 6.0, 6.0, 0, 0, 0];
  const stepConflict = makeCase(
    'case-step-conflict', '裁线在相邻站点间突跳 6px，超出单步上限 2.5px',
    '无解区分：原图已与单步上限冲突',
    { kinds: stepKinds, cutDepths: stepCut },
    { stepLimit: 2.5, budget: 60 },
    { code: 'single-step-conflict', targetSidx: T, targetT: 60, cutDepths: stepCut, maxJump: 6 }
  );

  const budCut = [0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0];
  const budget = makeCase(
    'case-budget', '蛇形裁线单步均合规但整段累计横移 20px，超过额度 8px',
    '无解区分：仅累计额度不足',
    { kinds: allOpen(), cutDepths: budCut },
    { stepLimit: 3, budget: 8 },
    { code: 'cumulative-budget', targetSidx: T, targetT: 60, cutDepths: budCut, tv: 20, maxJump: 2 }
  );

  return [blank, smudged, occluded, residual, ambiguous, cutaway, stepConflict, budget];
}

// 旋转复扫：对整张扫描做逆映射双线性旋转，并同步变换登记点与尺标端点。
export function rotateScan(spec, angleDeg, outW = 224, outH = 212) {
  const angle = angleDeg * Math.PI / 180;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const W = spec.width, H = spec.height;
  const cs = [W / 2, H / 2], co = [outW / 2, outH / 2];
  const src = spec.gray;
  const sample = (x, y) => {
    if (x < 0 || y < 0 || x > W - 1 || y > H - 1) return LEVEL.BG;
    const l = Math.floor(x), t = Math.floor(y), r = Math.min(l + 1, W - 1), b = Math.min(t + 1, H - 1);
    const at = (cx, cy) => src[cy * W + cx];
    const mix = (u, v, k) => u + (v - u) * k;
    return mix(mix(at(l, t), at(r, t), x - l), mix(at(l, b), at(r, b), x - l), y - t);
  };
  const gray = new Array(outW * outH);
  for (let y = 0; y < outH; y += 1) {
    for (let x = 0; x < outW; x += 1) {
      const dx = x - co[0], dy = y - co[1];
      // 逆旋转：源 = cs + R(-θ) * (dst - co)
      const sx = cs[0] + cos * dx + sin * dy;
      const sy = cs[1] - sin * dx + cos * dy;
      gray[y * outW + x] = Math.max(0, Math.min(255, Math.round(sample(sx, sy))));
    }
  }
  const forward = (p) => {
    const dx = p[0] - cs[0], dy = p[1] - cs[1];
    return [Number((co[0] + cos * dx - sin * dy).toFixed(2)),
            Number((co[1] + sin * dx + cos * dy).toFixed(2))];
  };
  return {
    width: outW, height: outH, gray,
    reg: { a: forward(spec.reg.a), b: forward(spec.reg.b) },
    scale: { from: forward(spec.scale.from), to: forward(spec.scale.to), mm: spec.scale.mm },
    forward
  };
}

// 把原案例的任意图像点变换到旋转复扫图坐标（供物证定位比对）。
export function rotatePoint(spec, p, angleDeg, outW = 224, outH = 212) {
  const angle = angleDeg * Math.PI / 180;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const cs = [spec.width / 2, spec.height / 2], co = [outW / 2, outH / 2];
  const dx = p[0] - cs[0], dy = p[1] - cs[1];
  return [co[0] + cos * dx - sin * dy, co[1] + sin * dx + cos * dy];
}
