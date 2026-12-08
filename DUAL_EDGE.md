# 双图联读齿孔解释引擎

`domain/dual-solve.js` 实现同一票边的反射图与红外透射图联合解释。它不依赖 npm 包，使用 Node.js 22 直接运行。

## 运行

```sh
npm run check:dual
npm run check -- dual
node tools/dual-cli.js examples/dual-edge-example.json /tmp/dual-result.json
```

也可以在代码中调用：

```js
import { solveDualEdge } from './domain/dual-solve.js';

const result = solveDualEdge(input);
```

## 输入契约

输入是一个 JSON 对象。两张图已经对齐，坐标使用同一像素坐标系；候选窗互不重叠。

```jsonc
{
  "version": 1,
  "edge": { "a": [0, 0], "b": [100, 0] },
  "geometry": {
    "holeWidth": 3,          // 每行区间的孔宽；数字按像素列数计
    "widthMode": "cells",    // 也可用 "span"，此时宽度按端点差计
    "maxEndpointShift": 1    // 相邻行左/右端点最大位移
  },
  "budget": 0,               // 全边共享的反射相反像素额度（非负整数）
  "invalidRegions": {
    "transmission": [{ "x": 12, "y": -5, "width": 4, "height": 20 }],
    "reflection": [{ "x": 13, "y": -5, "width": 4, "height": 20 }]
  },
  "windows": [
    {
      "id": "w1",
      "bounds": { "x": 0, "y": 0, "width": 10, "height": 4 },
      "transmission": {
        "pixels": [
          { "x": 2, "y": 0, "label": "plate" },
          { "x": 0, "y": 0, "label": "paper" },
          { "x": 7, "y": 0, "label": "unknown" }
        ],
        "invalid": []
      },
      "reflection": {
        "pixels": [
          { "x": 2, "y": 0, "label": "suspect" },
          { "x": 0, "y": 0, "label": "paper" }
        ],
        "invalid": []
      }
    }
  ]
}
```

标签也接受中文：

- 透射：`plate` / `底板`（孔内底板，硬正证据）；`paper` / `纸面`（硬负证据）；`unknown` / `不确定`。
- 反射：`suspect` / `疑孔`（阈值疑孔，墨也可能产生）；`paper` / `纸面`。

像素也可写成 `[x, y, label]`，或使用 `rows[].pixels`、`rows[].runs`。无效矩形支持 `{x,y,width,height}` 或 `[x,y,w,h]`；显式沿边不可读段可放在顶层 `dualUnreadableSegments` 或窗口的 `dualUnreadableSegments`。

`edge` 省略时按直角图像的 x 轴作为实体边坐标。给定 `a,b` 时，轮廓重心投影到 `b-a` 单位方向；也支持 `unit + a`、`direction` 或 `axis: "y"`。

## 解释规则

1. 每个窗口最多选择一个孔，孔形由连续行上的单个整数列区间组成。
2. 相邻孔行必须相交，且左右端点位移均不超过 `maxEndpointShift`。
3. 透射确定标签是硬约束：所有 `plate` 像素必须落在孔形内；所有 `paper` 像素必须在孔形外；`unknown` 和无效区不约束。
4. 反射不一致按像素计数并消耗全边共用额度：
   - 解释为无孔时，窗口内所有反射 `suspect` 都相反；
   - 解释为孔形 H 时，H 内的反射 `paper` 与 H 外的反射 `suspect` 均为相反像素。
5. 对每个窗口分别计算“无孔”和所有合法孔形的最小代价；再用全边额度判断两种状态是否存在完整解释。
   - 所有可行解释都有孔：`confirmed-hole`（必有孔）；
   - 所有可行解释都无孔：`confirmed-no-hole`（必无孔）；
   - 两种状态都可行：`uncertain`（待判）。
   - 两图均无可用标签的窗口不会被几何或额度强行确定，仍为待判。
6. 已被透射 `paper` 硬约束排除的反射 `suspect` 只能计入反射误差，不能作为真实孔。

## 测量与极值

- 仅在沿边顺序中相邻的 `confirmed-hole` 之间生成齿距量测。
- 中间出现 `uncertain` 窗口，或两端之间存在两图无效区投影交集时，测量链断开。
- `confirmed-no-hole` 是已知假候选/无孔窗，不会把两个已确认孔的链断开；其反射代价仍进入全边额度。
- 孔坐标取孔形像素面积加权重心在实体边上的投影 `s`，不是窗口中心。
- 对每对确认孔，在共享额度内联合选择两端孔形及其他窗口的最便宜合法解释，求距离下界和上界。每个界都附带一个 `lowerBoundExplanation` 或 `upperBoundExplanation`，其中包含全边每个窗口的选择、孔形、重心、代价和证据样本。
- 输出 `pitchBounds` 给出全边所有量测中的最小/最大齿距，并指向各自的完整解释。

## 无解诊断

`solveDualEdge` 对语义无解返回 `{ ok:false, conflict }`，而不是抛出异常：

- `transmission-shape-incompatible`：存在透射 `plate` 强制孔，但没有满足孔宽、行连续、单区间、相交和端点位移的孔形。`conflict.locations` 给出窗口、坏行、冲突像素和约束。
- `reflection-budget-insufficient`：所有硬约束可满足，但全边最小反射相反像素数超过 `budget`。报告 `minimumTotalReflectionCost`、`shortfall` 和各窗口代价/证据。
- `invalid-input`：输入结构或参数非法。

命令行遇到语义冲突时以退出码 `2` 输出 JSON；输入文件无法读取或 JSON 解析失败由 Node 报告。

## 自检

`tools/dual-check.js` 覆盖：一致三孔、额度刚好不足/足够、透射孔形冲突、透射纸面压倒反射疑孔、空标签待判与断链、无效区断链、重心区间极值及完整解释额度；并包含 120 组固定种子随机小例，与独立暴力枚举比较分类和齿距区间。
