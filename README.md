# Photoshop 拆层 · Codex Skill

[English](README.en.md)

把海报、电商图、漫画或照片重建成可编辑的 Photoshop PSD。主体可以独立移动，文字可以直接修改，移开对象后能看到重建后的背景。安装一个 `photoshop-layer-split` Skill 即可调用两种流程。

## Photoshop 实机演示

![原图和移动矩形、编辑文字后的 Photoshop 输出](demo/layer-edit.png)

左侧是合成测试原图。右侧是把产出的 PSD 在 Photoshop 中打开，移动橙色矩形并修改原生文字后得到的真实导出。这个演示用预制完整圆形验证遮挡对象的图层结构。

| 用法 | 适合的任务 |
| --- | --- |
| **基础拆层** | 分离主体、可读文字和背景。优先保留原图可见像素，可用 Photoshop 选区、蒙版和修复工具。 |
| **完整重建** | 先梳理完整对象和遮挡关系，用 SAM2 或经复核的 Photoshop 蒙版提取可见区域。对确有遮挡的对象生成完整透明层，然后重建原生文字和背景、导出分组 PSD，并独立回读。 |

## 安装或更新

把下面这句发给 Codex。如果已安装，请它从同一仓库更新这个子目录。

> 请使用 skill-installer 从 GitHub 仓库 lkejun017-web/photoshop-layer-split 安装子目录 photoshop-layer-split 中的 skill。

安装后打开 Photoshop 和要处理的图片，在 Codex 新会话中按需发送：

- **基础拆层**：使用 `$photoshop-layer-split` 把当前图片的主体、可读文字和背景拆开，另存分层 PSD。
- **完整重建**：使用 `$photoshop-layer-split` 完整重建当前海报。先确认对象和遮挡关系，补全被挡住的主体，把文字做成可编辑图层，导出 PSD 并回读验证。

## 首次连接诊断

在 Skill 目录运行 `node scripts/bridge.mjs doctor basic` 检查桌面 Photoshop 和桥接。完整重建可按流程文档运行 `doctor full` 或 `doctor sam2`。支持本地 stdio MCP 的其他客户端可用 `node scripts/bridge.mjs config` 获取配置示例。客户端需要能启动本地进程并访问桌面 Photoshop，其他客户端未实测。

## 运行环境

- **基础拆层**需要桌面 Photoshop。随包本地 MCP 桥接使用 Node.js 18+，无需安装 npm 包。首次连接可能需要 macOS 自动化权限。
- **完整重建**额外需要 Python 和独立 PSD 解析依赖。使用 SAM2 时才需要准备它的运行环境与模型。复杂遮挡或背景的生成补绘取决于当前 Codex 会话可用的图像编辑能力。详见[完整重建流程](photoshop-layer-split/references/reconstruction.md)。
- macOS 提供本地 Apple Events 连接；Windows 提供 PowerShell / Photoshop COM 连接，尚待实机验证。桥接为本机 stdio 服务，`run_jsx` 只执行可信的本地脚本。

如果完整重建生成了对象，交付时会注明哪些图层是补全结果，以及是否存在字体近似或可见差异。
