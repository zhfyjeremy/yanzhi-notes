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
      { kind: "feature", text: "设置中新增「更新日志」,按新功能、优化与问题修复查看版本变化。" },
      { kind: "feature", text: "更新日志支持关键词搜索和类型筛选,历史版本默认折叠。" },
      { kind: "improvement", text: "正文留白区右键会打开同一套文档菜单,并减少系统默认菜单误弹出。" },
      { kind: "improvement", text: "光标位于代码块内时,Cmd/Ctrl+A 只选中当前代码块内容。" },
      { kind: "improvement", text: "生产版默认右键不再显示 WebView 原生菜单;开发版保留 DevTools。" },
      { kind: "fix", text: "修正表格单元格右键菜单可能触发外层菜单重复响应的问题。" },
    ],
  },
];
