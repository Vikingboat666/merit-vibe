# 验收记录

## v0.6.0 首发包验收

- 从最终市场 ZIP 解压安装至独立 Codex、Claude Code 和 WorkBuddy 配置。三个宿主通过各自的插件管理入口安装、启停并卸载。Codex 发现三条钩子，信任状态由宿主管理。
- 从最终 `.tgz` 安装到独立 DSH 配置，验证新版主任务判断、语言管理、加载图与插件卸载。
- 通过四个已安装入口分别提供成功完成事件。每轮增加一次功德并触发一次原生敲击。三个市场入口的重复事件未重新计数。这轮使用测试事件，音频检查覆盖系统播放调用。
- 共 43 项自动测试及四项 Windows 原生导航和桌宠回归通过。两个发布附件的 SHA-256 与校验清单一致。

## v0.6.0 功能验证

- 分别在 Codex、Claude Code、WorkBuddy 和 DeepSeek Harness 中完成真实会话任务，核对一次功德、一条完成记录和敲击反馈。失败、取消、重复事件与子任务用独立测试覆盖。
- 使用独立宿主配置验证插件安装、启停、更新和卸载。四个入口可共用一只桌宠。移除宿主插件后，木鱼仍可通过共享的运行资源退出，历史功德保留。
- Windows 原生回归覆盖提醒分组、重启保留、托盘恢复、切换五种界面语言、功德浮字和导航。Claude Code、WorkBuddy 与 DSH 的返回对话已验证，具体限制见 [兼容说明](INSTALL-TOOLS.md)。
- Chrome 和 Edge 已验证视频全屏避让，期间仍处理功德和未读。全屏结束后恢复显示，主动收起保持有效。多显示器仅覆盖组件测试。
- DSH 0.2.2-rc.3 移除了旧版的主任务判定接口。更新包改为查询活跃会话及其子任务归属。真实 DSH 会话调用了木鱼的语言管理工具，成功完成的一轮只增加一次功德。

## 重跑安装验收

Windows 上运行以下命令。四个宿主需要预先安装，测试会创建自己的配置和功德目录。

```powershell
npm test
npm run pack:release
node scripts/check-release-git.mjs ./dist/release-assets/merit-vibe-marketplace-0.6.0.zip
node scripts/check-release-runtime.mjs
node scripts/check-release-dsh.mjs ./dist/release-assets/dsh-merit-vibe-0.6.0.tgz
```

安装和桌面反馈回归使用测试事件。独立 Codex 配置中，新安装的钩子等待用户审核。音频验证覆盖 Windows 播放调用。
