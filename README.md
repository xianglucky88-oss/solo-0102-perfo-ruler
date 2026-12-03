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

业务规则与可重跑的样例检查见 [PROJECT_SPEC.md](PROJECT_SPEC.md)。
