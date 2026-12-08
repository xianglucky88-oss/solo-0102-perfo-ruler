# 双尺校核与多标定齿边读数

本模块处理“歪扫票边 + 共用原点横/纵尺 + 编号校核刻痕 + 候选中心歧义”的工单。它不选择唯一猜测后掩盖不确定性，而是枚举所有满足物证规则的标定，对同一条斜齿边逐条读数，并按可读性与计数一致性给出 `single`、`range`、`indeterminate_unreadable` 或 `no_calibration`。

## 运行

```sh
npm run check -- calibration   # 运行标定规则的有界样例检查
npm run check                  # 原有四边检查 + 标定检查

npm run demo:calibration       # 生成 examples/calibration-work-orders/*.json
node tools/calibrate.js examples/calibration-work-orders/unique-single-value.json /tmp/cal-out
# 或：npm run calibrate -- examples/calibration-work-orders/unique-single-value.json
```

CLI 在输出目录写入：

- `report.json`：完整结构化结果、每条标定的尺标选择、精确刻痕证据、容差窗命中、孔中心、缺孔间隔、遮挡片段和最终决策。
- `original.png`：由工单 `gray` 写出的原始单通道扫描。
- `overlay.svg`：原图内嵌底图，叠加候选尺标、精确刻痕、每条标定的斜齿边、实孔和受遮挡片段。

## 工单结构

```json
{
  "version": 1,
  "id": "work-order-001",
  "width": 300,
  "height": 240,
  "gray": [0, 0, 0],
  "rulers": {
    "origin": {
      "physical": [0, 0],
      "candidates": [[35, 190], [150, 220]]
    },
    "horizontal": {
      "lengthMm": 80,
      "candidates": [[195, 190], [120, 60]]
    },
    "vertical": {
      "lengthMm": 60,
      "candidates": [[65, 70], [280, 40]]
    }
  },
  "marks": [
    {
      "id": "1",
      "physical": [10, 10],
      "candidates": [[50, 170], [250, 220]]
    }
  ],
  "windows": [
    { "id": "7", "physical": [15, 35], "center": [82.5, 120], "tolerance": 2.5 },
    { "id": "8", "physical": [60, 35], "center": [172.5, 120], "tolerance": 0.2 }
  ],
  "requiredWindowHits": 2,
  "edge": {
    "id": "E-slanted",
    "physical": { "from": [5, 20], "to": [75, 45] }
  },
  "unreadable": [
    { "id": "OCC-1", "type": "rect", "x": 96, "y": 122, "width": 32, "height": 20 }
  ],
  "reading": {
    "tangentStepMm": 0.5,
    "normalOffsetsMm": [-1, 0, 1],
    "threshold": 0.5,
    "minHoleWidthMm": 0.8,
    "maxHoleWidthMm": 4.8,
    "minPitchMm": 3,
    "maxPitchMm": 10,
    "minimumContrast": 24,
    "minCoverage": 1
  }
}
```

坐标约定：

- `physical` 是工单实体坐标；横尺正端默认是 `[horizontal.lengthMm, 0]`，纵尺正端默认是 `[0, vertical.lengthMm]`。也可用 `physicalEnd`、`endPhysical` 或尺标对象内的 `physical` 给出实际实体端点。
- 所有像素候选都是原图像素中心 `[x, y]`，原点在左上角，`y` 向下。
- `gray` 长度必须等于 `width * height`，取值 0–255；透射孔按亮峰检测。
- `unreadable` 支持 `rect`、`circle`、`polygon`，也支持直接传矩形数组。区域坐标属于原图像素坐标。

## 标定枚举规则

对原点、横尺正端、纵尺正端的候选做有限笛卡尔积。每组三个像素候选与三个实体尺标点构成一个仿射坐标架；实体或像素行列式接近零的组合作为退化标定拒绝。

一条组合成为证据成立的标定，必须同时满足：

