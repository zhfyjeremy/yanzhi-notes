import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  CircleAlert,
  FilePlus2,
  FileText,
  House,
  Loader2,
  PanelLeft,
  X,
} from "lucide-react";
import type { DocTab } from "./doc-tabs";
import { treeIconComponent } from "./tree-icons";
import type { SaveState } from "./useKb";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/hint";
import { cn } from "@/lib/utils";

/**
 * 浏览器式文档标签页。tab 只是路径引用;唯一编辑器实例仍由 App/YanzhiEditor 持有,
 * 切换时由 useKb 先保存再加载,因此非 active tab 不需要独立 dirty 状态。
 */

const baseName = (rel: string) => rel.split("/").pop()?.replace(/\.md$/i, "") ?? rel;
const parentName = (rel: string) =>
  rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";

function SaveGlyph({ state }: { state: SaveState }) {
  if (state === "saving")
    return <Loader2 className="text-primary size-3 shrink-0 animate-spin" aria-label="保存中" />;
  if (state === "error")
    return <CircleAlert className="text-destructive size-3 shrink-0" aria-label="保存失败" />;
  if (state === "dirty") return <span className="bg-primary size-1.5 rounded-full" aria-label="未保存" />;
  return null;
}
function TabIcon({
  iconId,
  active,
  className = "size-3.5",
}: {
  iconId: string | undefined;
  active: boolean;
  className?: string;
}) {
  const CustomIcon = treeIconComponent(iconId);
  const iconClass = `${className} shrink-0`;
  if (CustomIcon) return <CustomIcon className={iconClass} aria-hidden />;
  return (
    <FileText
      className={active ? `text-primary ${iconClass}` : `${iconClass} opacity-70`}
      aria-hidden
    />
  );
}

export interface DocTabsProps {
  tabs: DocTab[];
  activeId: string | null;
  names: Map<string, string>;
  /** 文件/文档 → 目录树自定义图标 ID;未知/无偏好回退文档图标 */
  icons: Map<string, string>;
  saveState: SaveState;
  onActivate: (id: string) => void;
  onClose: (id: string) => void;
  onCloseOthers: (id: string) => void;
  onCloseLeft: (id: string) => void;
  onCloseRight: (id: string) => void;
  onReorder: (from: number, to: number) => void;
  onReveal: (rel: string) => void;
  /** 左侧目录已收起时,在标签栏最左侧显示唤回按钮 */
  showSidebarToggle?: boolean;
  onToggleSidebar?: () => void;
}

