---
name: agent-atlas
description: 在 T3 Code 或 Codex 中接入 Agent Atlas、核对工作项进度、同步 .atlas/roadmap.yaml、登记验收材料。适用于已接入项目的阶段完成、受阻、返工、提交审阅、Persistent 检查点和 Thread 交接。只读开局只做核对，不代替人工验收或派发任务。
---

# Agent Atlas

保留项目自己的计划、实现、验证和交接流程。先完成项目要求的记录，再把有证据的变化投影到 Atlas。长计划、实验细节、失败过程留在项目文档，Atlas 只保留当前状态、精简清单、下一步和相对路径。

## 找对工作项

使用本 Skill 目录下的 scripts/atlas.ts。它随 Agent Atlas 仓库发布，使用该仓库已安装的依赖与 Node.js 22.18+。在 WSL 的默认安装命令如下，其他位置以当前 SKILL.md 所在目录为准。

```bash
ATLAS="$HOME/.agents/skills/agent-atlas/scripts/atlas.ts"
node "$ATLAS" list
node "$ATLAS" check "$ROOT"
```

从 list 或用户明确指定的目录确定 ROOT，使用绝对路径。对照当前项目规则、活跃工作项、交接入口和阶段编号。工作项可能是仓库下的子目录，T3 的 cwd、Thread 标题和 Git 根目录都不足以单独确定项目。同一仓库有多个候选时按工作项 ID 及产物路径核对，仍有歧义才询问。

- 只读开局、询问状态或仅核对时停在检查，不修改文件，不推进阶段。check 的 issues 非空时退出码为 1，区分历史遗留和本轮问题。
- 首次接入且已获授权时按 [数据约定](references/roadmap.md) 新建最小路线图，先确认没有现有文件。需要登记到本机时用 Atlas 的「添加已有目录」，或在已启动的本机 Atlas 服务上按该文档登记。已有项目不重复登记。
- 有 Mycelium 的项目先按项目规则读取最新 current.md、实施计划、验证结果及交接记录。Character Creator 的工作项位于 Godot 仓库的 kb/work 下。技术适配和用户视觉验收是不同节点，按最新计划区分。

## 多工作线

若 check 返回 streams，先按工作项、交付物和分工选择唯一工作线。全局输出使用 工作线/阶段，写入时用局部阶段编号。无法确定归属时只读。不要把其他线的工作写进主线或替换全局 next。文件位置与交接规则见 [数据约定](references/roadmap.md)。

```bash
node "$ATLAS" check "$ROOT" --stream "$STREAM"
node "$ATLAS" sync "$ROOT" --stream "$STREAM" "$PATCH_JSON"
node "$ATLAS" sync "$ROOT" --stream "$STREAM" "$PATCH_JSON" --apply
node "$ATLAS" check "$ROOT" --stream "$STREAM"
```

使用该线返回的 revision，仅同步该线。Character Creator 的角色编辑与运行时用 main，F1.0 皮肤库研究和后续样本用 skin-assets。即使旧交接文档只写了 F1.0，也先检查工作线。保留历史材料，不能将待确认提案当作已验收。不同线可独立更新，跨线依赖只在明确要求改变交接约定时调整。

## 同步一次有意义的变化

1. 读取目标阶段、依赖、子任务、最近返工意见和实际证据。比较交接记录与产物，Thread 结束、代码提交和用户接受是三件事。没有变化就不写。
2. 开工、停工、完成可验证产物、交付审阅、阶段切换或会话交接时同步。Persistent 模式按实际检查点同步，不按每条消息或每次工具调用写入。并行开发由负责汇总的 Agent 写同一份路线图，其他 Agent 提供证据。
3. 以 check 返回的 project、revision 和已有阶段 ID 构造一份 JSON。只传变化字段。支持 next、status、note、evidence、tasks 与 addArtifacts。先预览，核对项目、阶段和差异后，按用户已经授权的范围应用同一份补丁。无须为常规同步重复请求授权。

```bash
node "$ATLAS" sync "$ROOT" "$PATCH_JSON"
node "$ATLAS" sync "$ROOT" "$PATCH_JSON" --apply
node "$ATLAS" check "$ROOT"
```

示例补丁（替换为本轮的真实值，材料文件必须已存在）：

```json
{
  "project": "Demo", "stage": "F0", "revision": "从 check 读取",
  "status": "in_progress", "next": "补测反例，确认回退行为。",
  "tasks": [{"id":"F0.2","status":"implemented","evidence":"docs/baseline.md"}],
  "addArtifacts": [{"title":"基线报告","type":"markdown","path":"docs/baseline.md"}]
}
```

4. 写入后复读目标段或查看差异。若版本改变，重新读最新记录并重算需要的改动。若证据冲突、材料越界或依赖错误，报告具体问题，不以全量覆盖或降级既有验收解决。新建阶段、修改依赖、清单或结构时才用项目规定的编辑工具做局部补丁，按数据约定校验。
5. 回复聚焦实际成果、阻塞与下一步。需要用户验收才指出具体材料和判断问题。不要虚构运行时长、成本、子任务负责人或验收结果。

## 权限与验收

- 保留原有 reviews、assessments、手工状态和证据。Agent 不代签人工验收，不用其他项目的结果或旧版本截图替代本轮证据。已明确的用户结论可注明来源与版本，但不伪造人工历史。当前工具不写 validated 或 rework。
- planned 由 Atlas 计算可开始或等待，不能把 ready、waiting、running 写进 YAML。阶段已实现仍需区分技术验证与人工判断。具体状态见数据约定。
- 主 Thread 负责长期交接，阶段单独绑定优先。切换对话不会改变工程身份。仅在用户要求时更换绑定。同步不启动 Thread、购买资源、上传文件、提交或推送。
