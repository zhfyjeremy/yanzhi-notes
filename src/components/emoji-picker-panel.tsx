import { memo, startTransition, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { EMOJI_ITEMS, type EmojiItem } from "@/lib/emoji-data";

/**
 * 彩色 Emoji 字体栈:
 * Windows → Segoe UI Emoji(蓝方块数字等微软彩色风格),macOS → Apple Color Emoji。
 * Emoji 本体就是 Unicode 文本,不走 SVG <use>、不走图片请求,原生文本排版极快。
 */
export const EMOJI_FONT_STACK =
  '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';

export const EMOJI_CATEGORY_TABS = [
  { key: "recent", label: "推荐" },
  { key: "smileys", label: "表情" },
  { key: "people", label: "人物" },
  { key: "nature", label: "自然" },
  { key: "food", label: "食物" },
  { key: "travel", label: "旅行" },
  { key: "activity", label: "活动" },
  { key: "objects", label: "物品" },
  { key: "symbols", label: "符号" },
] as const;

type CategoryKey = (typeof EMOJI_CATEGORY_TABS)[number]["key"];

const RECENTS_STORAGE_KEY = "yz-emoji-recents";
const MAX_RECENTS = 20;
/** 首屏同步只挂 120 个(铺满可视区),剩余通过 startTransition 低优先级一次性后台备齐 */
const INITIAL_BATCH = 120;
/** 搜索结果渲染上限:最多只挂 120 个候选,防单字母宽泛搜索一次挂上千彩色字形拖慢打字 */
const MAX_SEARCH_ITEMS = 120;
/** 固定网格参数:9 列 × 40px 行高、组标题 24px、组间距 8px——用于精确占位与纯 JS 计算组坐标,零布局读取 */
const GRID_COLS = 9;
const ROW_HEIGHT = 40;
const HEADER_HEIGHT = 24;
const GROUP_SPAN = 8;

const FEATURED_CHARS = [
  "✨", "🔥", "❤️", "✅", "👍", "🎉", "💡", "🚀",
  "⭐", "📌", "📝", "📅", "💯", "🎯", "👏", "💪",
  "🙏", "😂", "😊", "😍", "🤔", "😎", "🥳", "😭",
  "🙌", "👀", "🌟", "🌈", "☀️", "🌙", "⚡", "❄️",
  "📚", "💻", "☕", "🎁", "🔔", "🔒", "🔗", "🧭",
  "❌", "⚠️", "❓", "❗", "➡️", "⬆️", "💬", "🎨",
];

const ITEM_BY_CHAR = new Map(EMOJI_ITEMS.map((item) => [item.char, item]));
/** 模块级固定各分类 items 数组引用,确保 React.memo 永不因数组重建而失效 */
const GROUP_ITEMS_BY_KEY = new Map<CategoryKey, EmojiItem[]>();
for (const tab of EMOJI_CATEGORY_TABS) {
  if (tab.key !== "recent") {
    GROUP_ITEMS_BY_KEY.set(tab.key, EMOJI_ITEMS.filter((e) => e.group === tab.key));
  }
}

export function readRecentEmojis(): string[] {
  try {
    const raw = globalThis.localStorage?.getItem(RECENTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is string => typeof x === "string").slice(0, MAX_RECENTS);
  } catch {
    return [];
  }
}

export function recordRecentEmoji(char: string): void {
  try {
    const next = [char, ...readRecentEmojis().filter((c) => c !== char)].slice(0, MAX_RECENTS);
    globalThis.localStorage?.setItem(RECENTS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // 隐私模式或禁用本地存储时仅本次面板内记忆即可
  }
}

const EmojiCell = memo(function EmojiCell({
  item,
  onPick,
}: {
  item: EmojiItem;
  onPick: (item: EmojiItem) => void;
}) {
  return (
    <button
      type="button"
      title={item.label}
      aria-label={item.label}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onPick(item)}
      className="hover:bg-hover flex h-10 cursor-pointer items-center justify-center rounded-md"
    >
      <span
        className="pointer-events-none text-2xl leading-none select-none"
        style={{ fontFamily: EMOJI_FONT_STACK }}
      >
        {item.char}
      </span>
    </button>
  );
});

/**
 * 单个分类区块:memo 隔离——底部 Tab 高亮变化时 props(items 引用 / shownCount 数字 / onPick 引用)不变则零重渲染。
 * 未轮到的格子用精确占位高度撑开,保证渐进补齐期间整页总高度恒定不跳动。
 */
const EmojiSectionBlock = memo(function EmojiSectionBlock({
  title,
  items,
  shownCount,
  onPick,
}: {
  title: string;
  items: EmojiItem[];
  shownCount: number;
  onPick: (item: EmojiItem) => void;
}) {
  const shown = shownCount >= items.length ? items : items.slice(0, Math.max(0, shownCount));
  const totalRows = Math.ceil(items.length / GRID_COLS);
  const shownRows = Math.ceil(Math.max(0, shownCount) / GRID_COLS);
  const placeholderHeight = Math.max(0, totalRows - shownRows) * ROW_HEIGHT;

  return (
    <section className="mb-2 last:mb-0">
      <h3 className="text-muted-foreground flex h-6 items-center px-1 text-[11px] font-medium">
        {title}
      </h3>
      <div className="grid grid-cols-9 gap-x-0.5">
        {shown.map((item) => (
          <EmojiCell key={item.char} item={item} onPick={onPick} />
        ))}
      </div>
      {placeholderHeight > 0 && <div style={{ height: placeholderHeight }} aria-hidden />}
    </section>
  );
});

interface EmojiPickerPanelProps {
  onPick: (item: EmojiItem) => void;
  searchRight?: ReactNode;
  listHeightClassName?: string;
  className?: string;
  placeholder?: string;
  autoFocusSearch?: boolean;
}

/**
 * 共享 Emoji 选择面板(最初的长滚动形态 + 现代性能保护):
 * - 全部分类从上到下连续排列,底部 Tab 点击「瞬时定位」直达目标组(不做跨十几屏的 smooth 飞行,根除飞行途中白屏),滚动时自动高亮当前分类;
 * - 首屏同步先挂 INITIAL_BATCH 个格子,剩余用 startTransition 后台一次性备齐(不阻塞滚动点击);
 * - 不滥用整组 translateZ(0)(1500px 大图层首次光栅化需画完整个分组);交给浏览器原生 256px 图块按需绘制与缓存;
 * - 滚动高亮坐标由固定网格公式纯 JS 计算,跨组切换只更新底部 Tab,格子组件 memo 零重渲染。
 */
export function EmojiPickerPanel({
  onPick,
  searchRight,
  listHeightClassName = "h-[320px]",
  className,
  placeholder = "搜索表情(中文 / 拼音 / 英文)",
  autoFocusSearch = false,
}: EmojiPickerPanelProps) {
  const [query, setQuery] = useState("");
  const [activeTab, setActiveTab] = useState<CategoryKey>("recent");
  const [recents, setRecents] = useState<string[]>(() => readRecentEmojis());
  const [allRendered, setAllRendered] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;

  // 输入值即时响应;搜索结果过滤与渲染走低优先级 deferred 通道,连续打字时丢弃中间过时渲染
  const deferredQuery = useDeferredValue(query);
  const normalizedQuery = deferredQuery.trim().toLowerCase();

  const searchResult = useMemo(() => {
    if (!normalizedQuery) return { items: [] as EmojiItem[], total: 0 };
    const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
    const items: EmojiItem[] = [];
    let total = 0;
    for (const item of EMOJI_ITEMS) {
      if (tokens.every((t) => item.search.includes(t))) {
        total++;
        if (items.length < MAX_SEARCH_ITEMS) items.push(item);
      }
    }
    return { items, total };
  }, [normalizedQuery]);

  const recentItems = useMemo(() => {
    const seen = new Set<string>();
    const list: EmojiItem[] = [];
    for (const ch of [...recents, ...FEATURED_CHARS]) {
      if (seen.has(ch)) continue;
      const item = ITEM_BY_CHAR.get(ch);
      if (!item) continue;
      seen.add(ch);
      list.push(item);
      if (list.length >= 56) break;
    }
    return list;
  }, [recents]);

  const groups = useMemo(
    () =>
      EMOJI_CATEGORY_TABS.map((tab) => ({
        key: tab.key,
        label: tab.key === "recent" && recents.length > 0 ? "最近使用 · 推荐" : tab.label,
        items:
          tab.key === "recent"
            ? recentItems
            : GROUP_ITEMS_BY_KEY.get(tab.key)!,
      })),
    [recentItems, recents.length],
  );

  // 预计算各组顶部在滚动内容中的精确纵坐标(纯公式,不读 DOM 布局)与各组起始序号
  const { groupTops, groupStarts } = useMemo(() => {
    const tops: number[] = [];
    const starts: number[] = [];
    let accHeight = 0;
    let accCount = 0;
    groups.forEach((g, i) => {
      tops.push(accHeight);
      starts.push(accCount);
      accHeight += HEADER_HEIGHT + Math.ceil(g.items.length / GRID_COLS) * ROW_HEIGHT + (i === groups.length - 1 ? 0 : GROUP_SPAN);
      accCount += g.items.length;
    });
    return { groupTops: tops, groupStarts: starts, totalCount: accCount };
  }, [groups]);

  // 搜索/推荐内容变化时重置渐进批次
  const batchKey = `${normalizedQuery}\0${groups.length}:${recentItems.length}`;
  const [lastBatchKey, setLastBatchKey] = useState(batchKey);
  if (lastBatchKey !== batchKey) {
    setLastBatchKey(batchKey);
    setAllRendered(false);
  }

  // 首屏画出后,后台用并发 transition 一次性备齐非搜索态剩余全部;搜索态有 120 上限无需渐进补齐
  const isSearch = !!normalizedQuery;
  useEffect(() => {
    if (allRendered || isSearch) return;
    startTransition(() => {
      setAllRendered(true);
    });
  }, [allRendered, isSearch, batchKey]);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [batchKey]);

  const handleListScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (isSearch) return;
    const scrollTop = e.currentTarget.scrollTop;
    // 阈值偏移:组标题滚到顶附近(上方 48px)即视为当前组
    const threshold = scrollTop + 48;
    let current: CategoryKey = "recent";
    for (let i = 0; i < EMOJI_CATEGORY_TABS.length; i++) {
      if ((groupTops[i] ?? 0) <= threshold) current = EMOJI_CATEGORY_TABS[i]!.key;
      else break;
    }
    setActiveTab((prev) => (prev === current ? prev : current));
  };

  const jumpToGroup = (key: CategoryKey) => {
    setActiveTab(key);
    const index = EMOJI_CATEGORY_TABS.findIndex((t) => t.key === key);
    const top = groupTops[Math.max(0, index)] ?? 0;
    // 直接设置 scrollTop 瞬时定位(不跨越中间屏,无飞行白屏;落点与 spy 阈值自洽,高亮不会乱跳)
    if (listRef.current) listRef.current.scrollTop = top;
  };

  const handlePick = useCallback((item: EmojiItem) => {
    recordRecentEmoji(item.char);
    setRecents((prev) => [item.char, ...prev.filter((c) => c !== item.char)].slice(0, MAX_RECENTS));
    onPickRef.current(item);
  }, []);

  return (
    <div className={cn("flex w-full flex-col gap-2", className)}>
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" />
          <Input
            autoFocus={autoFocusSearch}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && searchResult.items.length > 0) {
                e.preventDefault();
                handlePick(searchResult.items[0]!);
              }
            }}
            placeholder={placeholder}
            className="h-8 pl-8 text-xs"
            aria-label="搜索表情"
          />
        </div>
        {searchRight}
      </div>

      <div
        ref={listRef}
        onScroll={handleListScroll}
        className={cn(
          "overflow-y-auto overscroll-contain rounded-md px-0.5 [scrollbar-gutter:stable]",
          listHeightClassName,
        )}
      >
        {isSearch ? (
          searchResult.total > 0 ? (
            <>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(40px,1fr))] gap-x-0.5">
                {searchResult.items.map((item) => (
                  <EmojiCell key={item.char} item={item} onPick={handlePick} />
                ))}
              </div>
              {searchResult.total > MAX_SEARCH_ITEMS ? (
                <p className="text-muted-foreground py-2 text-center text-[11px]">
                  共匹配 {searchResult.total} 个,已显示前 {MAX_SEARCH_ITEMS} 个,输入更多关键字可缩小范围
                </p>
              ) : null}
            </>
          ) : (
            <p className="text-muted-foreground flex h-32 items-center justify-center text-xs">
              没有匹配的表情
            </p>
          )
        ) : (
          groups.map((g, i) => {
            const groupStart = groupStarts[i] ?? 0;
            const groupShown = allRendered
              ? g.items.length
              : Math.max(0, Math.min(g.items.length, INITIAL_BATCH - groupStart));
            return (
              <EmojiSectionBlock
                key={g.key}
                title={g.label}
                items={g.items}
                shownCount={groupShown}
                onPick={handlePick}
              />
            );
          })
        )}
      </div>

      {!isSearch && (
        <div className="border-border-subtle flex shrink-0 items-center gap-0.5 overflow-x-auto border-t pt-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {EMOJI_CATEGORY_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              aria-current={activeTab === tab.key ? "true" : undefined}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => jumpToGroup(tab.key)}
              className={cn(
                "h-7 shrink-0 cursor-pointer rounded-md px-2 text-xs whitespace-nowrap",
                activeTab === tab.key
                  ? "bg-primary/10 text-primary font-medium"
                  : "text-muted-foreground hover:bg-hover hover:text-foreground",
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
