# 验收中心

在本机开发服务中使用。提交发生在你点击操作并二次确认之后。Atlas 写入项目的 .atlas/roadmap.yaml。不要在保存期间让另一个进程并发重写它。

## 给阶段登记成果

以下字段加在已有阶段下。相对路径从项目根开始。使用普通文件，不使用符号链接。

```yaml
checklist:
  - 前后版本使用相同机位
  - 侧面和正面的差异都有结论
artifacts:
  - { type: markdown, title: 结论, path: docs/report.md }
  - { type: image, title: 正面, path: reports/front.png }
  - { type: html, title: 静态报告, path: reports/comparison.html }
  - { type: video, title: 回放, path: reports/demo.webm }
```

未提供 checklist 时直接使用 acceptance。没有登记材料时展示 evidence 文本。此时如果连 evidence 也没有，通过前必须填写依据。

- Markdown 和 HTML 静态预览上限均为 2 MiB。超过预览限制但不超过 128 MiB 的 HTML 可下载原件，下载副本不包含其他文件。仅打开来源可信的报告。Markdown 支持表格、外部网页链接和已登记的同阶段文档。HTML 仅展示清洗后的静态内容，可用内嵌样式与 data 图片。脚本、外部资源及嵌套页面禁用。
- PNG、JPEG、WebP、GIF 每张上限 24 MiB。多图可切换缩略图，点图片放大。视频支持浏览器可解码的 MP4、WebM，上限 256 MiB，完整下载后播放。
- 材料缺失或登记不合法时不能通过。重新打开可读取更新。文件版本使用大小和时间戳检测变化，不保存原始材料快照。

## 决策与评审意见

implemented、needs_review 进入待验收列表。通过需前置阶段通过、清单全部勾选。通过写 validated，返工写 rework，保存评价不改状态。后两项必须说明原因。提交历史保存在 reviews，包含时间、动作、勾选项、意见和版本。修订后由项目维护者重新提交 needs_review，保留历史。

未来美术总监 Agent 或其他评审者可以在阶段的 assessments 记录建议。以下仅为格式示例。

```yaml
assessments:
  - reviewer: 美术总监
    summary: 侧面光照不同，建议补拍后再比较。
    evidence: reports/comparison.html
```

建议只显示在决策区，不触发审批或调度。后续接入自动评审时，需另外定义领域知识、规范版本、证据要求和授权范围。当前为本机单用户工具，人工记录依赖本机信任，没有身份认证或防篡改审计。拥有仓库写权限的其他程序仍可直接编辑文件。

## 报告内的链接

Markdown 相对链接以当前文档为基准。已登记的同阶段材料可以直接切换。其他 Markdown、图片、静态 HTML、JSON、日志和部分源码在独立预览中只读打开，返回后保留验收表单。引用文件不参与验收版本计算，关键证据仍应单独登记。HTML 预览不会运行脚本或加载外部资源。

默认范围是当前项目目录。若实验图片在项目外，可在本机 `~/.config/agent-atlas/projects.json` 中为对应项目添加 `reviewRoots` 字段，值为只读目录的绝对路径数组。只添加确实需要的素材子目录，允许范围内的受支持文件均可读取。禁止符号链接、隐藏路径和未授权目录。引用图片上限 24 MiB，文本类文件上限 2 MiB。
