# 给 AI 的 Merit Vibe 安装说明

在用户明确要求安装电子木鱼后使用这份说明。先识别当前请求的工具和执行环境，只安装用户指定的入口。桌宠需要本机 Windows 10/11 和 Node.js 20+。执行 `node --version` 检查环境。若当前会话在云端、无法使用用户的 Windows 桌面，或缺少前置条件，给出对应的[人工安装入口](RELEASE-INSTALL.md)并说明卡在哪一步。

## 选择宿主

### Codex

```powershell
codex plugin marketplace add Vikingboat666/merit-vibe
codex plugin add merit-vibe@merit-vibe
codex plugin list --json
```

检查安装结果。由用户在 **设置 → Hooks** 或 `/hooks` 审核 `merit-vibe@merit-vibe` 的钩子。审核状态待定时，告诉用户插件已安装、任务检测待审核。保持宿主的钩子审核流程。

### Claude Code

```powershell
claude plugin install merit-vibe --marketplace Vikingboat666/merit-vibe
claude plugin list --json
```

若当前版本缺少 `--marketplace`，依次执行 `claude plugin marketplace add Vikingboat666/merit-vibe` 和 `claude plugin install merit-vibe@merit-vibe`。按宿主提示重开会话或使用 `/reload-plugins`。

### WorkBuddy

使用 WorkBuddy 自带的市场界面。进入 **专家·技能·连接器 → 技能 → 套件 → 添加市场**，添加 `https://github.com/Vikingboat666/merit-vibe.git`，在这个市场下安装 `merit-vibe`。没有可用的本机界面时，请用户粘贴市场地址并完成该步，再继续检查启用状态。

### DeepSeek Harness

桌面使用 **插件 → 添加插件**，粘贴 `https://github.com/Vikingboat666/merit-vibe/releases/download/v0.6.0/dsh-merit-vibe-0.6.0.tgz` 并启用。确定用户使用的是独立 Web 安装时，可以执行：

```powershell
dsh plugin --profile web add https://github.com/Vikingboat666/merit-vibe/releases/download/v0.6.0/dsh-merit-vibe-0.6.0.tgz
```

桌面宿主的配置由桌面应用管理。需要重载时，请让当前任务自然结束，再按宿主提示重载。

## 确认木鱼可用

1. 核对所安装的是这个仓库的 `merit-vibe` 入口，且宿主已启用。已经有可用入口时，直接复用。发现已安装的是旧本地市场时，先告诉用户并等待他选择是否迁移。
2. 在新会话调用已安装插件的管理技能，或 DSH 的 `merit_vibe_control`，执行「打开木鱼」。用管理入口报告的结果确认木鱼是否已就绪。
3. 分别说明插件安装、钩子审核和桌宠运行各处于什么状态。用户可以等下一轮正常任务完成后看到敲击和「功德 +1」。

按宿主的官方管理入口安装。从本地附件安装时使用同一 GitHub Release 的文件并核对 `SHA256SUMS.txt`。宿主要求的信任、授权和配置选择交给用户。
