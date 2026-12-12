# 电子木鱼 Merit Vibe

任务完成时敲一下木鱼，按 token 用量调整木鱼大小与声音。今日功德常驻，任务提醒按工具折叠，点击返回对应对话。使用时无需另开页面或面板。

目前支持 Windows 10/11 桌面，需要 Node.js 20+。每个工具各安装一次入口，共用同一只木鱼和 `~/.merit-vibe` 数据。安装后新建对话，说「打开木鱼」。

首次安装前运行 `node --version`，确认主版本不低于 20。缺少 Node.js 时先安装并重开编程工具，让它读取新的 PATH；宿主内置的运行环境不一定能供其他插件调用。

打开 GitHub 仓库右侧的 **Releases**，在目标版本的 **Assets** 里按工具下载：

| 使用的工具 | 下载的文件 |
| --- | --- |
| Codex、Claude Code、WorkBuddy | `merit-vibe-marketplace-0.6.0.zip` |
| DeepSeek Harness | `dsh-merit-vibe-0.6.0.tgz` |

解压 ZIP 后，打开含有 `plugins` 和市场清单的目录。下面命令里的 `.` 就是这个目录。DSH 的 `.tgz` 直接交给插件管理器。两个附件的完整性可用 `SHA256SUMS.txt` 核对。

## Codex

在解压目录打开终端，添加市场后安装：

```powershell
codex plugin marketplace add .
codex plugin add merit-vibe@merit-vibe
```

首次安装后，在桌面端打开“设置 → Hooks”或输入框中的“Review hooks”；CLI 输入 `/hooks`。查看来源 `merit-vibe@merit-vibe` 的三项命令，它们调用本地插件内的木鱼脚本。审核并信任 `UserPromptSubmit`（开始任务）、`Stop`（处理完成）、`Interrupt`（处理中断），然后新建对话说“打开木鱼”。Codex 会跳过待审核的钩子。若以前装过开发版本，请在确认新版可用后停用旧木鱼入口。[Codex 官方钩子说明](https://learn.chatgpt.com/docs/hooks#plugin-bundled-hooks)

更新时先更新市场，再通过宿主插件管理器更新已安装插件；停用和卸载也在宿主内完成。功德数据默认保留。

## Claude Code

```powershell
claude plugin marketplace add .
claude plugin install merit-vibe@merit-vibe
```

新建对话或按 Claude 提示重载插件，然后说“打开木鱼”。可在 `/plugin` 的已安装列表启用、禁用、更新和卸载。

## WorkBuddy

打开“专家·技能·连接器 → 技能 → 套件”，点击市场列表右侧的“+ 添加市场”，在“市场源”填写解压目录的完整路径。选择 `merit-vibe` 市场，安装描述以“电子木鱼”开头的 `merit-vibe` 套件。在右上角“已安装”中管理，新建任务后说“打开木鱼”。

主安装流程不需要填写 WorkBuddy 的软件安装目录，也不需要修改它的内部文件。已经安装的套件可能只出现在“已安装”中。

## DeepSeek Harness

DSH 提供一个原生 bundle，将任务完成、点击跳转和木鱼管理一起安装。在官方桌面版左侧“插件 → 添加插件”中，填写本次提供的 `dsh-merit-vibe-0.6.0.tgz` 文件完整路径；看到“已安装”后，点击“立即启用”。只安装文件还不会加载插件。无需手动编辑配置或源码路径。

命令行使用对应客户端的官方命令，`web` 与官方桌面端的 `desktop` 配置各自独立：

```powershell
dsh plugin --profile web add ./dsh-merit-vibe-0.6.0.tgz
```

桌面端必须使用桌面应用自己的 dsh 命令，按宿主提示刷新或在任务结束后重启。不要用独立安装的 CLI 修改桌面应用管理的配置。新建任务后可要求“打开木鱼”；管理功能由 DSH 原生工具提供。

更新、停用和卸载通过 DSH 的插件管理完成。此前通过开发配置接入的旧测试版本应在空闲时迁移，避免与新 bundle 同时加载。

DSH 0.2.2-rc.1 的界面提示：第三方插件更新时先卸载，再安装新版本并启用；功德与未读保存在独立数据目录。CLI 的 `plugin add <新版包>` 原生更新路径也已在隔离环境验证。不要假设第三方插件会像官方内置插件一样显示“更新”按钮。

## 日常使用

支持简体中文、繁體中文、English、日本語、한국어。首次默认跟随 Windows 显示语言，未覆盖的语言显示英文。右键“语言 / Language”可切换，也可在工具中说“把木鱼切换到日语”。选项使用语言自称，切换会即时作用于这只共用木鱼，并在重开后保留。

Languages are shared across hosts. Change the display language from **Language** in the companion's context menu, or ask your coding tool to switch Merit Vibe to English, Chinese, Japanese or Korean.

- 收起木鱼：保留右下角图标，单击恢复，声音、计数和未读继续。
- 静音：只关闭声音，功德继续。
- 退出木鱼：关闭画面与图标，暂停声音、新功德和新提醒，历史保留。
- 打开木鱼：恢复显示与计数，不补记退出期间的任务。
- 浏览器全屏：自动隐藏同一屏幕上的木鱼和卡片，任务完成仍敲响，退出全屏恢复；主动收起的木鱼不会被自动拉回。

多个工具共用启停和声音设置。只在一个工具中禁用或卸载插件，不等于停用其他工具的入口；共享木鱼可单独退出。重新安装不会自动删除功德数据。

DSH 与已精确绑定终端的 Claude Code 支持“正在查看该会话时只敲击计功德”和“返回后清除该会话未读”。Claude 的多标签、分屏和无法确认的终端会保留提醒；Codex 和 WorkBuddy 暂时保留完成卡片。

更新后先“退出木鱼”，再从更新后的工具说“打开木鱼”，以加载新版桌面代码。正在运行的木鱼不会在任务过程中被强制重启。首次启动会把必需资源保存在功德数据目录的 `runtime` 中，因此卸载某个宿主入口不会删除其他工具正在使用的桌宠资源。

全屏避让已在独立 Chrome、Edge 中实测视频全屏和原生浏览器全屏状态，并部署到当前木鱼。普通最大化不隐藏；全屏中完成功德/未读保留且播放调用成功；退出不重放，主动收起不被撤销。Playwright 的 F11 输入未触发浏览器快捷键，该状态改由原生浏览器窗口全屏命令验证；多屏只完成分类组件检查，未进行物理多屏实测。

## 遇到问题

确认 Node.js 20+ 可用、插件已启用，Codex 的钩子已通过宿主审核；在已安装的木鱼技能中请求“检查木鱼状态”。缺少用量或无法确认目标对话时会保守保留提醒，不猜测任务、命令或功德。

