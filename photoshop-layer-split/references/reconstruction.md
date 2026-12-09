# 完整重建

完整重建用于需要移动遮挡物、编辑原生文字并独立核验 PSD 的任务。使用本 Skill 的 Photoshop 桥接和导出脚本。下面的命令从 Skill 根目录运行，所有任务文件使用本轮工作目录内的绝对路径。

## 环境与输入

- 先确认桌面 Photoshop 可用。优先复用环境已提供的视觉分析、图像编辑能力和本地 Photoshop MCP。仅在存在实际补全目标或背景修复需要生成时，才检查相应图像编辑能力。所需能力缺失时明确说明影响，只有用户接受时才改交基础拆层结果。
- 完整重建工具使用 Python 3.11 或 3.12，安装 `scripts/requirements-full.txt`。使用 SAM2 时安装 `scripts/requirements-sam.txt`（包含基础依赖和 Matting）及下述 SAM2。使用 Photoshop 蒙版作为可见像素提取器时，只需要基础 Python 依赖。安装在独立虚拟环境中，可在后续任务复用。
- 把当前合成导出为方向和坐标已固定的 RGB 或 RGBA PNG，保留尺寸、分辨率和可兼容的 ICC 配置。工作坐标全部使用该 PNG 的原始像素。用相同色彩空间处理背景和对象候选。保留原文件，另建本轮工作目录，所有临时文件均在其中产生。
- 视觉分析和生成所用参考只来自本次原图及用户明确给出的参考。每个对象单独登记位置、状态和附着部件，依据当前图片建立计划。

运行环境诊断时替换为实际 Python 路径：

```sh
node scripts/bridge.mjs doctor full --python /absolute/path/to/python
node scripts/bridge.mjs doctor sam2 --python /absolute/path/to/python --checkpoint /models/sam2.1_hiera_tiny.pt
```

诊断会检查模块可发现性、PyTorch 后端是否可用及检查点文件是否存在。图像编辑能力在当前会话内确认。开始生产前仍需核对模型校验值，并用实际输入验证蒙版质量。

### SAM2 环境

