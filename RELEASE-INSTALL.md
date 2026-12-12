# 安装电子木鱼

需要 **Windows 10/11**、**Node.js 20+** 和一款已安装的 AI 工具。选下面的一个入口。装完开个新对话，说「打开木鱼」。

[Codex](#codex) · [Claude Code](#claude-code) · [WorkBuddy](#workbuddy) · [DeepSeek Harness](#deepseek-harness) · [交给 AI 安装](INSTALL-FOR-AI.md)

## Codex

在终端运行：

```powershell
codex plugin marketplace add Vikingboat666/merit-vibe
codex plugin add merit-vibe@merit-vibe
```

在 Codex 审核 `merit-vibe@merit-vibe` 的钩子。桌面端打开 **设置 → Hooks**，CLI 输入 `/hooks`。审核完成后，开个新对话说「打开木鱼」。[Codex 钩子说明](https://learn.chatgpt.com/docs/hooks#plugin-bundled-hooks)

## Claude Code

直接在 Claude Code 输入：

```text
/plugin install merit-vibe --marketplace Vikingboat666/merit-vibe
```

然后新开会话说「打开木鱼」。也可以在终端执行 `claude plugin install merit-vibe --marketplace Vikingboat666/merit-vibe`。旧版若不认识 `--marketplace`，先用 `/plugin marketplace add Vikingboat666/merit-vibe` 添加市场，再执行 `/plugin install merit-vibe@merit-vibe`。

## WorkBuddy

打开 **专家·技能·连接器 → 技能 → 套件 → 添加市场**，粘贴：

```text
https://github.com/Vikingboat666/merit-vibe.git
```

在 `merit-vibe` 市场安装「电子木鱼」，然后在新任务里说「打开木鱼」。

## DeepSeek Harness

打开 **插件 → 添加插件**，粘贴这个发布链接：

```text
https://github.com/Vikingboat666/merit-vibe/releases/download/v0.6.0/dsh-merit-vibe-0.6.0.tgz
```

安装后按提示启用，再在新会话里说「打开木鱼」。使用独立 Web 客户端时，可用 `dsh plugin --profile web add` 加上同一个链接。

## GitHub 连接不顺时

在 [v0.6.0 Releases](https://github.com/Vikingboat666/merit-vibe/releases/tag/v0.6.0) 里下载对应附件：

- Codex、Claude Code、WorkBuddy 下载 `merit-vibe-marketplace-0.6.0.zip`。解压后把对应安装步骤中的市场地址换成解压目录的完整路径。
- DeepSeek Harness 下载 `dsh-merit-vibe-0.6.0.tgz`。在「添加插件」里填写下载文件的完整路径。
- `SHA256SUMS.txt` 可用来核对两个附件。

多个工具可以各装一次入口，共用同一只木鱼。旧版已可用的用户可以继续使用。切换原来从 ZIP 添加的市场时，可从宿主的插件设置中移除旧市场，再添加 GitHub 市场。各项设置和功德默认在 `~/.merit-vibe`。
