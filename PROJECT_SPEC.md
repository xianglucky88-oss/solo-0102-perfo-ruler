# 齿缘标尺 · 产品规格

藏品数字化人员沿已选的四条邮票边采样透射灰度，定位孔中心、排除缺齿间隔并用尺标输出各边孔距和置信证据。

## 输入和产物

`version` 为 1。`width`、`height` 与 `gray` 定义单通道扫描。`corners` 按左上、右上、右下、左下传入四点。`scale` 给出 `from`、`to` 与实际毫米，`settings` 控制采样条带、孔宽和节距范围。

查看四边测量、孔中心与缺齿间隔，下载含四条边和 `holes/20mm` 读数的量测 JSON。

## 模块

- `domain/` 保存应用规则与业务计算。
- `core/` 负责基础输入校验。
- `ui/` 负责读写页面、预览与下载。
- `server/` 提供静态文件访问。
- `tools/` 负责构建和有界样例检查。

## 业务检查

| 项目 | 命令 | 可观察结果 |
| --- | --- | --- |
| 扫描源校验 | `npm run check -- source` | 灰度长度与图像尺寸不匹配时拒绝载入。 |
| 四边定位 | `npm run check -- geometry` | 样例生成四条边，自交选点被拒绝。 |
| 尺标换算 | `npm run check -- scale` | 样例为每毫米 5 像素，尺标标注长度翻倍使每 20 mm 孔数减半。 |
| 条带有效覆盖 | `npm run check -- coverage` | 完整样例覆盖率为 1，移出扫描边界会降低有效覆盖。 |
| 弱证据处理 | `npm run check -- contrast` | 整幅等灰输入返回对比度或覆盖不足。 |
| 孔中心提取 | `npm run check -- centers` | 上边至少识别十个孔，第一个中心接近 7 像素。 |
| 孔距估算 | `npm run check -- pitch` | 四边的节距都接近 8 像素。 |
| 缺齿诊断 | `npm run check -- missing` | 底边存在一个跨两齿且与节距吻合的间隔。 |
| 未证实节距 | `npm run check -- uncertain` | 不适用的节距范围无法给出有效齿距。 |
| 量测记录交付 | `npm run check -- export` | 报告使用每 20 毫米孔数，上边约为 12.5。 |
| 多标定双尺证据 | `npm run check -- calibration` | 枚举候选尺标与编号刻痕；覆盖唯一单值、双标定数量范围、遮挡片段、无标定冲突、容差窗同号去重和旧单尺等比读数。 |

`npm run check` 会执行表中所有检查；不带选择参数时也会执行标定证据检查。标定工单 CLI 为 `npm run calibrate -- <work-order.json> [output-dir]`，规则见 [CALIBRATION.md](CALIBRATION.md)。样例覆盖当前交付的生产入口，全面的设备、平台和性能测试仍待展开。