如已有可用模型，直接复用。首次配置可从 [Meta 官方 SAM 2 仓库](https://github.com/facebookresearch/sam2) 安装以下已验证的版本，命令使用无 CUDA 扩展的安装路径。

```sh
python -m pip install -r scripts/requirements-sam.txt
SAM2_BUILD_CUDA=0 python -m pip install "sam-2 @ git+https://github.com/facebookresearch/sam2.git@2b90b9f5ceec907a1c18123530e92e794ad901a4"
```

在 PowerShell 中先运行 `$env:SAM2_BUILD_CUDA = "0"`，再运行对应的 `python -m pip install` 命令。

下载官方 [SAM 2.1 tiny 检查点](https://dl.fbaipublicfiles.com/segment_anything_2/092824/sam2.1_hiera_tiny.pt) 到可复用的模型目录。SHA-256 为 `7402e0d864fa82708a20fbd15bc84245c2f26dff0eb43a4b5b93452deb34be69`。先用 CPU 验证。已有适配的 PyTorch 后端时可使用 `--device mps` 或 `--device cuda`。Windows 路径用已启动的 Photoshop COM，参考 SAM2 上游的 Windows 安装说明核对依赖。

## 1. 冻结对象、文字和叠放顺序

从原图登记最小可独立移动的**完整对象**。属于同一对象的细边、挂带、肩带和附件保留在同一个实例内。不同位置、展示状态或视角分别处理。逐字转录真实可读字符串，复查低对比和半透明字样、艺术字、文字型 Logo、小号英文、注册标记。纯图标等独立图形作为像素对象。直接印在物体上且没有独立编辑价值的纯图案随物体保留。

在运行分割前写好 `scene.json` 中的 `entries`、从后向前的 `backToFront` 和 `occludes`。只有确认前景实际盖住另一可独立对象，才登记该边。边的前景必须位于下层对象前方。覆盖身份不明确时先回看原图厘清。一个对象被多个前景遮挡时按同一目标处理。输出实例和图层顺序发生实质改变时，基于修订计划重新检查受影响的蒙版和补全。

## 2. 提取源图可见区域

在画面上为每个像素对象标注正点、竞争物体负点及包含完整外沿的粗框。粗框是提示，可以越过视觉边缘。用一张原图编码提取各对象。

```sh
python scripts/segment.py /run/scene.json /models/sam2.1_hiera_tiny.pt /run/sam
```

对柔边可加 `--matting-radius 2`，按实际分辨率调整。局部重跑用 `--only 对象ID` 和新输出目录。检查输出 `report.json` 将各对象映射到实际蒙版，确认细边和附件完整、无前景串色、软边在深浅底上合理。SAM 分数仅用于排序候选。必要时修订外沿正点与相邻对象负点再分割。也可用经过复核的 Photoshop 原图蒙版；不得宣称实际运行了 SAM2。

每项像素对象和文字都需要全画幅灰度 `visibleMask`。文字蒙版用于确认遮挡和清理旧字，PSD 用 Photoshop 原生文字重建。在原位查看合成，检查同一前景像素是否被误归给两个对象，尤其是物体交界和覆盖式文字下方。无法判断归属的位置回到画面复核。

## 3. 只补全有证据的遮挡对象

每个 `occludes[].behind` 是一个补全目标。没有遮挡目标时跳过对象生成。对目标分别调用可用图像编辑能力，要求生成当前实例的**完整形态**，保留其视角、光照、姿态和附着部件。为每个目标记录唯一任务 ID、工具或模型和来源。把候选对齐回原画布并转为全画布 RGBA PNG。透明输出可直接取 Alpha；纯色键背景可用确定性去色转 Alpha，检查边缘。

对照可见蒙版核对样式、位置和形态，并把其他前景移开看候选是否完整。目标最终只交付一个完整透明对象层，原图可见蒙版用于定位与验收。在交付说明里标出这一层来自生成，原先可见部分也可能随候选有变化。无遮挡对象由源图像素和已验收蒙版生成图层。

## 4. 重建背景和文字

检查各可见前景蒙版的并集，制作覆盖主体、原字、残影和待修复区域的背景恢复蒙版。纯色、渐变和规则纹理优先用确定性重建；照片或复杂插图缺失区域按画面选择内容识别填充或生成编辑。提交全画布 RGBA 背景候选，脚本只替换背景恢复蒙版覆盖的区域。逐个移开前景检查旧字、残影和补缀。

文字按原文重建为一条字符串一个 Photoshop 原生文字层，匹配字体、字重（使用具体 PostScript 字体名）、字号、颜色、基线及可用的混合模式。记录近似字体与不能原生复现的效果。文字层按场景顺序叠放；移动时需要绑定文字和对象的情况，只有两者的叠放关系允许时才用 Photoshop 编组。

## 5. 组装、复核和交付

```sh
python scripts/reconstruct.py prepare /run/scene.json /run/assets /run/design.json
python scripts/reconstruct.py driver /run/design.json /run/draft.psd /run/build.jsx
node scripts/bridge.mjs run /run/build.jsx
python scripts/reconstruct.py verify /run/design.json /run/draft.psd
```

也可用已连接的 Photoshop MCP 的 `run_jsx` 运行 `build.jsx`。组装由 Photoshop 原生完成。独立解析会验证画布、顺序、层组、文字及像素图层的坐标、可见 RGB 和透明通道；这一步不能判断候选是否符合源图的语义。

重新打开草稿，在副本中逐组移动及隐藏对象，修改一处文字，检查遮挡部位、背景和文字是否真实可编辑。将复位后的合成预览与源图对照，检查对齐、画面边缘、字体和补全偏差。如为安全保存而使用工作目录内草稿，验证通过后把 PSD 发布到用户指定的新路径，再核对最终文件。源图、用户已有文件和其他任务目录原样保留。仅清理本轮临时文件；用户要求留证据时可交付相应文件。说明生成对象、近似字体、显著差异和实测结果。

## scene.json 示例

路径以计划文件所在目录为基准，也支持绝对路径。蒙版是与原图同尺寸的 8 位灰度 PNG。像素层的坐标由 Alpha 非零边界确定。文字的 `x/y` 是基线坐标，`sizePt` 是点。支持 `normal`、`multiply` 和 `screen` 混合，透明度以 0–100 表示。

```json
{
  "source": "source.png",
  "backToFront": ["product", "title"],
  "occludes": [{"front": "title", "behind": "product"}],
  "backgroundRepairMask": "repair.png",
  "backgroundCandidate": "background-rgba.png",
  "entries": [
    {
      "id": "product", "type": "object", "name": "商品",
      "visibleMask": "product-visible.png",
      "sam": {"box": [45, 55, 490, 440], "points": [[120, 190], [185, 95]], "labels": [1, 0]},
      "completion": {"path": "product-complete-rgba.png", "taskId": "product-1", "provenance": "实际使用的模型及版本"}
    },
    {
      "id": "title", "type": "text", "name": "标题",
      "visibleMask": "title-mask.png", "text": "商品标题",
      "x": 52, "y": 105, "sizePt": 24, "color": "FFFFFF", "opacity": 85
    }
  ]
}
```

先写结构与分割提示，再生成并核对文件路径。无遮挡对象省略 `completion`。非文字前景图形使用 `type: "object"`。运行 `prepare` 时，所有引用文件必须已经生成并经过检查。
