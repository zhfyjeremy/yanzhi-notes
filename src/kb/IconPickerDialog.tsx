import { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { EmojiPickerPanel } from "@/components/emoji-picker-panel";
import {
  TREE_ICON_GROUPS,
  TREE_ICONS,
  TREE_ICON_GLYPHS,
  TreeIconSprite,
  isEmojiIconId,
  treeIconLabel,
  type TreeIconDef,
  type TreeIconGlyph,
} from "./tree-icons";

interface IconPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targetName: string;
  targetIcon: string | null;
  onSelect: (icon: string | null) => void;
}

type IconEntry = TreeIconDef & { haystack: string };
type PickerTab = "emoji" | "icon";

const TAB_STORAGE_KEY = "yz-icon-picker-tab";
const PANEL_WIDTH = 480;

/** 预拼搜索串,避免每次过滤都 join/toLowerCase 一百多次 */
const ICON_ENTRIES: IconEntry[] = TREE_ICONS.map((icon) => ({
  ...icon,
  haystack: [icon.id, icon.label, icon.group, ...icon.keywords].join(" ").toLowerCase(),
}));

function readInitialTab(targetIcon: string | null): PickerTab {
  try {
    const saved = globalThis.localStorage?.getItem(TAB_STORAGE_KEY);
    if (saved === "emoji" || saved === "icon") return saved;
  } catch {
    // 忽略本地存储读取失败
  }
  return isEmojiIconId(targetIcon) ? "emoji" : "emoji";
}

