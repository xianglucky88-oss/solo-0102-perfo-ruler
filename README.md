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

## 两票齿序比较

`domain/compare-proof.js` 对两张同版票的校准孔位枚举正摆/反摆、闭区间连续滑移和所有顺序一对一配对，按“可信对数最大、位置平方差和最小”保留全部最优解，并提供未配孔的容差带可读性与孔距证据判定。

```sh
npm run check -- compare
```

该检查复现 24 mm 双边校样用例：基础例反摆后的最优滑移为 `-1/3` 与 `+1/3`，甲 6 在乙 17/19 间不定；甲 14 确认齿差，甲 18 待判。将乙 17、19 归并为完整孔 18 后滑移唯一为零，甲 2–6 与 6–10 均可量；恢复两孔并限制滑移为 `[0,1/4]` 时，最优值签在上端点 `1/4`，甲 6 唯一对应乙原坐标 19。原有单票四边量齿流程保持不变。
