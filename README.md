# Merit Vibe · 电子木鱼

活都交给 AI 了，攒功德这事儿也拜托它吧。

AI 每做完一件事，桌面上的木鱼就「笃」一声。你的功德 +1。

> [!IMPORTANT]
> **木鱼完全在本机运行。** 功德、提醒和设置都留在你的电脑上。木鱼不会把你的代码、提示词或 AI 回复上传到外部服务。

## 目前支持的 AI 工具

- Codex
- Claude Code
- WorkBuddy
- DeepSeek Harness

## 安装

需要 **Windows 10/11** 和 **Node.js 20+**。选你用的工具，在宿主里直接装：[Codex](RELEASE-INSTALL.md#codex) · [Claude Code](RELEASE-INSTALL.md#claude-code) · [WorkBuddy](RELEASE-INSTALL.md#workbuddy) · [DeepSeek Harness](RELEASE-INSTALL.md#deepseek-harness)。装完对 AI 说「打开木鱼」。

也可以把这段话复制到你正在用的本机 AI 工具里：

```text
帮我把电子木鱼 Merit Vibe 装到当前工具。请先读 https://github.com/Vikingboat666/merit-vibe/blob/main/INSTALL-FOR-AI.md，按里面的步骤安装并检查木鱼能否打开。需要我审核时告诉我。
```

[给人看的安装指南](RELEASE-INSTALL.md) · [给 AI 的安装说明](INSTALL-FOR-AI.md)

每个工具各安装一次，共用一只 Windows 桌宠、功德和设置。Codex 首次安装和钩子更新后需要在宿主里审核。

共享数据默认在 `~/.merit-vibe`。自定义 `MERIT_VIBE_HOME` 时，各宿主使用同一路径。

界面支持简体中文、繁體中文、English、日本語、한국어，默认跟随 Windows 显示语言。右键“语言 / Language”可选择语言，也可以对工具说“把木鱼切换到英文”。四个工具共用选择，运行中的木鱼会即时更新。未覆盖的系统语言回退到英文。语言规则、参考项目与维护方法见 [I18N.md](I18N.md)。

Display languages include English, Simplified Chinese, Traditional Chinese, Japanese and Korean. Use the companion's **Language** menu or ask your coding tool to change Merit Vibe's language. The preference is shared across all hosts.

## 日常使用

提醒按工具折叠，同一对话的多次完成合并，点击返回对应对话；独立的 × 关闭该对话提醒。无法确认跳转成功时保留提醒。DSH 和已精确绑定终端的 Claude Code 支持当前对话免卡片与返回后自动清除。Claude 多标签、分屏或未确认的终端会保留提醒。Codex 与 WorkBuddy 的当前对话识别仍受宿主接口限制。

| 操作 | 画面 | 声音与功德 |
| --- | --- | --- |
| 收起木鱼 | 保留右下角木鱼图标，单击恢复 | 声音、计数、未读继续 |
| 静音 | 保持显示 | 仅关闭声音，计数继续 |
| 退出木鱼 | 关闭木鱼及右下角图标 | 暂停声音、新功德、新提醒，历史保留 |
| 打开木鱼 | 恢复显示与使用 | 不补记退出期间任务，不重放旧敲击 |
| 浏览器全屏避让 | 同屏自动隐藏，退出全屏恢复 | 声音、计数、未读继续 |

也可对工具说“查看功德 / 收起木鱼 / 退出木鱼 / 静音”。退出某个编程工具、禁用某个宿主入口，不会自动关闭其他工具仍在共用的木鱼。卸载保留功德数据；更新后从新版入口退出并重开木鱼，加载新的桌面代码。

## 兼容与数据

Claude Code 可唤回已绑定的原终端，原终端关闭后恢复同一会话；Windows Terminal 目前支持只有一个控制台的窗口。多标签、分屏及编辑器集成终端无法精确定位时保留提醒。各工具的完成判断、用量口径与导航边界见 [INSTALL-TOOLS.md](INSTALL-TOOLS.md) 和 [ADAPTERS.md](ADAPTERS.md)。

功德表示宿主报告一轮成功完成，不代表代码通过验收。失败、取消、子任务和重复事件不额外计数。用量缺失时显示未知，token 统计不能作为账单。

为了显示提醒和返回对话，木鱼会在本机保存会话标识、任务标题等必要信息。功德记录不保存提示词、AI 回复或代码正文。AI 工具本身按各自的规则处理模型请求。

素材来源见 [素材鸣谢](THIRD-PARTY-NOTICES.md)。桌宠支持 Windows。使用各宿主的验证范围见 [验收记录](ACCEPTANCE.md)。

## 开发和验收

```powershell
npm test
npm run pack:release
node scripts/check-release-git.mjs
node scripts/check-release-runtime.mjs
node scripts/check-release-dsh.mjs
```

`npm run pack:release` 在 `dist/release-assets` 生成插件市场 ZIP、DSH `.tgz` 和 SHA-256 校验清单。安装验收脚本可使用隔离宿主配置和测试事件检查安装、任务完成与桌宠反馈。

原生桌宠回归入口：`npm run test:pet-lifecycle`、`npm run test:pet-startup`、`scripts/check-pet-tray.ps1`、`scripts/check-pet-interactions.ps1`、`scripts/check-fullscreen.ps1`。测试只操作自己的临时木鱼与数据。
