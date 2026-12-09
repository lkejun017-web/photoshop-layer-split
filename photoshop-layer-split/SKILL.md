---
name: photoshop-layer-split
description: 在桌面 Photoshop 中将扁平海报、漫画、电商图或照片重建为可移动主体、原生文字与干净背景的分层 PSD。支持基础拆层，也支持带 SAM2 可见像素提取、遮挡对象完整重建和独立 PSD 回读的完整重建。
---

## 选择处理方式

- 普通拆层请求使用下方基础流程。用适合画面的 Photoshop 选择、蒙版和修复方法，优先保留源图可见像素。
- 用户要求完整重建、移动遮挡对象后仍要保留完整形态，或指定 SAM2 和独立回读时，完成连接后读 [完整重建流程](references/reconstruction.md)。明确说明哪些对象用了生成补全。
- 输入可以是 Photoshop 当前文档或用户指定的图片。只在本轮独立工作目录处理，另存新 PSD。保存和验证使用工作副本，保留原图与已有产物。

## 首次连接

从本文件所在目录解析 scripts 路径。先找已有 Photoshop MCP 并读取当前文档。若工具缺失或失效，使用本包的 stdio 连接器。它通过 macOS Apple Events 或 Windows Photoshop COM 调用本地桌面 Photoshop。

1. 找 Node 18+，优先使用 PATH、Codex 随附 Node 或工作区运行时。在应用资源目录找 node 或 node.exe，在 PATH 或应用资源目录找 codex 或 codex.exe。若机器确实缺 Node，可从 Node.js 官方发行版下载与操作系统和架构匹配的 LTS 运行时到用户目录，按该版本的 SHASUMS256.txt 核对。脚本仅使用 Node 标准库。
2. 从稳定的已安装 skill 目录执行以下命令，按需替换两个可执行文件为实际绝对路径。先运行 doctor basic 检查本机 Photoshop，再用 status 读取活动文档。可直接用 run 执行本地 JSX；需要在 Codex 注册 MCP 时再运行 install。已有同名配置时先检查。
   ~~~sh
   node scripts/bridge.mjs doctor basic
   node scripts/bridge.mjs status
   node scripts/bridge.mjs install
   ~~~
   可通过 install 的最后一个参数传入 Codex CLI 的完整路径。本次会话未刷新工具时直接运行 `node scripts/bridge.mjs run "/absolute/path/task.jsx"` 继续处理。新会话可调用本连接器的 status、run_jsx。只运行你编写或已审阅的本地 JSX。
3. 其他支持本地 stdio MCP 的客户端可用 `node scripts/bridge.mjs config` 查看桥接配置示例，按客户端的配置格式填写。该命令只打印配置。需要桌面 Photoshop 与本地进程访问的流程适用于能运行本机桥接的环境。
4. macOS 自动化权限弹窗需要用户允许 Codex 控制 Photoshop。Windows 使用安装并启动的桌面 Photoshop，若 COM 未注册，先检查版本与安装。无活动文档时使用用户提供的图片路径或请其打开图片。

## 基础拆层

- 通过 Photoshop 打开指定图片，或读取当前文档。把当前合成外观在副本中导出一张等尺寸预览，检查尺寸、分辨率、色彩配置与画面。先列出对象、层叠顺序、文字原文及归属，特别标记跨对象间隙、头发、细线、半透明边缘和遮挡关系。
- 优先从源像素提取每个可见对象。按图选择对象选择工具、通道、钢笔路径、SAM 或 matting。简单插画可加载 scripts/cutout.jsx 后调用 exportCutout(rings, outputPNG)，rings 为外轮廓和内部孔洞的原图像素坐标列表，返回值是实际非透明内容左上角，可直接交给组装脚本。复杂边缘在 Photoshop 蒙版中细化。在深浅底上检查白边、黑边及相邻物体串色。
- 在单独副本重建无主体、无文字的完整背景。规则纹理用邻近区域、仿制或内容识别填充。遮挡的主体仅在缺失区补绘，保持原轮廓和可见像素；能调用图像编辑工具时传入参考图与限定区域。检查补绘的形状、纹理、位置和涂色。需要改变完整角色造型时保留可比较的版本，明确告知推测部分。处理失败可换方法、修边、重试。
- 可读文字按原文建立 Photoshop 文字层，移除下层旧字，匹配字体、字号、颜色和基线，随所属对象编组。裁断且不可辨认的文字保留原图图案。原图中的非文字装饰可独立成层。
- 可直接用 Photoshop 原生操作导出，或加载 scripts/assemble.jsx 后调用 assembleLayers(plan)。plan 包括 background（完整无字背景图片绝对路径）、output（新的 PSD 绝对路径）、layers（从后向前）。像素项使用 {type:"pixel", name, path, x, y}，path 指向单层透明 PNG，x/y 是非透明内容左上角；文字项使用 {type:"text", name, text, x, y, sizePt, color, font}，x/y 是基线原点，color 为六位十六进制颜色，font 是可选的 PostScript 字体名。背景须保留原画布、配置和分辨率。需要文字变形、蒙版或编组时在工作副本内完成，另存最终 PSD。
- JSX 驱动示例：在任务临时文件写入 `$.evalFile(File("技能绝对路径/scripts/assemble.jsx")); assembleLayers(实际计划对象);`，通过 run_jsx 或 run 执行。用 JSON 序列化填入路径与计划，避免手工转义。每个任务使用独立工作目录和新的输出文件名。

## 基础拆层验收与交付

重新打开磁盘上的最终 PSD，核对图层类型、透明度、文字内容和背景尺寸。在测试副本中逐组移动并隐藏对象、修改一处文字，观察是否有残影、空洞或重复文字。将全部可见时的合成图与原图对照，修复可见错位。可用时再用独立 PSD 解析器核验图层。交付 PSD 路径，说明补绘区域、近似字体和仍可见的差异。只清理本次任务创建的临时文件，保留原图及结果。
