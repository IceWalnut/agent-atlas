# 多工作线配置

工作线代表长期工作方向，换 Agent 或接续对话无需换线。项目总览和全局依赖图的验收中心汇总所有工作线，进入某条工作线后只显示该线的材料。先进入工作线，在左侧「工作线主对话」关联 T3。阶段的直接绑定优先。没有绑定的专项不会继承另一条线的对话。

## 从已有项目开始

保留主线 .atlas/roadmap.yaml。先建 .atlas/workstreams/skin-assets/roadmap.yaml，再写 .atlas/project.yaml 启用，最后添加交接关系。只有主线的旧项目无需调整。每份路线图使用相同的 project，各自维护 goal、next 和 stages。材料路径仍从项目根计算。迁移前备份原文件，移动阶段时保留任务、证据和人工记录，并同步修改所有依赖。

新增专项时，先准备该线的路线图，再登记工作线，最后添加涉及它的交接。如果清单先写入而专项路线图暂缺，Atlas 会提示缺少的文件，保留其余工作线供浏览。缺失上游的强依赖显示受阻。文件齐备后自动刷新。验收写入和 Skill 同步要求所有工作线就绪。

项目清单示例

```yaml
project: Demo
goal: 制作和接入可复用资产
streams:
  - { id: main, name: 编辑器, owner: Agent 1 }
  - { id: skin-assets, name: 皮肤库, owner: Agent 2 }
```

main 必须排第一。其他 ID 以小写字母开头，使用小写字母、数字和短横线。文件内用局部编号，例如 M1。全局查询使用 skin-assets/M1。重复编号可跨线使用，局部编号不能包含斜杠。

## 声明交接

可选的 .atlas/dependencies.yaml 示例如下。主线 F1 和专项 M1、M2 需实际存在，A02、A09 是 F1 的子项。

```yaml
- {from: main/F1, fromTask: A02, to: skin-assets/M1, kind: soft, title: 接口说明}
- {from: skin-assets/M2, to: main/F1, toTask: A09, kind: hard, title: 资产交付}
```

实线表示强依赖。上例中主线可提前推进其他工作，A09 和 F1 最终验收等待专项 M2 通过。不指定 toTask 时整个阶段等待。虚线只传递参考信息，不改变进度。强依赖必须引用上游阶段，不能形成循环。

## 更新进度

运行 `node ~/.agents/skills/agent-atlas/scripts/atlas.ts check "$ROOT"` 查看全局，再用 `check "$ROOT" --stream skin-assets` 取该线的版本号。用 `sync "$ROOT" --stream skin-assets "$PATCH_JSON"` 预览，核对后追加 `--apply`。同步只改本线，历史主对话和机器路径不写入项目。手工维护新增工作线时也要校验全局依赖。
