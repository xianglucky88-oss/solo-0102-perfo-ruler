// 登记坐标系：两个未损登记点 + 尺标 -> 原版纸边 L0、沿边站点轴 e、向内法向 n。
// 坐标约定（图像像素，y 向下）：帧内点 P(t,d) = a + e*t + n*d，
// t 为沿原版纸边的等距站点坐标，d 为相对原版纸边的进深（向票内为正）。

export function bilinear(gray, width, height, x, y) {
  if (x < 0 || y < 0 || x > width - 1 || y > height - 1) return null;
  const l = Math.floor(x), t = Math.floor(y);
  const r = Math.min(l + 1, width - 1), b = Math.min(t + 1, height - 1);
  const at = (cx, cy) => gray[cy * width + cx];
  const mix = (u, v, k) => u + (v - u) * k;
  return mix(
    mix(at(l, t), at(r, t), x - l),
    mix(at(l, b), at(r, b), x - l),
    y - t
  );
}

export function buildFrame(asset, reg) {
  const pair = Array.isArray(reg) ? reg : [reg.a, reg.b];
  const [a0, b0] = pair;
  if (!Array.isArray(a0) || !Array.isArray(b0)) throw new Error('需要两个未损登记点');
  const ax = a0[0], ay = a0[1], bx = b0[0], by = b0[1];
  const span = Math.hypot(bx - ax, by - ay);
  if (!(span > 4)) throw new Error('两个登记点过近，无法定位原版纸边');
  const e = [(bx - ax) / span, (by - ay) / span];
  const perp = [-e[1], e[0]]; // 图像坐标下的垂直方向之一
  const probeMean = n => {
    let sum = 0, count = 0;
    for (const d of [3, 4, 5, 6, 7]) {
      const p = pointAt({ a: [ax, ay], e, n }, span / 2, d);
      const g = bilinear(asset.gray, asset.width, asset.height, p[0], p[1]);
      if (g !== null) { sum += g; count += 1; }
    }
    return count ? sum / count : -1;
  };
  const mPlus = probeMean(perp);
  const mMinus = probeMean([-perp[0], -perp[1]]);
  // 纸面灰度显著高于纸外背景；取均值高的一侧为票内法向。
  const n = mPlus >= mMinus ? perp : [-perp[0], -perp[1]];
  let pxPerMm = null;
  if (asset.scale && Array.isArray(asset.scale.from) && Array.isArray(asset.scale.to)) {
    const px = Math.hypot(
      asset.scale.to[0] - asset.scale.from[0],
      asset.scale.to[1] - asset.scale.from[1]
    );
    pxPerMm = px / asset.scale.mm;
  }
  return { a: [ax, ay], e, n, span, pxPerMm };
}

export function pointAt(frame, t, d) {
  return [
    frame.a[0] + frame.e[0] * t + frame.n[0] * d,
    frame.a[1] + frame.e[1] * t + frame.n[1] * d
  ];
}

// 图像点反算帧坐标 (t,d)。
export function toFrame(frame, x, y) {
  const rx = x - frame.a[0], ry = y - frame.a[1];
  return {
    t: rx * frame.e[0] + ry * frame.e[1],
    d: rx * frame.n[0] + ry * frame.n[1]
  };
}

export function sampleFrame(asset, frame, t, d) {
  const p = pointAt(frame, t, d);
  return bilinear(asset.gray, asset.width, asset.height, p[0], p[1]);
}

export function quantile(sorted, q) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] * (hi - pos) + sorted[hi] * (pos - lo);
}
