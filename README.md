# Blocky Passenger Custom Skins

一个在浏览器内运行的 Minecraft 经典皮肤转换器，为 ETS2 的 **Blocky Passenger 1.0** 生成轻量自定义皮肤补丁。

> **已公开发布：[https://unioncyclist.github.io/Blocky-Passenger/](https://unioncyclist.github.io/Blocky-Passenger/)**。游戏内贴图覆盖已由作者实测确认；线上构建、实际下载与作者提供的皮肤均已复核，见 [验证记录](docs/VALIDATION.md)。

![桌面端转换器：上传三张测试皮肤后的预览、随机池与中英文界面](docs/screenshots/converter-desktop.png)

## 它做什么

- 在浏览器本地读取 1–32 张 PNG，不把图片上传到服务器，也不保存上传草稿。
- 接受 64×64 Classic、Slim 和自动转换的 64×32 旧版皮肤。
- 把基础层标准化为 64×64，忽略第二层；区分「图集中未使用的透明留白」和真正缺失的基础层像素。Slim 会近似转换成当前模组的经典 4 像素手臂（3 像素宽的正面/背面/上下表面纹理横向扩展，角色手臂会比原版 Slim 略宽）。
- 拒绝错误尺寸、损坏文件、不完整的手臂或身体基础层，以及基础皮肤真实采样位置的透明空洞。
- 展示可旋转的简化方块人预览，不携带原模组模型。
- 把 32 个引擎外观槽尽量均匀地分给不同外观，并给出每张皮肤的实际比例。
- 生成只包含清单、说明和 32 张 BC3 DDS 的 `.scs` 覆盖补丁；不包含模型、动画、材质或内置皮肤。

目标版本固定为 Steam 创意工坊 `3840534418` 的 **1.0**。网站不能读取玩家本机安装，也不承诺其他版本或未来更新。基线取证见 [兼容性记录](docs/COMPATIBILITY.md)。

## 使用方式

1. 打开部署后的站点，上传皮肤并处理页面显示的错误。
2. 检查预览和随机池比例，生成并下载 `.scs`。
3. 确认创意工坊的 Blocky Passenger 1.0 已订阅，把它和补丁一起启用。
4. 本地补丁的优先级必须高于原模组；同一时间只启用一个自定义补丁。
5. 完全退出并重新启动 ETS2。停用补丁即可恢复内置皮肤。

Windows 用户文档的默认 `mod` 路径通常是 `Documents\Euro Truck Simulator 2\mod`。网站不会自动安装或修改游戏目录。

## 首版边界

不提供原版 Slim 的 3 像素手臂几何体、高清皮肤、第二层几何体、自定义姿势、指定座位、上传图库、账号、自动安装或读取本机模组版本。随机概率以 32 个外观 look 等概率抽取为前提；样本少时观察结果会波动。上传数量不能整除 32 时，各张比例最多相差一个槽（3.125 个百分点）。

## 设计

界面沿用 [unioncyclist.github.io](https://unioncyclist.github.io/) 的 Fluent 2 设计语言：Segoe UI Variable、语义化颜色令牌、4/8/12 px 圆角、Mica 径向背景、亚克力粘性顶栏以及从浅色到深色的完整主题。主题偏好与个人站点共用同一个 `wu-theme` 键；界面语言使用 `bp-lang`。说明见 [设计基线](docs/DESIGN.md)。

## 开发

需要 Node.js 22 与 npm（不需要 Python 或 ETS2 即可开发和测试）。

```powershell
npm ci
npm run dev
```

验证：

```powershell
npm run typecheck
npm test          # 核心转换、概率、DDS 与补丁测试
npm run test:e2e  # 构建后启动本地预览，用 Chromium 验证真实页面
npm run build
```

浏览器测试会重新生成 `test-artifacts/` 中的人工测试包（目录被 git 忽略）。测试皮肤均由 [生成脚本](scripts/generate-fixtures.mjs)创建，不含原模组或第三方皮肤内容。

```
src/skin/png.ts       PNG 结构与像素解码
src/skin/layout.ts    按真实 UV 面校验、透明留白处理、64×32 逐面转换、Slim 近似扩展
src/skin/dds.ts       256×256 BC3/DXT5、九级 mip
src/pool/plan.ts      32 槽分配与概率
src/patch/build.ts    manifest、说明、Store ZIP
src/workers/          Web Worker 调度
src/preview.ts        Three.js 方块人预览与 WebGL 回退
src/i18n.ts           中英文文案
src/main.ts           状态、校验、下载与交互
```

## 上线门槛

[验证记录](docs/VALIDATION.md) 列出静态证据与待填写的游戏内证据。只有在原模组启用、本地补丁优先级正确时，分别实测单张与三张测试包并确认覆盖生效后，才把通过验收的版本合并到 `main` 并启用 Pages。若覆盖不生效，不上线当前轻量补丁方案。

## 许可

网站代码沿用仓库的 [MIT License](LICENSE)。页面图标为 Fluent System Icons 风格的线性 SVG；Three.js、fast-png、fflate 等依赖遵循各自许可证。
