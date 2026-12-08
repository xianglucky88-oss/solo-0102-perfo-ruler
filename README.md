# 齿缘标尺

藏品数字化人员沿已选的四条邮票边采样透射灰度，定位孔中心、排除缺齿间隔并用尺标输出各边孔距和置信证据。

## 启动

需要 Node.js 22 与 npm。项目使用原生 JavaScript、HTML、CSS，构建直接复制浏览器资源，无需安装 npm 依赖。

```sh
npm run build
npm run check
npm start
```

打开 `http://127.0.0.1:8080`。端口冲突时可以执行 `PORT=8081 npm start`。如需从其他机器访问，请按部署环境设置 `HOST`。

```sh
docker build -t perfo-ruler .
docker run --rm -p 127.0.0.1:8080:8080 perfo-ruler
```

Docker 构建需要本地已有 `node:22-bookworm` 镜像或能从镜像仓库拉取它。

## 使用

查看四边测量、孔中心与缺齿间隔，下载含四条边和 `holes/20mm` 读数的量测 JSON。「JSON 素材」中可编辑示例数据，也可上传同结构 JSON 后应用。

`version` 为 1。`width`、`height` 与 `gray` 定义单通道扫描。`corners` 按左上、右上、右下、左下传入四点。`scale` 给出 `from`、`to` 与实际毫米，`settings` 控制采样条带、孔宽和节距范围。

## 整版/联票共缝分析（`domain/sheet/`）

在同一透射图上量联票共缝各枚与整版孔数的扩展管线：

```sh
npm run sheet          # 生成受控联票+整版透射素材并全流程量测，产物写入 output/
npm run check:sheet    # 运行端到端断言与求解器平局/择优单元场景
npm run check          # 原有 10 项四边检查 + sheet 检查
```

`npm run sheet -- --input path/to/sheet-scan.json` 可对外部素材运行；素材在 v1 字段外增加 `sheet.faces`（各票面 `{id,role,corners:[TL,TR,BR,BL]}`）与 `sheet.probe`（条带半宽、两侧试探深度、亮度门限、容差、不可读灰度等）。

管线规则与 `output/sheet-report.md` 对应：有序四角与尺标 → 票面边反向重合聚类为共缝冲齿线（连续段跨短票交界合并）→ 亮度门限 + 四连通亮片 + 双侧深度贯穿候选（断证不拼接）→ 每线有限节距/起齿备选/容差 → 全局最小费用最大流做亮片到齿位一对一归属（先最大化可解释实孔数、再最小化沿线偏差平方和）→ 剔除重解判定所有最优解共有归属，歧义亮片附两组证据 → 邻孔/漏孔/20mm 齿数只报共同读数，胶带段记不可读待核。`output/` 下另有 `sheet-report.json`（完整结果）、`sheet-summary.json`、`sheet-overlay.png`（标注叠层）与 `truth.json`（受控素材真值）。

业务规则与可重跑的样例检查见 [PROJECT_SPEC.md](PROJECT_SPEC.md)。
