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

## 缺孔成因复核

在四边量测之外，`domain/review/` 实现了「邮票边缺孔成因」复核规程：以两个未损登记点和尺标建立登记系，定位原版纸边、名义孔形晶格与留光段；在等距站点 × 等距进深档网格上按门限读纸面/底板/不确定，用带相邻位移与整段累计横移上限（进退均计）的约束 DP 重建全段可行裁线，并区分**原版留光、闭孔/遮挡、后裁残孔、整孔裁除**四种成因，输出歧义双裁线、单步冲突/累计额度不足两类无解诊断、读数恢复与旋转复扫不变性核对。

```sh
npm run review        # 运行 8 张规程票证 + 示例交叉复核（85 项断言），
                      # 写出 review-output.json 与 REPORT_REPORT.md
npm run check -- cause   # 同一套断言接入业务检查运行器
```

票证生成（含遮挡内弯、歧义亮读、额度临界、突跳/蛇形无解、37° 旋转复扫）在 `domain/review/fixtures.js`，复核入口为 `domain/review/engine.js:reviewCase`。

业务规则与可重跑的样例检查见 [PROJECT_SPEC.md](PROJECT_SPEC.md)。
