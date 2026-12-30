# 路线图数据约定

使用项目根目录下的 .atlas/roadmap.yaml。编号稳定唯一。先按已确认计划提取最少阶段，避免把一次聊天当成一个里程碑。状态来自可核对的工作记录。只读入已存在的项目资料，不把绝对路径、Thread ID、账号或对话全文写进文件。

```yaml
project: Demo
goal: 在固定机位下比较两版结果。
next: 固定基线后制作对照。
stages:
  - id: F0
    title: 准备基线
    status: planned
    dependsOn: []
    outcome: 可复现的对照输入
    acceptance: 两次加载使用相同机位与曝光。
    tasks:
      - { id: F0.1, title: 固定机位, status: planned }
      - { id: F0.2, title: 记录参数, status: planned, dependsOn: [F0.1] }
  - id: D1
    title: 比较候选
    status: planned
    dependsOn: [F0]
    outcome: 同机位对照
    acceptance: 用户明确指出接受哪个版本及保留问题。
```

- 阶段依赖只引用阶段；子任务依赖只引用同阶段的子任务。并行分支只有在计划和资源允许时才能派发。不要根据编号或文件顺序推断依赖。
- planned 尚未开始，in_progress 有实际工作，implemented 有可核对产出，needs_review 在 note 中说明谁应判断什么，blocked 在 note 中写明障碍及解除条件。后两者均要求非空 note。
- rework 是返工要求。先读最近的 reviews，处理后写实际进度并重新提交。validated 需要 evidence 和所有直接前置验收通过。已有不一致会由 check 标明，保留源记录并汇报。
- implemented 和 needs_review 都会出现在验收中心。没有需要用户看的成果时不要制造审图节点。把技术检查的结果和人工审图分别写明。
- 可选 checklist 是非空字符串列表。artifacts 只用项目内真实、非空、无符号链接的相对路径。Markdown 上限 2 MiB，PNG/JPG/WebP/GIF 24 MiB，MP4/WebM 256 MiB，HTML 超过 2 MiB 至 128 MiB 只允许下载。交互脚本不在静态预览中执行。
- 同一路径的更新无需再次登记。项目外的大文件先在项目内记录引用说明，未经授权不复制或移动原件。自动评审意见可按项目需要记录在 assessments，每项含 reviewer、summary、evidence，不触发人工决定。

## 本机登记

仅当用户要求接入新项目时使用。先 check，再确认当前 Agent Atlas 开发服务的地址与本机登记列表一致。以下是默认地址，ROOT 是已核对的绝对目录。不要直接覆盖清单，注册后重新 list 验证。

```bash
URL=http://127.0.0.1:5173
curl --fail-with-body -H 'X-Atlas: local' "$URL/api/projects"
curl --fail-with-body -H "Origin: $URL" -H 'X-Atlas: local' --data-binary "$ROOT" "$URL/api/projects"
```

新建或变更路线图后运行 check，并核对实际项目的阶段与材料。若服务未运行，区分文件已就绪和项目已登记。

## 工作线

有 .atlas/project.yaml 时按 streams 中的 id 选线。main 使用原 .atlas/roadmap.yaml，其他线使用 .atlas/workstreams/<id>/roadmap.yaml。各文件 project 一致，goal 和 next 独立。artifacts 始终相对项目根，不能相对工作线配置目录。跨线关系见 .atlas/dependencies.yaml。soft 引用只提供协作信息。hard 由上游里程碑验收解除，指定 toTask 时允许先做下游的其他工作，但下游里程碑验收仍需上游通过。

## 研发任务表

在路线图旁的 tasks.yaml 用 groups 声明分支，每项含 id、name、file（项目根相对 Markdown 路径）、milestones（本线验收阶段编号数组）。可用 overrides 按任务编号替换归属。表头依次为 编号、子树 / 交付项、优先级、直接前置、进度、验收标准。优先级 P0～P2，直接前置用空格分隔，无前置用 —。进度使用待办、进行中、待验、原型已测、已实现、通过、受阻、需返工；通过须用 Markdown 相对链接指向证据。编号在整条工作线内唯一，允许跨分支依赖。
