# 四工具入口与兼容边界

新安装使用 [安装指南](RELEASE-INSTALL.md) 中的预构建插件包。Codex、Claude Code、WorkBuddy 共用插件市场 ZIP，DSH 使用同版本原生 `.tgz` 包。各宿主管理自己的安装位置，默认共用 `~/.merit-vibe`。

桌宠需要 Windows 10/11 与 Node.js 20+。在首次打开前检查 `node --version`；安装 Node 后应重开宿主，让它读取新的 PATH。宿主内部运行环境只用于开发验收，不作为普通用户的通用安装前提。

## 本轮验证的宿主

| 宿主 | 验证版本 | 0.6.0 分发验证 |
| --- | --- | --- |
| Codex | 0.166.0-alpha.6 | 原生 Git 市场安装/启停/更新/移除，3 个钩子与管理 Skill 发现；未自动写入信任 |
| Claude Code | 2.1.317 | 市场安装/启停/更新/移除；真实 CLI 任务加 1 功德，点击木鱼在新终端恢复同一会话 |
| WorkBuddy | 本机桌面 5.9.3，内置引擎 2.165.0 | 市场安装/启停/更新/移除；从桌面「套件」安装、真实任务计数、点击返回该任务 |
| DSH | 0.2.2-rc.1、0.2.2-rc.3 | 原生包安装/更新/移除；在桌面启用，前台完成敲击，后台完成留卡片，点击回到目标会话 |

表中版本为本机实测版本。安装、升级与卸载使用独立宿主配置；真实任务另行在日常宿主中运行，分别检查敲击、功德、未读和点击返回。逐项证据见 [验收记录](ACCEPTANCE.md)。

## 完成与提醒

所有工具的每个主任务成功轮次增加 1 功德。token 只影响敲击尺寸和声音，不影响功德数量。失败、取消和重复事件不会加功德；无法确认用量时记未知。

- Codex：`UserPromptSubmit`、`Stop`、`Interrupt`；使用匹配的 rollout 完成状态和累计用量差值，不重复加缓存/推理子项。必须由用户完成 hooks 审核。`codex://threads` 返回对应对话；系统没有精确显示回执，按系统成功接收请求处理。
- Claude Code：`SessionStart` / `SessionEnd` 建立终端绑定，`UserPromptSubmit` 维持木鱼，`Stop` 处理完成；按 session/prompt 去重，不计 `SubagentStop`。读取当前 prompt 的唯一模型响应用量；其他 Stop 钩子可要求继续，本插件无法获得其他钩子的最终裁决。
- WorkBuddy：只计 `FinalStop` 且 `final_stop_reason=completed` 的主会话，按 session/generation 去重；中间 Stop、取消、失败和不完整身份不计。读取当前 generation 的唯一响应 total，不重复加缓存子项。
- DSH：监听原生 `session/event`，只有根 agent 的实时成功 turn 且有模型响应才计数；按 session/turn 去重，不重放历史。用量采用宿主 `totalTokens`；任一响应缺失用量则为未知。

提醒读取宿主的标题元数据，缺失时显示未命名任务，不拿文件路径冒充标题。按工具折叠、一次展开一组；同一对话多次完成合并，未读持久化。跳转与 × 关闭分开。

## 点击返回

DSH 通过原生客户端选中精确对话，并同时验证新鲜焦点状态与 Windows 前台；两者成立才清除对应提醒。主对话正在前台查看时只敲击、发声和计数；手动返回后自动清除。失焦、其他对话、状态过期或不确定时保留提醒。

WorkBuddy 使用固定 `workbuddy://chat/<UUID>`，并确认注册的唯一宿主主窗口进入前台；尚无精确选中回执。Codex 使用官方对话协议。两者尚无可靠的精确当前对话接口，不依据标题或目录猜测免提醒状态。

Claude Code 优先返回已绑定的原终端，校验 Claude 进程启动身份和窗口归属；原终端已关闭时，在原工作目录执行 `claude --resume <同一 session_id>`。相同会话的 SessionStart 与前台窗口确认后才清除提醒。支持普通控制台及只有一个控制台的 Windows Terminal；多标签、分屏、编辑器集成终端或窗口歧义时保留提醒。

已绑定的 Claude 会话处于前台时，任务完成仍敲击计功德，卡片可免提示；手动返回也会清除该会话的未读。判断同时校验 session、进程启动身份、会话切换登记和实际前台终端窗口。会话已结束、登记缺失或窗口不确定时保留提醒。

所有导航在独立进程执行，等待期间木鱼仍可拖动和展开其他工具组；失败/超时保留提醒，重复点击不会重复启动。跳转本身不计功德。

## 更新、停用和卸载

从宿主自己的插件管理器更新、停用、移除；更新后新建对话或按宿主提示重载，再从新版入口退出并重新打开木鱼。正在运行的桌宠复用原进程，不在任务过程中强制重启。

共享桌宠的必需运行资源复制到功德目录下按内容区分的 `runtime` 中，不依赖某个宿主缓存长期存在。移除一个宿主入口不停止其他宿主，数据默认保留；要暂停整只木鱼使用“退出木鱼”。重新开启不补记退出期间任务。

以前本机开发配置的安装方式保存在 [INSTALL-LEGACY.md](INSTALL-LEGACY.md)。DSH 旧绝对路径条目与新 bundle 同时加载会造成重复订阅。本机已在任务结束后备份原配置、移除旧木鱼条目，在官方界面安装并启用 0.6.0，宿主随即加载新版。

## 官方依据

- [Codex 插件与市场](https://developers.openai.com/plugins/build/plugins)
- [Claude Code 插件管理](https://code.claude.com/docs/en/discover-plugins)
- [WorkBuddy 插件](https://www.codebuddy.cn/docs/workbuddy/Plugins)
- [DSH bundle 打包与安装](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.md)

