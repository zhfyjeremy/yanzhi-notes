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
      { kind: "improvement", text: "优化文档打开与切换体验:减少加载闪烁与卡顿,已缓存文档切换更即时,Tab 缩进与代码块输入更流畅。" },
      { kind: "improvement", text: "界面视觉统一升级:设置、更新日志、关于、模板页与无文档页改为无边框分组列表(模板内置 6 套骨架),欢迎页、平铺壳层与右侧面板同步精简,并优化台面配色、纸色与主色。" },
      { kind: "improvement", text: "编辑交互增强:正文右键新增富文本「粘贴」;表格支持行高拖拽、垂直对齐与自适应列宽,并记忆列宽/行高/对齐偏好。" },
      { kind: "fix", text: "修正正文空行保存后丢失,以及表格右键后选区与选中高亮消失、菜单重复响应的问题。" },
      { kind: "fix", text: "修正单文件被其它程序修改时未及时同步的问题,现在会在顶部提示确认后再加载。" },
    ],
  },
];
