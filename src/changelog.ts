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
      { kind: "feature", text: "知识库新增「首页」:在左栏搜索框下方点击「首页」进入知识库主页,顶部展示知识库名称、文档/文件夹/标签统计与最近更新时间,带使用说明与整页目录,支持按名称或标签筛选,点击即可打开文档。" },
      { kind: "improvement", text: "首页目录为语雀式视图:扁平行加虚线引导线,第一级文件夹默认展开、嵌套文件夹默认折叠,右侧显示文档更新时间与文件夹创建时间。" },
      { kind: "feature", text: "设置中新增「更新日志」,按新功能、优化与问题修复查看版本变化。" },
      { kind: "feature", text: "更新日志支持关键词搜索和类型筛选,历史版本默认折叠。" },
      { kind: "improvement", text: "丰富加载骨架屏细节(标题、段落、代码卡、引用轮廓);已经缓存过的文档再次打开不再显示骨架屏,单帧直接切换并回到原阅读位置。" },
      { kind: "improvement", text: "优化打开文档链路性能:减少光标/面板交互时多余的编辑器配置刷新与全文重复解析,全文搜索索引挪到首帧绘制之后更新。" },
      { kind: "improvement", text: "优化首次打开与切换文档的加载过渡:快速读盘不再闪 loading,滚动恢复与换文改为柔和纸面呼吸过渡加纯淡入淡出,不再出现白屏后突然弹出。" },
      { kind: "improvement", text: "平铺界面风格精修:补齐正文与大纲间的分隔线、消除状态栏上方双线、统一分隔线色阶,激活标签以白底方角和主色细线清晰区分,选中底色与圆角更克制。" },
      { kind: "improvement", text: "精修卡片界面风格:面板圆角与阴影更挺括、边框完整,月白等浅色台面微微衬出白色卡片,右侧大纲面板收窄。" },
      { kind: "improvement", text: "文档大标题收敛字号并防止末行只剩单字换行,默认文档图标更轻巧,引用块文字更清晰、边条更细。" },
      { kind: "improvement", text: "欢迎页改为无边框留白布局:去掉外层卡片与分割线,三个入口同权平铺、悬停浮现柔和底色,最近打开改为简洁双栏列表,并修正 Windows 路径前多出的斜杠。" },
      { kind: "improvement", text: "大纲当前标题改用主色左条与底色标识,空标题弱化为斜体显示。" },
      { kind: "improvement", text: "点击正文左右两侧任意宽度的留白都会按当前高度聚焦到对应行首或行尾,上方留白聚焦文首。" },
      { kind: "improvement", text: "正文留白区右键会打开同一套文档菜单,并减少系统默认菜单误弹出。" },
      { kind: "improvement", text: "光标位于代码块内时,Cmd/Ctrl+A 只选中当前代码块内容。" },
      { kind: "improvement", text: "生产版默认右键不再显示 WebView 原生菜单;开发版保留 DevTools。" },
      { kind: "fix", text: "修正表格单元格右键菜单可能触发外层菜单重复响应的问题。" },
      { kind: "fix", text: "修正单文件模式下,文件在外部被修改后编辑器没有及时同步更新的问题。" },
      { kind: "improvement", text: "单文件模式下,文件被其它程序修改后不再直接替换编辑内容,改为顶部提示确认后再重新加载。" },
    ],
  },
];
