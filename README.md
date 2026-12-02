# Photoshop 拆层 · Codex skill

把 Photoshop 中打开的扁平图片重建为独立主体、可编辑文字和完整背景。安装包包含本地 MCP 连接器、透明抠图和分层 PSD 组装脚本。Codex 根据具体画面选择选区、修边和补绘方法。

## 新电脑安装

打开 Codex，把下面一句发给它：

> 请使用 skill-installer 从 GitHub 仓库 lkejun017-web/photoshop-layer-split 安装子目录 photoshop-layer-split 中的 skill。

安装后打开 Photoshop 和要处理的图片，在 Codex 新会话中输入：

> 使用 $photoshop-layer-split 连接本机 Photoshop，首次使用请配置随包 MCP；把当前图片的主体、可读文字和背景拆干净，补全遮挡，另存分层 PSD，并重新打开验证。

本地连接器使用 Node 18+，无需安装 npm 包。Codex 可复用已有 Node，或准备用户目录运行时。首次连接时可能需要允许系统自动化。macOS 路径已经过桌面 Photoshop 实测；Windows 路径使用 PowerShell 和 Photoshop COM，尚待 Windows 实机验证。复杂遮挡的生成补绘取决于当前可用的图像编辑能力和源图信息。

仅连接本机的 stdio 服务。run_jsx 可以执行本地 Photoshop 脚本，请审阅脚本来源。若要取消注册，执行 `codex mcp remove photoshop-layer-split`。
