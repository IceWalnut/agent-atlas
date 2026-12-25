# Agent Atlas

在 T3 Code 中讨论和开发，在 Atlas 中查看阶段、依赖与验收证据。

当前原型读取[自己的路线图](.atlas/roadmap.yaml)。点击阶段查看验收条件，点击前置阶段回溯依赖。保存 YAML 后开发页自动更新。暂不读取其他仓库或 T3 对话。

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