const IconCell = memo(function IconCell({
  id,
  label,
  glyph,
  selected,
  onPick,
}: {
  id: string;
  label: string;
  glyph: TreeIconGlyph;
  selected: boolean;
  onPick: (id: string) => void;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={selected}
      className={cn(
        "hover:bg-hover text-muted-foreground hover:text-foreground flex size-10 cursor-pointer items-center justify-center rounded-lg",
        selected && "bg-primary/10 text-primary ring-primary/40 ring-1",
      )}
      onClick={() => onPick(id)}
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden
        className={cn("size-5", glyph.colorClass)}
        fill={glyph.solid ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth={glyph.solid ? 1.5 : glyph.colorClass ? 2.35 : 2}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <use href={`#yz-tree-icon-${glyph.shape}`} />
      </svg>
    </button>
  );
});

/**
 * 文档/文件夹图标选择器:「表情 / 图标」双 Tab 非模态浮层。
 *
 * 为什么不用 Radix modal Dialog:
 * 模态 Dialog 内的 react-remove-scroll 会以 { passive: false } 在全局拦截 wheel 事件并做
 * getComputedStyle 计算,导致滚动必须排队等主线程 JS,在 Windows WebView2 上无论列表多少图标都卡顿;
 * RemoveScrollBar 还会改 body 宽度/padding 触发整页 reflow。换成纯 Portal 非模态浮层后:
 * - 无遮罩层、无 RemoveScroll(滚轮 100% 走原生合成器滚动)、无 FocusScope 焦点锁;
 * - 纯整数像素 left/top 定位(无 transform / 半像素偏移)、零开关动画;
 * - 点击浮层外任意位置或按 Esc 关闭;带 data-icon-picker-trigger 的触发按钮自身处理 toggle 不重复关闭。
 */
export function IconPickerDialog({
  open,
  onOpenChange,
  targetName,
  targetIcon,
  onSelect,
}: IconPickerDialogProps) {
  const [tab, setTab] = useState<PickerTab>(() => readInitialTab(targetIcon));
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const spriteMountedRef = useRef(false);
  if (open) spriteMountedRef.current = true;

  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  // 纯整数像素居中定位(略偏上,避免底边贴近任务栏),无 transform
  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const compute = () => {
      const w = typeof window !== "undefined" ? window.innerWidth : 1200;
      const h = typeof window !== "undefined" ? window.innerHeight : 800;
      const estimatedHeight = 420;
      setPos({
        left: Math.max(12, Math.round((w - PANEL_WIDTH) / 2)),
        top: Math.max(16, Math.round((h - estimatedHeight) / 2) - 16),
      });
    };
    compute();
    window.addEventListener("resize", compute);
    return () => window.removeEventListener("resize", compute);
  }, [open]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Node)) return;
      if (panelRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest("[data-icon-picker-trigger]")) return;
      onOpenChange(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onOpenChange(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, onOpenChange]);

  const switchTab = (next: PickerTab) => {
    setTab(next);
    setQuery("");
    try {
      globalThis.localStorage?.setItem(TAB_STORAGE_KEY, next);
    } catch {
      // 忽略写入失败
    }
  };

  const visibleGroups = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const matched = q ? ICON_ENTRIES.filter((icon) => icon.haystack.includes(q)) : ICON_ENTRIES;
    return TREE_ICON_GROUPS.map((group) => ({
      group,
      icons: matched.filter((icon) => icon.group === group),
    })).filter((g) => g.icons.length > 0);
  }, [deferredQuery]);

  const pickIcon = useCallback(
    (id: string) => {
      onOpenChange(false);
      onSelect(id);
    },
    [onOpenChange, onSelect],
  );

  const removeIcon = useCallback(() => {
    onOpenChange(false);
    onSelect(null);
  }, [onOpenChange, onSelect]);

  return (
    <>
      {spriteMountedRef.current ? <TreeIconSprite /> : null}
      {open && pos
        ? createPortal(
            <div
              ref={panelRef}
              role="dialog"
              aria-modal="false"
              aria-label="更改图标"
              className="bg-popover text-popover-foreground border-border-subtle fixed z-50 flex flex-col gap-2.5 rounded-xl border p-4 shadow-[0_12px_32px_-18px_color-mix(in_oklab,var(--foreground)_24%,transparent)]"
              style={{ left: pos.left, top: pos.top, width: PANEL_WIDTH }}
            >
              <div className="flex flex-col gap-0.5 pr-6">
                <h2 className="text-foreground text-base font-semibold">更改图标</h2>
                <p className="text-muted-foreground truncate text-xs">
                  为「{targetName}」选择一个内置图标或表情
                </p>
              </div>

              <div className="bg-hover/70 flex w-fit rounded-lg p-0.5" role="tablist" aria-label="图标类型">
                {(
                  [
                    { key: "emoji", label: "表情" },
                    { key: "icon", label: "图标" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    role="tab"
                    aria-selected={tab === item.key}
                    onClick={() => switchTab(item.key)}
                    className={cn(
                      "h-7 cursor-pointer rounded-md px-4 text-xs",
                      tab === item.key
                        ? "bg-editor text-foreground font-medium shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {tab === "emoji" ? (
                <EmojiPickerPanel
                  autoFocusSearch
                  className="border-border-subtle rounded-lg border p-2"
                  listHeightClassName="h-[320px]"
                  onPick={(item) => pickIcon(`emoji:${item.char}`)}
                  searchRight={
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-muted-foreground hover:text-foreground h-8 shrink-0 px-2 text-xs"
                      onClick={removeIcon}
                    >
                      移除
                    </Button>
                  }
                />
              ) : (
                <>
                  <div className="relative">
                    <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" />
                    <Input
                      autoFocus
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="搜索图标"
                      className="h-8 pl-8 text-[13px]"
                      aria-label="搜索内置图标"
                    />
                  </div>
                  <div className="border-border-subtle h-[368px] overflow-y-auto overscroll-contain rounded-lg border p-2 [contain:content] [scrollbar-gutter:stable]">
                    {visibleGroups.length ? (
                      visibleGroups.map(({ group, icons }) => (
                        <section key={group} className="mb-2.5 last:mb-0">
                          <h3 className="text-muted-foreground flex h-[30px] items-center px-1 text-[11px] font-medium">
                            {group}
                          </h3>
                          <div className="grid grid-cols-7 justify-items-center gap-y-1">
                            {icons.map(({ id, label }) => (
                              <IconCell
                                key={id}
                                id={id}
                                label={label}
                                glyph={TREE_ICON_GLYPHS.get(id)!}
                                selected={targetIcon === id}
                                onPick={pickIcon}
                              />
                            ))}
                          </div>
                        </section>
                      ))
                    ) : (
                      <p className="text-muted-foreground flex h-40 items-center justify-center text-xs">
                        没有匹配的图标
                      </p>
                    )}
                  </div>
                </>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-muted-foreground flex min-w-0 items-center gap-1.5 truncate text-xs">
                  当前:
                  {targetIcon && isEmojiIconId(targetIcon) ? (
                    <span className="text-foreground text-base leading-none">{targetIcon.slice(6)}</span>
                  ) : (
                    <span className="text-foreground">{treeIconLabel(targetIcon)}</span>
                  )}
                </span>
                <span className="flex shrink-0 gap-1.5">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs"
                    onClick={removeIcon}
                  >
                    恢复默认
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs"
                    onClick={() => onOpenChange(false)}
                  >
                    关闭
                  </Button>
                </span>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
