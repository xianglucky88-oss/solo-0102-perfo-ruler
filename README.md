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

## 多标定双尺工单

对于带共用原点横/纵尺、编号校核刻痕、候选中心、容差窗和遮挡区的歪扫票，使用独立的多证据标定流程：

```sh
npm run demo:calibration
npm run check -- calibration
npm run calibrate -- examples/calibration-work-orders/unique-single-value.json /tmp/cal-out
```

CLI 输出 `report.json`、`original.png` 和可在浏览器打开的 `overlay.svg`。规则、输入字段和 `single / range / indeterminate_unreadable / no_calibration` 决策见 [CALIBRATION.md](CALIBRATION.md)。旧的单尺 `corners + scale` 素材仍由原流程按等比读数处理。

`version` 为 1。`width`、`height` 与 `gray` 定义单通道扫描。`corners` 按左上、右上、右下、左下传入四点。`scale` 给出 `from`、`to` 与实际毫米，`settings` 控制采样条带、孔宽和节距范围。

业务规则与可重跑的样例检查见 [PROJECT_SPEC.md](PROJECT_SPEC.md)。
