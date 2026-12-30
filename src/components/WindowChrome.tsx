/**
 * Windows 主窗自绘 Apple 式窗口头(仅 Windows Tauri 环境渲染)。
 *
 * 原生 Win32 标题栏(系统蓝色激活态)+ muda 菜单栏由系统绘制,无法材质化,
 * 故在 Rust 侧关闭 decorations 与原生菜单,改由此组件统一承担:
 * 左侧 macOS 式一级菜单条(砚知 / 文件 / 编辑 / 显示 / 窗口 / 帮助)、
 * 中间拖拽留白、右侧 — □ × 窗口控制。macOS 仍走系统菜单栏,不渲染此组件。
 *
 * 业务动作统一交给 App 既有的 onKbMenuRef 出口,保证菜单与快捷键行为一致;
 * 系统动作(最小化/最大化)直接调 Tauri 窗口 API。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  BookOpen,
  Check,
  ChevronRight,
  ClipboardPaste,
  Clock,
  Code2,
  Copy,
  Download,
  FileClock,
  FileCode2,
  FilePlus,
  FilePlus2,
  FileText,
  FileType2,
  FileUp,
  FileX2,
  Focus,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Globe,
  History,
  Info,
  Keyboard,
  Link2,
  ListTree,
  LogOut,
  Minus,
  Network,
  PanelLeft,
  PanelRight,
  PanelTop,
  Rocket,
  Save,
  Scissors,
  ScrollText,
  Settings,
  Square,
  Tags,
  TextSelect,
  Undo2,
  Redo2,
  X,
  type LucideIcon,
} from "lucide-react";
import { kbBackend } from "@/kb/backend";
import { cn } from "@/lib/utils";

export type MenuAction = {
  action: string;
  root?: string;
  path?: string;
  doc?: string;
  key?: string;
  value?: boolean;
};

export type WindowMenuState = {
  singleFile: boolean;
  hasDoc: boolean;
  leftSidebar: boolean;
  panel: boolean;
  outline: boolean;
  backlinks: boolean;
  tags: boolean;
  history: boolean;
  toolbar: boolean;
  source: boolean;
  sourceEnabled: boolean;
  focus: boolean;
  singleOutline: boolean;
};

type SysCommand =
  | "cut"
  | "copy"
  | "paste"
  | "selectAll"
  | "minimize"
  | "maximize"
  | "closeWindow"
  | "quit";

type MenuMode = "kb" | "single";

type Item = {
  kind: "item";
  label: string;
  icon?: LucideIcon;
  /** 仅在该模式下显示;缺省表示两种模式都可用 */
  mode?: MenuMode;
  shortcut?: string;
  disabled?: boolean;
  checked?: boolean;
  action?: MenuAction;
  sys?: SysCommand;
};

type Submenu = {
  kind: "submenu";
  label: string;
  icon?: LucideIcon;
  mode?: MenuMode;
  dynamic?: "recentFolders" | "recentFiles";
  items?: Item[];
};

type Entry = Item | Submenu | { kind: "separator"; mode?: MenuMode };

type MenuGroup = {
  key: string;
  label: string;
  entries: Entry[];
};

type PanelPos = { top: number; left: number };

type Props = {
  menuState: WindowMenuState;
  onMenuAction: (payload: MenuAction) => void;
};

const isWindowsTauri = () =>
  typeof navigator !== "undefined" && /Win/i.test(navigator.userAgent) && "__TAURI_INTERNALS__" in window;

// 菜单项带图标后略放宽,仍比最初的 268/260 更紧凑
const MENU_WIDTH = 252;
const SUBMENU_WIDTH = 252;
const PANEL_MAX_H = 560;