1. 三个尺标角色都能被选中，且候选点位于图像范围内。
2. 标定非退化。
3. 每个编号刻痕的实体坐标经标定映射后，以浮点误差范围内的精确精度落到该刻痕自己的某个候选中心。
4. 至少有 3 个不同编号的精确命中刻痕，且这些实体位置不全共线。
5. 不同精确刻痕命中的像素中心不重复。
6. 若工单给出容差窗和 `requiredWindowHits`，按编号去重后至少命中指定数量的不同编号。

容差窗可写成像素圆 `{center, tolerance}`、矩形/多边形区域、`{candidates, tolerance}`，或只给 `{id, tolerance}` 并通过同编号 `marks` 的候选中心形成候选窗。同一编号的多个窗或多条记录只计一枚。

所有通过的标定都会保留，编号为 `CAL-001`、`CAL-002`……；不会只保留得分最高者。

## 齿边读孔与回指

对每条标定：

1. 将实体斜齿边的切向单位向量和法向单位向量经仿射映射用于图像采样；沿实体切向按 `tangentStepMm` 步进，在 `normalOffsetsMm` 给出的实体法向偏移上取双线性灰度。
2. 计算条带灰度、对比度、覆盖率和阈值；检测亮孔运行，估算实体节距并诊断跨节距缺孔。
3. 每个实孔输出：
   - `centerPhysical`：实体孔心；
   - `centerPixel`：该标定映射到原图的亚像素中心；
   - `nearestPixel` 与 `sourceRef.x/y`：可直接索引 `gray` 的原图像素；
   - `sourceGray`：最近像素灰度；
   - `id`、`tMm`、`widthMm`、节距和每 20 mm 孔数。
4. 若采样点进入 `unreadable` 或越界，生成连续的受遮挡片段，包含标定号、区域号、实体切向范围、原图像素起止点、包围盒和从原图裁出的 `crop.gray`。

## 最终决策

| `decision.status` | 条件 | 输出 |
| --- | --- | --- |
| `single` | 至少一条标定；全部完整可读；各标定实孔数与缺孔数均一致 | `value` 为单值，附全部标定和孔证据 |
| `range` | 全部完整可读，但实孔数或缺孔数有分歧 | `range.actualHoles`、`range.missingHoles`，以及 `supportingEnds` 中最少/最多两端的尺标选择、精确刻痕、首末实孔和全部实孔坐标 |
| `indeterminate_unreadable` | 只要一条标定的读线/采样条带穿过不可读区，或覆盖率/对比度不满足完整可读 | `definiteTotal=false`；`blockingCalibrations` 与 `obscuredSegments` 标明标定和原图片段 |
| `no_calibration` | 没有任何组合通过全部物证规则 | 保留原图；`missingRulerEvidence` 列出缺失尺标，`conflictingEvidence` 列出候选冲突和拒绝原因计数/样例 |
| `legacy-single-ruler` | 输入是旧版 `version:1 + corners + scale.from/to/mm` 扫描 | 转入原有四边流程，按单尺 `pixelsPerMm` 等比换算；示例上边约 12.5 holes/20 mm |

## 代码入口

- `domain/calibration-geometry.js`：点、向量、仿射架、非共线、区域与裁剪几何。
- `domain/calibration-evidence.js`：工单别名归一化、候选枚举、精确刻痕、重复中心和容差窗去重。
- `domain/calibration-reading.js`：实体切向/法向采样、亮孔提取、节距/缺孔、遮挡片段和回指坐标。
- `domain/calibration-decision.js`：单值/范围/遮挡/无标定聚合及两端证据。
- `domain/calibration-work-order.js`：统一分析入口 `analyzeCalibrationWorkOrder(order)` 与 JSON 安全报告。
- `domain/calibration-image.js`、`domain/calibration-artifacts.js`：CLI 的 PNG/SVG 产物。
- `tools/calibration-check.js`：八个端到端规则检查。
- `tools/calibrate.js`：工单文件 CLI。
