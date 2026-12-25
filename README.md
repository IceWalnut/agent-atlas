# Agent Atlas

在 T3 Code 中讨论和开发，在 Atlas 中查看阶段、依赖与验收证据。

顶部项目按钮可以切换本地目录。点击阶段查看验收条件，点击前置阶段回溯依赖。暂不读取 T3 对话。

## 添加项目

1. 启动开发服务，点顶部的 **Agent Atlas → 添加已有目录**。支持 `~/workspace/demo`、`/mnt/d/Workspace/demo` 和标准 WSL 挂载对应的 `D:\Workspace\demo`。
2. 有 [路线图配置](.atlas/roadmap.yaml) 时默认显示路线图。点「文档」查看 Markdown 原文。没有配置则优先显示 README，可切换根目录及 docs、Docs_Claude、Docs_Codex 下的 .md 文件。
3. 当前项目约每 5 秒刷新一次，也可点顶部刷新按钮。项目清单存放在 WSL 的 `~/.config/agent-atlas/projects.json`。同一浏览器地址记住上次所选项目。移除只影响本机登记，保留项目文件。

本地服务只读取项目文件，每个文件上限 2 MiB。请在本机使用 `npm run dev`。静态构建仅展示 Atlas 自身，不能访问本地项目服务。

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