export function WindowChrome({ menuState, onMenuAction }: Props) {
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<PanelPos | null>(null);
  const [submenu, setSubmenu] = useState<string | null>(null);
  const [subPos, setSubPos] = useState<PanelPos | null>(null);
  const [maximized, setMaximized] = useState(false);
  const [recentFolders, setRecentFolders] = useState<string[]>([]);
  const [recentFiles, setRecentFiles] = useState<string[]>([]);
  const rootRef = useRef<HTMLDivElement>(null);

  // 最大化态同步(决定 □ / 还原 图标)
  useEffect(() => {
    if (!isWindowsTauri()) return;
    let disposed = false;
    let un: (() => void) | undefined;
    void import("@tauri-apps/api/window").then(async ({ getCurrentWindow }) => {
      const win = getCurrentWindow();
      setMaximized(await win.isMaximized().catch(() => false));
      const fn = await win.onResized(() => {
        void win.isMaximized().then((v) => !disposed && setMaximized(v)).catch(() => {});
      });
      if (disposed) fn();
      else un = fn;
    });
    return () => {
      disposed = true;
      un?.();
    };
  }, []);

  // 菜单打开时刷新最近文件夹/文件;关闭时收起所有子菜单
  useEffect(() => {
    if (!activeMenu) {
      setSubmenu(null);
      setSubPos(null);
      return;
    }
    void Promise.all([kbBackend.getRecent(), kbBackend.getRecentFiles()])
      .then(([folders, files]) => {
        setRecentFolders(folders.recent.slice(0, 10));
        setRecentFiles(files.recent.slice(0, 10));
      })
      .catch(() => {});
  }, [activeMenu]);

  const closeMenu = useCallback(() => {
    setActiveMenu(null);
    setMenuPos(null);
    setSubmenu(null);
    setSubPos(null);
  }, []);

  // 点击外部 / Esc 关闭菜单
  useEffect(() => {
    if (!activeMenu) return;
    const onDown = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("[data-window-chrome-menu]") || el.closest("[data-window-chrome-menubar]")) return;
      closeMenu();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeMenu();
      }
    };
    document.addEventListener("mousedown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [activeMenu, closeMenu]);

  const openMenu = useCallback((key: string, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const top = Math.min(r.bottom + 2, window.innerHeight - PANEL_MAX_H - 12);
    setMenuPos({
      top: Math.max(8, top),
      left: Math.min(r.left, window.innerWidth - MENU_WIDTH - 8),
    });
    setActiveMenu(key);
    setSubmenu(null);
    setSubPos(null);
  }, []);

  const winControl = useCallback(async (cmd: SysCommand) => {
    if (cmd === "cut" || cmd === "copy" || cmd === "paste" || cmd === "selectAll") {
      document.execCommand(cmd);
      return;
    }
    if (cmd === "closeWindow" || cmd === "quit") return;
    if (!isWindowsTauri()) return;
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    const win = getCurrentWindow();
    if (cmd === "minimize") await win.minimize().catch(() => {});
    else if (cmd === "maximize") await win.toggleMaximize().catch(() => {});
  }, []);

  const select = useCallback(
    (item: Item) => {
      closeMenu();
      if (item.sys) {
        if (item.sys === "closeWindow" || item.sys === "quit") {
          onMenuAction({ action: item.sys === "quit" ? "quit" : "close-window" });
        } else {
          void winControl(item.sys);
        }
        return;
      }
      if (item.action) onMenuAction(item.action);
    },
    [closeMenu, onMenuAction, winControl],
  );

  const s = menuState;
  const menus = useMemo<MenuGroup[]>(
    () => [
      {
        key: "app",
        label: "砚知",
        entries: [
          { kind: "item", label: "关于砚知", icon: Info, action: { action: "about" } },
          { kind: "item", label: "设置…", icon: Settings, shortcut: "Ctrl+,", action: { action: "settings" } },
          { kind: "separator" },
          { kind: "item", label: "退出砚知", icon: LogOut, sys: "quit" },
        ],
      },
      {
        key: "file",
        label: "文件",
        entries: [
          { kind: "item", label: "新建知识库…", icon: FolderPlus, mode: "kb", action: { action: "new" } },
          { kind: "item", label: "打开知识库…", icon: FolderOpen, mode: "kb", action: { action: "open" } },
          {
            kind: "item",
            label: "打开 Markdown 文件…",
            icon: FileText,
            shortcut: "Ctrl+O",
            action: { action: "open-single" },
          },
          {
            kind: "item",
            label: "新建 Markdown 文件…",
            icon: FilePlus2,
            mode: "single",
            action: { action: "new-single" },
          },
          { kind: "submenu", label: "打开最近文件夹", icon: Clock, mode: "kb", dynamic: "recentFolders" },
          { kind: "submenu", label: "打开最近文件", icon: FileClock, dynamic: "recentFiles" },
          { kind: "separator" },
          {
            kind: "item",
            label: s.singleFile ? "保存" : "立即保存",
            icon: Save,
            shortcut: "Ctrl+S",
            action: { action: "save-doc" },
          },
          {
            kind: "item",
            label: "另存为…",
            icon: FilePlus,
            mode: "single",
            shortcut: "Ctrl+Shift+S",
            action: { action: "save-single-as" },
          },
          {
            kind: "item",
            label: "关闭文件",
            icon: FileX2,
            mode: "single",
            action: { action: "close-single" },
          },
          {
            kind: "item",
            label: "存入知识库…",
            icon: FolderInput,
            mode: "single",
            action: { action: "save-single-to-kb" },
          },
          { kind: "separator" },
          {
            kind: "item",
            label: "导入 Markdown…",
            icon: FileUp,
            mode: "kb",
            action: { action: "import-md" },
          },
          {
            kind: "submenu",
            label: "导出",
            icon: Download,
            items: [
              {
                kind: "item",
                label: "导出 Markdown…",
                icon: FileCode2,
                mode: "kb",
                action: { action: "export-md" },
              },
              { kind: "item", label: "导出离线 HTML…", icon: Globe, action: { action: "export-html" } },
              { kind: "item", label: "导出 Word (.docx)…", icon: FileText, action: { action: "export-docx" } },
              { kind: "item", label: "导出 PDF…", icon: FileType2, action: { action: "export-pdf" } },
            ],
          },
        ],
      },
      {
        key: "edit",
        label: "编辑",
        entries: [
          { kind: "item", label: "撤销", icon: Undo2, shortcut: "Ctrl+Z", action: { action: "undo" } },
          { kind: "item", label: "重做", icon: Redo2, shortcut: "Ctrl+Shift+Z", action: { action: "redo" } },
          { kind: "separator" },
          { kind: "item", label: "剪切", icon: Scissors, shortcut: "Ctrl+X", sys: "cut" },
          { kind: "item", label: "复制", icon: Copy, shortcut: "Ctrl+C", sys: "copy" },
          { kind: "item", label: "粘贴", icon: ClipboardPaste, shortcut: "Ctrl+V", sys: "paste" },
          { kind: "item", label: "全选", icon: TextSelect, shortcut: "Ctrl+A", sys: "selectAll" },
        ],
      },
      {
        key: "view",
        label: "显示",
        entries: [
          {
            kind: "item",
            label: "左侧目录",
            icon: PanelLeft,
            mode: "kb",
            checked: s.leftSidebar,
            action: { action: "view", key: "leftSidebar", value: !s.leftSidebar },
          },
          {
            kind: "item",
            label: "右侧面板",
            icon: PanelRight,
            mode: "kb",
            checked: s.panel,
            action: { action: "view", key: "panel", value: !s.panel },
          },
          { kind: "separator" },
          {
            kind: "item",
            label: "大纲",
            icon: ListTree,
            checked: s.singleFile ? s.singleOutline : s.outline,
            disabled: !s.singleFile && !s.panel,
            action: {
              action: "view",
              key: "outline",
              value: !(s.singleFile ? s.singleOutline : s.outline),
            },
          },
          {
            kind: "item",
            label: "反向链接",
            icon: Link2,
            mode: "kb",
            checked: s.backlinks,
            disabled: !s.panel,
            action: { action: "view", key: "backlinks", value: !s.backlinks },
          },
          {
            kind: "item",
            label: "标签",
            icon: Tags,
            mode: "kb",
            checked: s.tags,
            disabled: !s.panel,
            action: { action: "view", key: "tags", value: !s.tags },
          },
          {
            kind: "item",
            label: "历史版本",
            icon: History,
            mode: "kb",
            checked: s.history,
            disabled: !s.panel,
            action: { action: "view", key: "history", value: !s.history },
          },
          { kind: "separator" },
          {
            kind: "item",
            label: "工具栏",
            icon: PanelTop,
            checked: s.toolbar,
            action: { action: "view", key: "toolbar", value: !s.toolbar },
          },
          {
            kind: "item",
            label: "源码模式",
            icon: Code2,
            checked: s.source,
            disabled: !s.sourceEnabled,
            action: { action: "view", key: "source", value: !s.source },
          },
          { kind: "separator" },
          {
            kind: "item",
            label: "专注模式",
            icon: Focus,
            checked: s.focus,
            action: { action: "view", key: "focus", value: !s.focus },
          },
          { kind: "separator" },
          { kind: "item", label: "文档图谱", icon: Network, mode: "kb", action: { action: "graph" } },
        ],
      },
      {
        key: "window",
        label: "窗口",
        entries: [
          { kind: "item", label: "最小化", icon: Minus, sys: "minimize" },
          { kind: "item", label: maximized ? "还原" : "最大化", icon: Copy, sys: "maximize" },
          { kind: "separator" },
          {
            kind: "item",
            label: "关闭标签页",
            icon: X,
            mode: "kb",
            shortcut: "Ctrl+W",
            action: { action: "close-tab" },
          },
          { kind: "item", label: "关闭窗口", icon: LogOut, shortcut: "Ctrl+Shift+W", sys: "closeWindow" },
        ],
      },
      {
        key: "help",
        label: "帮助",
        entries: [
          { kind: "item", label: "快捷键说明", icon: Keyboard, action: { action: "help-keys" } },
          { kind: "separator" },
          {
            kind: "submenu",
            label: "使用文档",
            icon: BookOpen,
            items: [
              { kind: "item", label: "快速上手", icon: Rocket, action: { action: "help-doc", doc: "quick-start" } },
              { kind: "item", label: "Markdown 能力示例", icon: FileCode2, action: { action: "help-doc", doc: "markdown" } },
            ],
          },
          { kind: "separator" },
          { kind: "item", label: "更新日志", icon: ScrollText, action: { action: "changelog" } },
        ],
      },
    ],
    [maximized, s],
  );

  // 按当前模式隐藏不适用项(而非置灰):单文件与知识库菜单各自聚焦
  const mode: MenuMode = s.singleFile ? "single" : "kb";
  const keep = <T extends { mode?: MenuMode }>(list: T[]) =>
    list.filter((entry) => !entry.mode || entry.mode === mode);
  const visibleMenus = menus.map((group) => ({
    ...group,
    entries: keep(group.entries).map((entry) =>
      entry.kind === "submenu" && entry.items ? { ...entry, items: keep(entry.items) } : entry,
    ),
  }));

  if (!isWindowsTauri()) return null;

  const renderItem = (item: Item, keyPrefix = "") => {
    const Icon = item.icon;
    return (
      <button
        key={`${keyPrefix}${item.label}-${item.shortcut ?? ""}`}
        type="button"
        role={item.checked === undefined ? "menuitem" : "menuitemcheckbox"}
        aria-checked={item.checked}
        disabled={item.disabled}
        className={cn(
          "group mx-1 flex h-7 w-[calc(100%-0.5rem)] cursor-pointer items-center gap-2 rounded-md px-2.5 text-left text-[13px] outline-none transition-colors",
          "hover:bg-primary hover:text-primary-foreground focus-visible:bg-primary focus-visible:text-primary-foreground",
          "disabled:pointer-events-none disabled:opacity-35",
        )}
        onClick={() => select(item)}
      >
        {Icon ? (
          <Icon
            className="text-muted-foreground group-hover:text-primary-foreground size-3.5 shrink-0"
            strokeWidth={1.75}
          />
        ) : (
          <span className="size-3.5 shrink-0" />
        )}
        <span className="min-w-0 flex-1 truncate" title={item.label}>
          {item.label}
        </span>
        {item.shortcut && (
          <span className="text-muted-foreground/75 group-hover:text-primary-foreground/75 shrink-0 pl-3 text-[11px] tabular-nums">
            {item.shortcut}
          </span>
        )}
        {item.checked && <Check className="size-3.5 shrink-0" />}
      </button>
    );
  };

  const renderEntry = (entry: Entry, i: number) => {
    if (entry.kind === "separator") {
      return <div key={`sep-${i}`} role="separator" className="bg-settings-separator mx-3 my-1 h-px" />;
    }
    if (entry.kind === "submenu") {
      const key = `${activeMenu}:${entry.label}`;
      const items: Item[] =
        entry.dynamic === "recentFolders"
          ? recentFolders.length
            ? recentFolders.map((root) => ({
                kind: "item",
                label: root,
                icon: Folder,
                action: { action: "open-recent", root },
              }))
            : [{ kind: "item", label: "暂无最近打开", icon: Folder, disabled: true }]
          : entry.dynamic === "recentFiles"
            ? recentFiles.length
              ? recentFiles.map((path) => ({
                  kind: "item",
                  label: path.split(/[\\/]/).pop() ?? path,
                  icon: FileText,
                  action: { action: "open-recent-single", path },
                }))
              : [{ kind: "item", label: "暂无最近文件", icon: FileText, disabled: true }]
            : (entry.items ?? []);
      const expanded = submenu === key;
      // 二级面板挂在 body,避免被一级菜单的滚动容器裁切
      const openSub = (el: HTMLElement) => {
        const r = el.getBoundingClientRect();
        const panelH = Math.min(window.innerHeight * 0.6, 380);
        setSubPos({
          top: Math.max(8, Math.min(r.top, window.innerHeight - panelH - 12)),
          left: Math.min(r.right - 1, window.innerWidth - SUBMENU_WIDTH - 8),
        });
        setSubmenu(key);
      };
      return (
        <div
          key={key}
          className="relative"
          onMouseEnter={(e) => openSub(e.currentTarget)}
          onMouseLeave={() => setSubmenu((cur) => (cur === key ? null : cur))}
        >
          <button
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={expanded}
            onClick={(e) => (expanded ? setSubmenu(null) : openSub(e.currentTarget))}
            className={cn(
              "group mx-1 flex h-7 w-[calc(100%-0.5rem)] cursor-pointer items-center gap-2 rounded-md px-2.5 text-left text-[13px] outline-none transition-colors",
              expanded
                ? "bg-primary text-primary-foreground"
                : "hover:bg-primary hover:text-primary-foreground focus-visible:bg-primary focus-visible:text-primary-foreground",
            )}
          >
            {entry.icon ? (
              <entry.icon
                className="text-muted-foreground group-hover:text-primary-foreground size-3.5 shrink-0"
                strokeWidth={1.75}
              />
            ) : (
              <span className="size-3.5 shrink-0" />
            )}
            <span className="min-w-0 flex-1 truncate">{entry.label}</span>
            <ChevronRight className="size-3.5 shrink-0 opacity-70" />
          </button>
          {expanded &&
            subPos &&
            createPortal(
              <div
                role="menu"
                data-window-chrome-menu
                style={{ top: subPos.top, left: subPos.left, width: SUBMENU_WIDTH }}
                className="bg-popover/95 fixed z-[9999] rounded-xl py-1.5 shadow-[0_18px_50px_-14px_color-mix(in_oklab,var(--foreground)_38%,transparent)] ring-1 ring-border-subtle/70 backdrop-blur-xl"
                onMouseEnter={() => setSubmenu(key)}
                onMouseLeave={() => setSubmenu((cur) => (cur === key ? null : cur))}
              >
                <div className="max-h-[min(60vh,380px)] overflow-y-auto">
                  {items.map((item, j) => renderItem(item, `sub-${j}-`))}
                </div>
              </div>,
              document.body,
            )}
        </div>
      );
    }
    return <div key={`${entry.label}-${i}`}>{renderItem(entry)}</div>;
  };

  const triggerDrag = async () => {
    if (!isWindowsTauri()) return;
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    void getCurrentWindow().toggleMaximize().catch(() => {});
  };

  const activeEntries = visibleMenus.find((m) => m.key === activeMenu)?.entries ?? [];

  return (
    <div
      ref={rootRef}
      className="bg-workspace relative flex h-[38px] shrink-0 items-center select-none"
    >
      {/* 左侧:macOS 式一级菜单条,平铺 砚知 / 文件 / 编辑 / 显示 / 窗口 / 帮助 */}
      <div data-window-chrome-menubar className="relative z-20 flex h-full items-center gap-0.5 pl-2">
        <img
          src="/app-icon.png"
          alt=""
          className="mr-1 size-[17px] shrink-0 rounded-[4px]"
          draggable={false}
        />
        {visibleMenus.map((group) => {
          const active = activeMenu === group.key;
          return (
            <button
              key={group.key}
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={active}
              onMouseEnter={(e) => {
                // macOS 惯例:已展开一个菜单时横向掠过即可切换,未展开时不误弹
                if (activeMenu) openMenu(group.key, e.currentTarget);
              }}
              onClick={(e) => (active ? closeMenu() : openMenu(group.key, e.currentTarget))}
              className={cn(
                "flex h-7 cursor-pointer items-center rounded-md px-2.5 text-[13px] outline-none transition-colors",
                group.key === "app" && "font-medium",
                active
                  ? "bg-foreground/[0.08]"
                  : "hover:bg-foreground/[0.06] focus-visible:bg-foreground/[0.06]",
              )}
            >
              {group.label}
            </button>
          );
        })}
      </div>

      {/* 中间:可拖拽留白,双击最大化/还原 */}
      <div
        data-tauri-drag-region
        className="h-full min-w-0 flex-1 cursor-default"
        onDoubleClick={() => void triggerDrag()}
      />

      {/* 右侧:Apple 式纤细 — □ × */}
      <div className="relative z-20 flex h-full items-stretch">
        <button
          type="button"
          aria-label="最小化"
          title="最小化"
          className="text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground flex w-11 cursor-pointer items-center justify-center outline-none transition-colors"
          onClick={() => void winControl("minimize")}
        >
          <Minus size={11} strokeWidth={1.6} />
        </button>
        <button
          type="button"
          aria-label={maximized ? "还原" : "最大化"}
          title={maximized ? "还原" : "最大化"}
          className="text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground flex w-11 cursor-pointer items-center justify-center outline-none transition-colors"
          onClick={() => void winControl("maximize")}
        >
          {maximized ? <Copy size={10} strokeWidth={1.6} /> : <Square size={10} strokeWidth={1.6} />}
        </button>
        <button
          type="button"
          aria-label="关闭"
          title="关闭"
          className="text-muted-foreground hover:bg-destructive hover:text-destructive-foreground flex w-11 cursor-pointer items-center justify-center outline-none transition-colors"
          onClick={() => onMenuAction({ action: "close-window" })}
        >
          <X size={12} strokeWidth={1.6} />
        </button>
      </div>

      {/* 一级菜单下拉面板:portal 到 body,按触发按钮对齐 */}
      {activeMenu &&
        menuPos &&
        createPortal(
          <div
            role="menu"
            data-window-chrome-menu
            style={{ top: menuPos.top, left: menuPos.left, width: MENU_WIDTH }}
            className="bg-popover/95 fixed z-[9998] rounded-xl py-1.5 shadow-[0_20px_60px_-16px_color-mix(in_oklab,var(--foreground)_40%,transparent)] ring-1 ring-border-subtle/70 backdrop-blur-xl"
            onMouseEnter={() => setSubmenu(null)}
          >
            <div className="max-h-[min(72vh,560px)] overflow-y-auto">
              {activeEntries.map((entry, i) => renderEntry(entry, i))}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
