/**
 * 文档模板(7.5):模板 = `.yanzhi/templates/` 里的 .md,文件名即模板名。
 * 新建文档正文 = 模板原文,首行恰为 H1 时剥离——砚知文档标题由文件名承担
 * (9.2,标题输入框独立于正文),空白新建的正文不含 H1,模板建出的也要同构;
 * H2 及以下层级是模板正文骨架,原样保留。
 */

export function templateToContent(md: string): string {
  const m = /^# [^\n]*(?:\n|$)/.exec(md);
  if (!m) return md;
  // 剥离 H1 行 + 其后紧邻空行(模板常见「# 标题\n\n正文」形态)
  return md.slice(m[0].length).replace(/^\n+/, "");
}

export interface TemplateSkeleton {
  id: "meeting" | "weekly" | "reading" | "project" | "decision" | "idea";
  name: string;
  description: string;
  content: string;
}

/** 首次使用模板时的本机内置骨架;不联网、不自动写入,用户点击才创建。 */
export const TEMPLATE_SKELETONS: TemplateSkeleton[] = [
  {
    id: "meeting",
    name: "会议纪要",
    description: "议题、决议与责任人一目了然",
    content: [
      "## 基本信息",
      "",
      "- 时间:",
      "- 地点 / 会议链接:",
      "- 参会人:",
      "- 关联项目:[[项目名称]]",
      "",
      "> [!INFO] 会前准备",
      "> 把议题和背景材料补在下方,会上聚焦结论、责任人与截止时间。",
      "",
      "## 议题与讨论",
      "",
      "### 议题一",
      "",
      "- 背景:",
      "- 讨论要点:",
      "",
      "## 决议",
      "",
      "| 结论 | 负责人 | 截止时间 |",
      "| --- | --- | --- |",
      "|  |  |  |",
      "",
      "## 待办",
      "",
      "- [ ] ",
      "",
    ].join("\n"),
  },
  {
    id: "weekly",
    name: "周报",
    description: "进展、数据、风险与下周计划",
    content: [
      "## 本周进展",
      "",
      "- ",
      "",
      "## 关键数据",
      "",
      "| 指标 | 本周 | 上周 | 变化 |",
      "| --- | ---: | ---: | ---: |",
      "|  |  |  |  |",
      "",
      "## 问题与风险",
      "",
      "> [!WARNING] 需要支持或存在延期风险时填写",
      "> 影响范围:",
      "> 建议方案:",
      "",
      "## 下周计划",
      "",
      "- [ ] ",
      "",
      "## 相关文档",
      "",
      "- [[上周周报]]",
      "",
    ].join("\n"),
  },
  {
    id: "reading",
    name: "阅读笔记",
    description: "摘录、思考与可落地的行动",
    content: [
      "## 文献信息",
      "",
      "- 标题:",
      "- 作者:",
      "- 出版 / 年份:",
      "- 所属书单:[[阅读清单]]",
      "",
      "## 一句话概括",
      "",
      "## 核心观点",
      "",
      "- ",
      "- ",
      "",
      "## 重要摘录",
      "",
      "> 摘录原文,并注明页码或章节。",
      "",
      "## 我的思考",
      "",
      "- 与已有认知的冲突或印证:",
      "- 可以迁移到哪些场景:",
      "",
      "## 后续行动",
      "",
      "- [ ] ",
      "",
    ].join("\n"),
  },
  {
    id: "project",
    name: "项目计划",
    description: "目标、里程碑与风险依赖",
    content: [
      "## 目标与范围",
      "",
      "> [!INFO] 一句话说清要达成什么,以及明确不做什么",
      "",
      "## 里程碑",
      "",
      "| 阶段 | 交付物 | 计划时间 | 状态 |",
      "| --- | --- | --- | --- |",
      "|  |  |  | 待开始 |",
      "",
      "## 任务清单",
      "",
      "- [ ] ",
      "",
      "## 风险与依赖",
      "",
      "> [!CAUTION] 外部依赖、阻塞项与应对预案",
      "",
      "## 相关资料",
      "",
      "- [[项目主页]]",
      "",
    ].join("\n"),
  },
  {
    id: "decision",
    name: "决策记录",
    description: "背景、方案对比与结论",
    content: [
      "## 背景",
      "",
      "## 待决问题",
      "",
      "## 方案对比",
      "",
      "| 方案 | 优点 | 代价 | 适用场景 |",
      "| --- | --- | --- | --- |",
      "| 方案 A |  |  |  |",
      "| 方案 B |  |  |  |",
      "",
      "## 结论",
      "",
      "> [!SUCCESS] 选定方案与理由",
      "",
      "## 影响与后续",
      "",
      "- [ ] ",
      "",
    ].join("\n"),
  },
  {
    id: "idea",
    name: "灵感速记",
    description: "先记下来,再慢慢展开",
    content: [
      "## 一句话灵感",
      "",
      "## 触发场景",
      "",
      "## 展开想法",
      "",
      "- ",
      "",
      "## 参考与关联",
      "",
      "> 记下来源、参考链接或相关文档:[[相关主题]]",
      "",
    ].join("\n"),
  },
];

/** 模板列表摘要:优先展示前 3 个章节标题,让结构一眼可见;无标题则取首段可读文本。 */
export function templateSummary(md: string): string {
  const lines = templateToContent(md).split("\n");
  const headings = lines
    .map((line) => /^##\s+(.+)$/.exec(line)?.[1]?.trim())
    .filter((text): text is string => !!text)
    .slice(0, 3);
  if (headings.length > 0) return headings.join(" · ").slice(0, 48);
  const body = lines
    .map((line) =>
      line
        .replace(/^\s*(?:[-*+]|\d+\.)\s*/, "")
        .replace(/^\|\s*[^|]*\|.*\|$/, "")
        .replace(/^>\s*/, "")
        .replace(/^#+\s*/, "")
        .trim(),
    )
    .filter(Boolean);
  return body[0]?.slice(0, 48) ?? "空白模板";
}

export interface TemplateBadge {
  label: string;
  hit: boolean;
}

export function templateBadges(md: string): TemplateBadge[] {
  return [
    { label: "表格", hit: /^\|.*\|/m.test(md) },
    { label: "任务", hit: /(^|\n)\s*[-*+]\s+\[[ xX]\]/.test(md) },
    { label: "提示块", hit: /> \[!(INFO|SUCCESS|WARNING|CAUTION)\]/i.test(md) },
    { label: "双链", hit: /\[\[[^\]]+\]\]/.test(md) },
  ].filter((badge) => badge.hit);
}

/** 应用内创建模板时的非破坏性唯一名;与文档重名策略区分,模板使用“副本”。 */
export function uniqueTemplateName(existing: readonly string[], preferred: string): string {
  const base = preferred.trim() || "未命名模板";
  const numbered = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\d+$`);
  if (!existing.includes(base) && !existing.some((name) => numbered.test(name))) return base;
  let n = 2;
  while (existing.includes(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}
