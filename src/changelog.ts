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
      { kind: "feature", text: "知识库新增「首页」目录:左栏一键进入,以层级目录展示全部文档与文件夹,支持名称/标签筛选、数量统计与更新时间查看。" },
      { kind: "feature", text: "新增图标与 Emoji 图集:文档和文件夹可更换专属图标,内置线条、彩色与面性图标,并新增 1300+ 彩色 Emoji 表情库(支持中文/拼音/英文搜索与最近使用);标题、目录树和标签页同步展示,正文也可通过工具栏或 /emoji 插入表情。" },
      { kind: "feature", text: "新增「更新日志」:按新功能、优化与问题修复分类查看,支持关键词搜索;入口位于菜单栏「帮助」菜单,以独立窗口打开,页面采用更清爽的时间线布局。" },
      { kind: "improvement", text: "优化文档打开与切换体验:减少加载闪烁与卡顿,已缓存文档切换更即时,并提升 Tab 缩进与代码块输入流畅度。" },
      { kind: "improvement", text: "界面视觉精简:欢迎页改为大留白布局,标语单行显示、最近打开记录支持区域内滚动;设置、更新日志与关于窗口改为无边框分组列表,整体更清爽统一。" },
      { kind: "improvement", text: "单文件被其它程序修改时改为顶部提示确认后再加载,避免编辑内容被直接覆盖。" },
      { kind: "improvement", text: "正文右键菜单新增「粘贴」,保留剪贴板中的富文本格式,同时保留「粘贴为纯文本」入口。" },
      { kind: "improvement", text: "精修文档内表格视觉:外框单线圆角更利落,表头改为淡主色渐变,行悬停高亮、选中单元格描边更清晰。" },
      { kind: "improvement", text: "表格支持拖拽调整行高、设置单元格垂直对齐(顶部/居中/底部),并记忆列宽/行高/垂直对齐偏好,重开文档自动恢复;新增「自适应列宽」按钮,悬停「删除行/列/表格」时高亮目标行、列或整张表。" },
      { kind: "fix", text: "修正正文中敲出的空行保存后重新打开会丢失的问题。" },
      { kind: "fix", text: "修正表格内选中文本右键后选区丢失、右键菜单打开期间选中高亮消失的问题,以及表格单元格右键菜单可能触发外层菜单重复响应的问题。" },
      { kind: "fix", text: "修正单文件模式下外部修改文件后编辑器未及时同步的问题。" },
    ],
  },
];
