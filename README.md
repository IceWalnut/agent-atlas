# Agent Atlas

在 T3 Code 中讨论和开发，在 Atlas 中查看阶段、依赖与验收证据。

顶部项目按钮可以切换本地目录。点击阶段查看验收条件，点击前置阶段回溯依赖。可选择关联 T3 Thread，只读取运行元数据。

## 添加项目

1. 启动开发服务，点顶部的 **Agent Atlas → 添加已有目录**。支持 `~/workspace/demo`、`/mnt/d/Workspace/demo` 和标准 WSL 挂载对应的 `D:\Workspace\demo`。
2. 有 [路线图配置](.atlas/roadmap.yaml) 时默认显示路线图。点「文档」默认预览 Markdown，可切换原文、使用章节目录、跟随项目内的 Markdown 链接和返回上一份文档。没有配置则优先显示 README，可切换根目录及 docs、Docs_Claude、Docs_Codex 下的 .md 文件。
3. 当前项目约每 5 秒刷新一次，也可点顶部刷新按钮。项目清单存放在 WSL 的 `~/.config/agent-atlas/projects.json`。同一浏览器地址记住上次所选项目。移除只影响本机登记，保留项目文件。

浏览不会写入项目。确认提交人工验收或评价后，本地服务会更新该项目的 `.atlas/roadmap.yaml`。请在本机使用 `npm run dev`。静态构建仅展示 Atlas 自身，不能访问本地项目服务。

## 在 WSL 本地启动

已在 Node.js 26 和 npm 11 上验证。

```sh
npm ci --include=optional
npm run dev
```

打开终端显示的本地地址，默认是 [127.0.0.1:5173](http://127.0.0.1:5173)。运行 `npm test` 检查路线图，`npm run build` 做类型检查并构建静态快照。

## 设计入口

- [需求与试用场景](docs/requirements.md)
- [架构与技术选择](docs/architecture.md)
- [路线图维护和验收规则](docs/roadmap.md)
- [Agent 开发约定](AGENTS.md)

## 验收中心

从左侧「验收中心」或阶段详情打开。按清单核对成果后选择通过、要求返工或只保存评价。前置项未通过时仍可浏览和评价。所有提交需要人工确认，返工不会自动向 T3 发送消息。

[接入验收材料与评审建议](docs/reviews.md)

## 一个项目，多条工作线

当不同团队或 Agent 各自有里程碑、验收和交付节奏时，按[工作线配置示例](docs/workstreams.md)登记。打开多线项目会先进入项目总览。点工作线卡片查看独立路线图与验收队列，点交接箭头两端定位对应阶段或子任务。主对话在每条工作线内分别更换。

## 同一项目跨多次对话

一个长期工作项只登记一次。多个工作项共用一个仓库时，可以选择各自的工作目录，并在添加时填写简短的显示名。在左栏「项目主对话」粘贴当前本机 T3 链接或 ID。后续通过「更换」交接，旧主对话保留为历史链接。历史不参与轮询或并行计数。

未单独关联的阶段在详情与验收中心继承主对话。显式关联优先，移除最后一个阶段关联后恢复继承。主对话运行不代表某个阶段正在执行，进度仍由项目的路线图维护。

## 查看并行工作

在阶段详情粘贴本机 T3 的 Thread 链接、UUID 或 mcp:launch: 格式的 ID，点击「关联」。同一阶段可关联多个对话。左侧「并行概览」按对话去重，点击阶段编号返回详情。关联记录仅保存在 WSL 的 `~/.config/agent-atlas/threads/`，解除关联不会停止任务。

前台页面约每 10 秒查询一次，需要启动 Atlas 的环境能找到 `t3`。只调用 `t3 thread show --messages 0 --json`，不读取消息正文、不派发任务。项目显示「可开始」只说明依赖已验收，不检查硬件或文件占用。

## 在开发 Thread 使用 Agent Atlas Skill

Skill 与该仓库共享 TypeScript 校验器，需先按上文安装依赖。WSL 中在仓库根目录执行以下命令。若已安装，保留原有路径并检查它是否指向此目录。

```bash
mkdir -p ~/.agents/skills
ln -sT "$PWD/skills/agent-atlas" ~/.agents/skills/agent-atlas
node ~/.agents/skills/agent-atlas/scripts/atlas.ts list
```

在能识别该 Skill 的开发 Thread 中输入「$agent-atlas 核对当前工作项。每次阶段进度变化、交付材料或交接时同步 Atlas，保留人工验收记录。」只查进度时加「只读」。已有会话未发现新 Skill 时可以直接引用 [SKILL.md](skills/agent-atlas/SKILL.md)。它由开发 Agent 调用，不会后台监控对话或主动派发任务。

## 工作线间通信

[Agent Communication Skill](skills/agent-communication/SKILL.md) 由 T3 主对话调用。在 WSL 仓库根目录安装依赖后执行 `ln -sT "$PWD/skills/agent-communication" ~/.agents/skills/agent-communication`。需要带 node:sqlite 的 Node.js，已在 Node 26 验证。

在已绑定主对话中输入「$agent-communication 请与另一条工作线只读核对接口差异，直接交换证据并汇总分歧，不改工程。」工具只准备参数并保存本机记录，实际投递由 Agent 通过 T3 MCP 完成。只查路由时使用 routes 和 probe。

### 工作线自动注册

在已授权开发的 T3 主对话中调用 `$agent-atlas`，Skill 会根据工作项和分工执行注册。没有主对话时自动登记。遇到已有绑定先确认接续，运行中或等待人工的旧对话不接管。只读开局不会注册。需要当前 T3 提供 T3CODE_THREAD_ID，且本机可执行 t3。此机制由 Agent 调用，不是创建对话时运行的后台钩子。

只读查看全项目通信状态可执行 `node ~/.agents/skills/agent-atlas/scripts/atlas.ts routes "$ROOT"`。该命令不发送消息。

## 研发任务图

工作线内点「研发任务」查看分支列表，点「研发依赖图」查看全屏图。只有登记了分支任务表的工作线才显示入口。橙线表示跨分支依赖。可按分支、优先级、关联验收阶段和可开始状态组合筛选。展开列表项可在全图定位，双击图中节点可查看标准、上游、下游和证据。详见[接入任务表](docs/research.md)。
