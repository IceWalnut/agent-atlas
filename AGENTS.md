# Agent Atlas 开发约定

- 先读 README、docs/requirements.md 和 .atlas/roadmap.yaml。按本轮目标选最小可用改动，允许边用边调整。
- 路线图只在 .atlas/roadmap.yaml 中维护。改动涉及设计时更新 docs/architecture.md。状态含义见 docs/roadmap.md。
- 保持 TypeScript 严格检查，为局部变量标明类型。对外部数据做运行时校验，错误应指出来源和修复位置。
- 提交前运行 npm test 和 npm run build。界面改动还要检查窄屏、键盘操作和无效数据。说明实际验证范围。
- 不因代码写完或 Thread 结束就宣称验收通过。未经确认不派发任务，不提交真实对话、密钥或个人绝对路径。
