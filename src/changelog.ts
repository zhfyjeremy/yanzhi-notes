import { APP_VERSION } from "./version";

export type ChangelogKind = "feature" | "fix" | "improvement";

export interface ChangelogItem {
  kind: ChangelogKind;
  text: string;
}

export interface ChangelogRelease {
  version: string;
  date: string;
  current?: boolean;
  items: ChangelogItem[];
}

export type ChangelogCategoryFilter = ChangelogKind | "all";

/**
 * 按类型和关键词过滤日志。搜索命中版本号/日期时返回该版本的全部可选项,
 * 搜索正文时只返回命中的条目;历史版本仍保留原有排序。
 */
export function filterChangelog(
  releases: ChangelogRelease[],
  category: ChangelogCategoryFilter,
  query: string,
): ChangelogRelease[] {
  const normalizedQuery = query.trim().toLowerCase();
  if (category === "all" && !normalizedQuery) return releases;

  return releases.reduce<ChangelogRelease[]>((filtered, release) => {
    const matchedItems = release.items.filter(
      (item) =>
        (category === "all" || item.kind === category) &&
        (!normalizedQuery || item.text.toLowerCase().includes(normalizedQuery)),
    );
    if (matchedItems.length > 0) {
      filtered.push({ ...release, items: matchedItems });
      return filtered;
    }

    const matchesReleaseMeta =
      normalizedQuery.length > 0 &&
      `v${release.version} ${release.date}`.toLowerCase().includes(normalizedQuery);
    const releaseCategoryItems =
      category === "all"
        ? release.items
        : release.items.filter((item) => item.kind === category);
    if (matchesReleaseMeta && releaseCategoryItems.length > 0) {
      filtered.push({ ...release, items: releaseCategoryItems });
    }
    return filtered;
  }, []);
}

/**
 * 应用内更新日志的单一来源。发布新版本时把新条目插到数组最前面,
 * 并给当前发布项加 current: true。
 */
export const CHANGELOG: ChangelogRelease[] = [
  {
    version: APP_VERSION,
    date: "当前开发版",
    current: true,
    items: [
      { kind: "feature", text: "知识库新增「首页」目录:左栏一键进入,按层级展示全部文档与文件夹,支持名称/标签筛选与更新时间查看。" },
      { kind: "feature", text: "新增图标与 Emoji 图集:文档和文件夹可更换专属图标,内置线条、彩色与面性图标及 1300+ Emoji,支持中英文搜索,并在标题、目录树与标签页同步展示。" },
      { kind: "feature", text: "新增右侧 AI 助手面板:围绕选区、段落或整篇文档连续追问,回复流式生成,可渲染公式、提示块与图表并折叠思考过程,上下文窗口可按模型选至 256k,支持插入、替换、撤销、复制与停止重试。" },
      { kind: "improvement", text: "AI 面板深度思考在正文开始输出时即自动收起为「已深度思考（用时 N 秒）」,不再遮挡回复,可随时点开回看。" },
      { kind: "improvement", text: "AI 对话上下文改为会话窗口内滑动保留:正文优先且最多占可用窗口 60%,剩余预算全部留给多轮历史(不再硬限 8k / 4 轮),同一文档内换段落或选区仍连续对话,超出时丢弃较早轮次;上下文窗口档位补至 512k / 1M。" },
      { kind: "improvement", text: "优化文档打开与切换体验:减少加载闪烁与卡顿,已缓存文档切换更即时,Tab 缩进与代码块输入更流畅。" },
      { kind: "improvement", text: "Windows 顶部改版为 Apple 式自绘窗口头:去掉系统蓝色标题栏与原生菜单,知识库与单文件模式统一提供简洁菜单与窗口按钮。" },
      { kind: "fix", text: "修正正文空行保存后丢失,以及表格右键后选区与选中高亮消失、菜单重复响应的问题。" },
      { kind: "fix", text: "修正单文件被其它程序修改时未及时同步的问题,现在会在顶部提示确认后再加载。" },
    ],
  },
];