export function DocTabs({
  tabs,
  activeId,
  names,
  icons,
  saveState,
  onActivate,
  onClose,
  onCloseOthers,
  onCloseLeft,
  onCloseRight,
  onReorder,
  onReveal,
  showSidebarToggle = false,
  onToggleSidebar,
}: DocTabsProps) {
  const stripRef = useRef<HTMLDivElement | null>(null);
  const activeTabRef = useRef<HTMLButtonElement | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  /* 指针拖拽排序(替代 HTML5 DnD:原生文件拖放开启后页内 dragover/drop 不再派发,见 DocTree 同款说明)。
   * 命中按各 tab 的 rect 判(不依赖 elementFromPoint,jsdom 也可测);命中 / 边缘横滚按帧合并。 */
  const tabDragRef = useRef<{
    index: number;
    pointerId: number;
    startX: number;
    startY: number;
    x: number;
    y: number;
    active: boolean;
    frameRaf: number | null;
  } | null>(null);
  const overIndexRef = useRef<number | null>(null);
  /** 拖拽收尾后压掉紧随其后的 click(松手即切换 tab);下一次 pointerdown 清零 */
  const suppressClickRef = useRef(false);
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;

  useEffect(() => {
    const setOver = (next: number | null) => {
      overIndexRef.current = next;
      setOverIndex(next);
    };
    const stop = () => {
      const d = tabDragRef.current;
      if (d?.frameRaf != null) window.cancelAnimationFrame(d.frameRaf);
      const strip = stripRef.current;
      if (d && strip?.hasPointerCapture?.(d.pointerId)) strip.releasePointerCapture(d.pointerId);
      tabDragRef.current = null;
      document.body.classList.remove("yz-pointer-dragging");
      if (strip) strip.style.pointerEvents = "";
    };
    const hitIndex = (x: number, y: number): number | null => {
      const strip = stripRef.current;
      if (!strip) return null;
      for (const el of Array.from(strip.querySelectorAll<HTMLElement>("[data-tab-index]"))) {
        const r = el.getBoundingClientRect();
        if (x >= r.left && x <= r.right && y >= r.top - 8 && y <= r.bottom + 8) {
          return Number(el.dataset.tabIndex);
        }
      }
      return null;
    };
    /** 每帧一次:边缘横滚 + 命中重算(逐 pointermove 算会抖);宁慢勿跳,每帧最多 8px */
    const frame = () => {
      const d = tabDragRef.current;
      const strip = stripRef.current;
      if (!d || !d.active || !strip) return;
      const r = strip.getBoundingClientRect();
      const edge = 24;
      if (d.x < r.left + edge) {
        strip.scrollLeft -= Math.min(8, Math.max(1, Math.ceil((r.left + edge - d.x) / 3)));
      } else if (d.x > r.right - edge) {
        strip.scrollLeft += Math.min(8, Math.max(1, Math.ceil((d.x - (r.right - edge)) / 3)));
      }
      const hit = hitIndex(d.x, d.y);
      setOver(hit != null && hit !== d.index ? hit : null);
      d.frameRaf = window.requestAnimationFrame(frame);
    };
    const finish = (commit: boolean) => {
      const d = tabDragRef.current;
      if (!d) return;
      stop();
      setDragIndex(null);
      const over = overIndexRef.current;
      setOver(null);
      if (!d.active) return; // 没越过阈值 = 普通点击,交给 onClick 激活 tab
      suppressClickRef.current = true; // 拖拽后的 pointerup 仍会派发 click,由 window 捕获阶段拦掉
      if (commit && over != null && over !== d.index) onReorderRef.current(d.index, over);
    };
    const onMove = (ev: PointerEvent) => {
      const d = tabDragRef.current;
      if (!d) return;
      d.x = ev.clientX;
      d.y = ev.clientY;
      if (!d.active) {
        // 4px 阈值:手抖不算拖
        if (Math.hypot(ev.clientX - d.startX, ev.clientY - d.startY) < 4) return;
        d.active = true;
        // 同 DocTree:强制抓手光标 + 禁选中,条带关掉 pointer-events 压掉 hover
        document.body.classList.add("yz-pointer-dragging");
        if (stripRef.current) stripRef.current.style.pointerEvents = "none";
        // 现在才捕获:按下就捕获会把 click 重定向到条带,tab 的 onClick 就收不到
        try {
          stripRef.current?.setPointerCapture(d.pointerId);
        } catch {
          /* 测试环境没有活动指针 */
        }
        setDragIndex(d.index);
        d.frameRaf = window.requestAnimationFrame(frame);
      }
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      finish(false);
    };
    // 只压「紧随其后」的那一次 click:新的按下即清零
    const onClickCapture = (ev: MouseEvent) => {
      if (!suppressClickRef.current) return;
      suppressClickRef.current = false;
      ev.preventDefault();
      ev.stopPropagation();
    };
    const onDownCapture = () => {
      suppressClickRef.current = false;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey);
    window.addEventListener("click", onClickCapture, true);
    window.addEventListener("pointerdown", onDownCapture, true);
    return () => {
      stop();
      suppressClickRef.current = false;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("click", onClickCapture, true);
      window.removeEventListener("pointerdown", onDownCapture, true);
    };
    // 回调只经 ref 取值,不依赖渲染期变量;监听挂一次即可
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // tab 被下拉列表/目录树/快捷键激活,或开库恢复标签页时,横向滚到完全可见。
  // 手动算边界而不是 scrollIntoView:inline nearest,避免意外带动页面纵向滚动。
  // 初始恢复要等一轮布局/字体加载后再补滚,否则 scrollWidth 仍旧会裁掉当前 tab。
  const scrollActiveTabIntoView = useCallback(() => {
    const strip = stripRef.current;
    const tab = activeTabRef.current;
    if (!strip || !tab) return;
    const stripRect = strip.getBoundingClientRect();
    const tabRect = tab.getBoundingClientRect();
    const hiddenLeft = tabRect.left < stripRect.left - 1;
    const hiddenRight = tabRect.right > stripRect.right + 1;
    if (!hiddenLeft && !hiddenRight) return;
    const delta = hiddenLeft
      ? tabRect.left - stripRect.left
      : tabRect.right - stripRect.right;
    strip.scrollTo({ left: strip.scrollLeft + delta, behavior: "smooth" });
  }, []);

  useEffect(() => {
    scrollActiveTabIntoView();
    let secondFrame = 0;
    const firstFrame = window.requestAnimationFrame(() => {
      scrollActiveTabIntoView();
      secondFrame = window.requestAnimationFrame(scrollActiveTabIntoView);
    });
    const timer = window.setTimeout(scrollActiveTabIntoView, 120);
    return () => {
      window.cancelAnimationFrame(firstFrame);
      window.cancelAnimationFrame(secondFrame);
      window.clearTimeout(timer);
    };
  }, [activeId, tabs, scrollActiveTabIntoView]);

  const wheelToHorizontal = (event: React.WheelEvent<HTMLDivElement>) => {
    const el = stripRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    el.scrollLeft += event.deltaY;
  };

  return (
    <div className="chrome-tabs border-border-subtle bg-workspace/35 flex h-10 shrink-0 items-stretch gap-1 border-b px-2 pt-1.5">
      {showSidebarToggle && onToggleSidebar && (
        <Hint label="展开左侧目录">
          <button
            type="button"
            aria-label="展开左侧目录"
            className="text-muted-foreground hover:text-foreground hover:bg-hover mb-1 flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md"
            onClick={onToggleSidebar}
          >
            <PanelLeft className="size-4" />
          </button>
        </Hint>
      )}
      <div
        ref={stripRef}
        className="flex min-w-0 flex-1 items-stretch gap-1 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        onWheel={wheelToHorizontal}
        role="tablist"
        aria-label="打开的文档"
      >
        {tabs.map((tab, index) => {
          const active = tab.id === activeId;
          const label = names.get(tab.path) ?? baseName(tab.path);
          const dir = parentName(tab.path);
          return (
            <ContextMenu key={tab.id}>
              <ContextMenuTrigger asChild>
                <button
                  type="button"
                  role="tab"
                  ref={active ? activeTabRef : undefined}
                  aria-selected={active}
                  data-tab-index={index}
                  onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    const stale = tabDragRef.current;
                    if (stale) {
                      if (!stale.active) return; // 同一次按下的重复事件
                      // 上次拖拽没收到 pointerup:视为取消,重新开始
                      if (stale.frameRaf != null) window.cancelAnimationFrame(stale.frameRaf);
                      tabDragRef.current = null;
                      document.body.classList.remove("yz-pointer-dragging");
                      if (stripRef.current) stripRef.current.style.pointerEvents = "";
                      setDragIndex(null);
                      overIndexRef.current = null;
                      setOverIndex(null);
                      suppressClickRef.current = false;
                    }
                    // 关闭 × 等自带点击的子元素上不发起拖拽
                    const inner = (event.target as HTMLElement).closest("[role='button']");
                    if (inner && inner !== event.currentTarget) return;
                    tabDragRef.current = {
                      index,
                      pointerId: event.pointerId,
                      startX: event.clientX,
                      startY: event.clientY,
                      x: event.clientX,
                      y: event.clientY,
                      active: false,
                      frameRaf: null,
                    };
                    // 注意:这里不能 setPointerCapture(会把 click 重定向到条带);拖起来后 onMove 再挂
                  }}
                  onClick={() => onActivate(tab.id)}
                  onAuxClick={(event) => {
                    if (event.button === 1) {
                      event.preventDefault();
                      onClose(tab.id);
                    }
                  }}
                  title={tab.path}
                  className={cn(
                    "group/tab chrome-tab relative flex h-8 min-w-[120px] max-w-[220px] shrink-0 cursor-pointer items-center gap-1.5 rounded-t-lg border border-b-0 px-2 text-left text-xs transition-colors outline-none",
                    active
                      ? "chrome-tab-active border-transparent bg-selection text-primary after:absolute after:inset-x-3 after:-bottom-[4px] after:h-[2px] after:rounded-full after:bg-primary after:content-['']"
                      : "border-transparent text-muted-foreground hover:bg-hover/65 hover:text-foreground",
                    dragIndex === index && "opacity-55",
                    overIndex === index && dragIndex !== index && "border-primary/40",
                  )}
                >
                  <TabIcon iconId={icons.get(tab.path)} active={active} />
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                  {active && <SaveGlyph state={saveState} />}
                  <span
                    role="button"
                    tabIndex={-1}
                    aria-label={`关闭 ${label}`}
                    className={cn(
                      "flex size-4 shrink-0 items-center justify-center rounded opacity-0 transition-opacity group-hover/tab:opacity-100 focus-visible:opacity-100",
                      active && "opacity-70",
                    )}
                    onClick={(event) => {
                      event.stopPropagation();
                      onClose(tab.id);
                    }}
                  >
                    <X className="size-3" />
                  </span>
                  {dir && (
                    <span className="text-muted-foreground/65 sr-only">{dir}</span>
                  )}
                </button>
              </ContextMenuTrigger>
              <ContextMenuContent>
                <ContextMenuItem onClick={() => onClose(tab.id)}>
                  <X /> 关闭标签页
                </ContextMenuItem>
                <ContextMenuItem disabled={tabs.length <= 1} onClick={() => onCloseOthers(tab.id)}>
                  <X /> 关闭其他标签页
                </ContextMenuItem>
                <ContextMenuItem
                  disabled={index <= 0}
                  onClick={() => onCloseLeft(tab.id)}
                >
                  <X /> 关闭左侧标签页
                </ContextMenuItem>
                <ContextMenuItem
                  disabled={index >= tabs.length - 1}
                  onClick={() => onCloseRight(tab.id)}
                >
                  <X /> 关闭右侧标签页
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem onClick={() => void navigator.clipboard?.writeText(tab.path)}>
                  <FileText /> 复制文档路径
                </ContextMenuItem>
                <ContextMenuItem onClick={() => onReveal(tab.path)}>
                  <FileText /> 在文件管理器中显示
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          );
        })}
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label="列出所有标签页"
            disabled={tabs.length < 2}
            className="text-muted-foreground hover:text-foreground hover:bg-hover mb-1 size-7 shrink-0 rounded-md"
          >
            <ChevronDown className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-h-72 w-64 overflow-y-auto">
          {tabs.map((tab) => {
            const active = tab.id === activeId;
            return (
              <DropdownMenuItem key={tab.id} onClick={() => onActivate(tab.id)}>
                {active ? (
                  <Check className="text-primary size-4" />
                ) : (
                  <TabIcon iconId={icons.get(tab.path)} active={false} className="size-4" />
                )}
                <span className="min-w-0 flex-1 truncate">{names.get(tab.path) ?? baseName(tab.path)}</span>
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export function DocTabsEmptyState({
  recentDocs,
  onCreateDoc,
  onOpenDoc,
  onOpenCatalog,
}: {
  recentDocs: { path: string; name: string; dir: string }[];
  onCreateDoc: () => void;
  onOpenDoc: (rel: string) => void;
  onOpenCatalog?: () => void;
}) {
  // 过渡态而非落地页:用户最可能「接着写最近那篇」,最近文档升为主内容;
  // 视觉沿用 macOS 系统设置式无边框分组面,只留「新建文档」一处主色。
  const recents = recentDocs.slice(0, 5);
  return (
    <div className="flex min-h-0 flex-1 overflow-y-auto">
      <div className="m-auto w-full max-w-[620px] px-8 py-10">
        <div className="space-y-7">
          <header>
            <h2 className="text-foreground text-[22px] leading-7 font-semibold tracking-[-0.02em]">
              没有打开的文档
            </h2>
            <p className="text-muted-foreground mt-1.5 text-[13px] leading-[1.55]">
              新建一篇,或从最近打开的文档继续。
            </p>
            <div className="mt-5 flex items-center gap-2.5">
              <Button onClick={onCreateDoc}>
                <FilePlus2 className="size-4" />
                新建文档
              </Button>
              {onOpenCatalog && (
                <Button variant="secondary" onClick={onOpenCatalog}>
                  <House className="size-4" />
                  进入首页
                </Button>
              )}
            </div>
          </header>

          {recents.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-muted-foreground px-1 text-[12px] font-medium">最近打开</h3>
              <ul
                aria-label="最近打开的文档"
                className="bg-settings-group divide-settings-separator divide-y overflow-hidden rounded-xl"
              >
                {recents.map((doc) => (
                  <li key={doc.path}>
                    <button
                      type="button"
                      title={doc.name}
                      className="hover:bg-settings-group-hover focus-visible:bg-settings-group-hover focus-visible:ring-ring/35 flex min-h-11 w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-inset"
                      onClick={() => onOpenDoc(doc.path)}
                    >
                      <FileText
                        className="text-muted-foreground/80 size-[17px] shrink-0"
                        strokeWidth={1.7}
                      />
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium tracking-[-0.01em]">
                        {doc.name}
                      </span>
                      <span className="text-muted-foreground/80 max-w-[38%] shrink-0 truncate text-xs">
                        {doc.dir || "根目录"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
