import { Suspense, lazy, useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import type { Editor } from "@tiptap/react";
import type { EditorOptions } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import { baseExtensions } from "./extensions";
import { mdToHtml } from "./markdown/md-instance";
import { docToMarkdown } from "./markdown/serialize";
import {
  SlashMenuExtension,
  setSlashAiHandler,
  setSlashAttachmentPicker,
  setSlashEmojiPicker,
  setSlashImagePicker,
} from "./slash-command";
import { setAttachmentOpener } from "./extensions/attachment";
import { cleanPastedHtml } from "./paste-clean";
import { handleMarkdownPaste } from "./markdown-paste";
import { insertImage } from "./extensions/image-card";
import {
  setCodeLanguageRecents,
  setCodeLanguageUsedHandler,
} from "./extensions/code-block-card";
import { isImageFile } from "../kb/image-compress";
import { ImageLightbox } from "./panel/ImageLightbox";
import { closeFind, FindReplaceExtension, setSearch } from "./find-replace";
import { EditorToolbar } from "./toolbar/EditorToolbar";
import { FindReplaceBar } from "./toolbar/FindReplaceBar";
import { ImageToolbar } from "./toolbar/ImageToolbar";
import { TableToolbar } from "./toolbar/TableToolbar";
import {
  TABLE_HEIGHTS_META,
  TABLE_VALIGNS_META,
  TABLE_WIDTHS_META,
  applySavedTableHeights,
  applySavedTableVAligns,
  applySavedTableWidths,
  type StoredVAlign,
  type TableHeightsChange,
  type TableVAlignsChange,
  type TableWidthsChange,
} from "./extensions/table-resize";
import { TableContextMenu } from "./toolbar/TableContextMenu";
import { EditorContextMenu } from "./toolbar/EditorContextMenu";
import { TableCellCopy } from "./toolbar/TableCellCopy";
import { WikiLinkSuggestExtension, type WikiDocRef } from "./wiki-link-command";
import { HeadingBadge } from "./extensions/heading-badge";
import { MoveBlock } from "./extensions/move-block";
import { TabIndent, setTabIndentSize } from "./extensions/tab-indent";
import { handleWikiLinkPaste } from "./wiki-link-paste";
import { handleImageURLPaste } from "./image-url-paste";
import { clearEditorHistory } from "./clear-history";
import { DocSkeleton } from "../components/doc-skeleton";
import { EmojiPickerPanel } from "../components/emoji-picker-panel";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";

const MarkdownSourceEditor = lazy(() => import("./source-mode/MarkdownSourceEditor"));
type MarkdownSourceOutlineController = import("./source-mode/MarkdownSourceEditor").MarkdownSourceOutlineController;
type MarkdownSourceCursorApi = import("./source-mode/MarkdownSourceEditor").MarkdownSourceCursorApi;
import { mdOffsetToPmPos, pmPosToMdOffset } from "./source-mode/cursor-map";
import { DEFAULT_SHORTCUTS, shortcutMatches, type ShortcutBindings } from "../shortcuts";
import type { CodeThemeId } from "../settings";
import { scrollCaretToTypewriterLine } from "./typewriter";
import { AiChrome } from "../ai/AiChrome";
import { setCardAiHandler } from "../ai/card-bridge";
import { SelectionBubble } from "./toolbar/SelectionBubble";
import { EDITOR_COLUMN_CLASS } from "./layout";
import type { AiSession } from "../ai/useAiSession";
import { TextSelection, type Transaction } from "@tiptap/pm/state";
import "./editor.css";

/**
 * M1 正式编辑器组件:markdown 进(md → HTML → 编辑器 DOMParser)、markdown 出(单路径序列化)。
 * onUpdate 去抖 300ms 回调 onMarkdownChange;自动保存落盘在 useKb(M3)。
 */

const CHANGE_DEBOUNCE_MS = 300;

function isEmptyMarkdown(markdown: string): boolean {
  return markdown.trim().length === 0;
}

/** 外部读盘 loading 防闪烁:160ms 内读完不亮遮罩;一旦亮起至少保留 240ms */
const READ_VEIL_DELAY_MS = 160;
const READ_VEIL_MIN_MS = 240;

/**
 * 延迟亮起 + 最短停留的 loading 指示。
 * 本地小文档几十毫秒读完时不再一闪而过弹遮罩;慢读盘才真正出现且不会「刚亮就灭」。
 */
function useDelayedFlag(active: boolean, delayMs: number, minMs: number): boolean {
  const [visible, setVisible] = useState(false);
  const shownAtRef = useRef(0);

  useEffect(() => {
    let timer: number | undefined;
    if (active && !visible) {
      timer = window.setTimeout(() => {
        shownAtRef.current = Date.now();
        setVisible(true);
      }, delayMs);
    } else if (!active && visible) {
      const remain = Math.max(0, minMs - (Date.now() - shownAtRef.current));
      timer = window.setTimeout(() => setVisible(false), remain);
    }
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [active, delayMs, minMs, visible]);

  return visible;
}

/**
 * 文档过渡纸面:用不透明纸色盖住换文解析与滚动恢复,完成后保留 210ms 做纯 opacity 淡出。
 * 底层正文先就位、遮罩再淡出 → 真正的交叉淡化,不会出现白屏空档或二次跳动。
 * 淡出阶段立即摘掉 role="status"(加载已结束,屏幕阅读器不重复播报)。
 */
function DocLoadingVeil({ active }: { active: boolean }) {
  const [mounted, setMounted] = useState(active);
  useEffect(() => {
    if (active) {
      setMounted(true);
      return;
    }
    if (!mounted) return;
    const timer = window.setTimeout(() => setMounted(false), 210);
    return () => window.clearTimeout(timer);
  }, [active, mounted]);

  if (!mounted) return null;
  const busyProps = active
    ? { role: "status", "aria-label": "正在打开文档", "aria-live": "polite" as const }
    : { "aria-hidden": true as const };
  return (
    <div
      {...busyProps}
      className={`yz-loading-veil absolute inset-0 z-30 flex flex-col justify-center ${
        active ? "yz-loading-veil-in" : "pointer-events-none opacity-0"
      }`}
    >
      <DocSkeleton />
    </div>
  );
}

/** 正文纯透明度淡入(不带位移,避免和滚动恢复叠加产生「跳一下」的感觉) */
function playSurfaceFade(surface: HTMLDivElement | null) {
  if (!surface?.isConnected) return;
  surface.classList.remove("yz-doc-enter", "yz-doc-fade");
  void surface.offsetWidth; // 连续切文档时强制重启动画
  surface.classList.add("yz-doc-fade");
}

/** 粘贴/拖拽进来的图片文件(剪贴板含 files 时优先于 HTML 清洗路径) */
const imageFilesOf = (list: FileList | null | undefined): File[] =>
  Array.from(list ?? []).filter(isImageFile);

interface YanzhiEditorProps {
  /** 初始与外部切换内容(openDoc 后 prop 变化 → setContent 重载) */
  markdown: string;
  onMarkdownChange?: (markdown: string) => void;
  /** 编辑器实例就绪后回调(TOC 等外层面板消费) */
  onReady?: (editor: Editor) => void;
  /** 编辑区滚动容器挂载回调(滚动联动面板消费) */
  scrollContainerRef?: (el: HTMLDivElement | null) => void;
  /** 文档头插槽:标题与正文同处一个滚动面,对齐语雀式阅读/编辑布局 */
  docHeader?: ReactNode;
  /** 顶部提示条插槽:渲染在格式工具栏下方、正文滚动区上方(如单文件外部修改提示) */
  topBanner?: ReactNode;
  /** 源码模式 CodeMirror 挂载/卸载;右侧大纲用它按源码行定位 */
  onSourceOutlineController?: (controller: MarkdownSourceOutlineController | null) => void;
  /** `[[` 检索文档列表(每次唤起取最新;见 wiki-link-command) */
  wikiDocs?: () => WikiDocRef[];
  /** 点击双链跳转(应用层负责解析目标,未命中提示「目标不存在或已移动」) */
  onOpenWikiLink?: (target: string, options?: { newTab?: boolean }) => void;
  /** 粘贴/拖拽图片字节 → assets 落盘,返回可插入 src;由应用层接知识库 */
  onImageFiles?: (files: File[]) => Promise<string[]>;
  /** 斜杠菜单「图片」的文件选择入口(返回 src 列表,取消 null) */
  onPickImage?: () => Promise<string[] | null>;
  /** 图片工具条「从文件替换」:选图落 assets 后返回新 src(取消 null) */
  onReplaceImage?: () => Promise<string | null>;
  /** 斜杠菜单「附件」的文件选择入口(返回名称+相对路径列表,取消 null;6.1.5) */
  onPickAttachment?: () => Promise<{ name: string; href: string }[] | null>;
  /** 点击附件卡唤起系统打开(应用层解析库内路径并提示失败;6.1.5) */
  onOpenAttachment?: (href: string) => void;
  /** 全局搜索定位信号(打开文档后跳首个命中并高亮,seq 保证同文档也能触发) */
  locateSignal?: { term: string; seq: number } | null;
  /**
   * 打开文档后取回上次光标/滚动位置(应用层从内存/meta 取)。
   * 必须在 setContent **之前**取:换文档会重置选区,取晚了只剩起始位置。
   * 传入即将呈现的文档 path,避免切文档瞬间 currentPath 与正文尚未对齐时读串。
   */
  getRestoreCursor?: (path: string) => { pos: number; scrollTop: number } | null;
  /** 读取文档保存的表格列宽偏好(meta;null 表示没有) */
  getTableWidths?: (path: string) => Record<string, number[]> | null;
  /** 表格列宽变更/清除(拖拽或自适应),由应用层写入 meta */
  onTableWidthsChange?: (path: string, tableKey: string, widths: number[] | null) => void;
  /** 读取文档保存的表格行高偏好(meta;null 表示没有) */
  getTableHeights?: (path: string) => Record<string, (number | null)[]> | null;
  /** 表格行高变更(拖拽),由应用层写入 meta */
  onTableHeightsChange?: (
    path: string,
    tableKey: string,
    heights: (number | null)[] | null,
  ) => void;
  /** 读取文档保存的表格列垂直对齐偏好(meta;null 表示没有) */
  getTableVAligns?: (path: string) => Record<string, StoredVAlign[]> | null;
  /** 表格列垂直对齐变更,由应用层写入 meta */
  onTableVAlignsChange?: (
    path: string,
    tableKey: string,
    vAligns: StoredVAlign[] | null,
  ) => void;
  /** 当前 markdown 所属文档路径;切文档/同文档改名都会变化,用于恢复点与就绪回调 */
  contentPath?: string | null;
  /** 正文装载代次:真正读取/呈现另一篇文档时递增;同文档改名保持不变,避免误重载 */
  contentEpoch?: number;
  /** 外部读取中(知识库打开未缓存文档):先盖住旧正文亮 loading,读完再由 markdown 切换接管 */
  contentReading?: boolean;
  /** 正文已 setContent 并恢复选区后回调;应用层据此才开始把选区记到该 path */
  onContentReady?: (path: string) => void;
  /**
   * 切文档前由应用层调用:立刻把去抖中的最新稿推给 onMarkdownChange。
   * 必须在 path 切换之前冲刷,否则会把旧正文写进新 path 的 dirty。
   */
  flushPendingRef?: MutableRefObject<(() => void) | null>;
  /** §8 编辑器设置:特殊卡片边框;false → 容器挂 yz-flat-cards(边框透明) */
  cardBorder?: boolean;
  /** 内置离线代码块主题;作用于正文表面,避免污染壳层其它 --code-* 用途 */
  codeTheme?: CodeThemeId;
  /** §8 编辑器:表格单元格悬停复制,默认关 */
  tableCellCopy?: boolean;
  onToggleTableCellCopy?: () => void;
  /** 显示菜单「工具栏」:编辑器顶部格式条,默认显示 */
  showToolbar?: boolean;
  /** 显示菜单 / 状态栏 / 面包屑把源码模式设成这个值 */
  sourceModeApiRef?: MutableRefObject<((next: boolean) => void) | null>;
  /** 源码模式开关变化;卸载时回 false,菜单勾选跟这个走 */
  onSourceModeChange?: (active: boolean) => void;
  /** 正文/代码块/源码态按一次 Tab 插入的缩进字符数 */
  tabIndentSize?: number;
  /**
   * 打字机滚动(专注模式子项):输入/键盘移光标时保持光标在视口中线附近。
   * 由应用层在 focusMode && settings.typewriterMode 时打开。
   */
  typewriter?: boolean;
  /** V3 可自定义全局快捷键 */
  shortcuts?: ShortcutBindings;
  /** 代码语言选择器最近使用项 */
  codeLanguageRecents?: string[];
  onCodeLanguageUsed?: (language: string) => void;
  /** 导出当前文档(右键菜单「文档」分组) */
  onExportMd?: () => void;
  onExportHtml?: () => void;
  onExportDocx?: () => void;
  onExportPdf?: () => void;
  /** AI BYOK(§7.8):总开关开且测试通过后才挂浮动条/右键;/ai 经 session */
  aiReady?: boolean;
  aiSession?: AiSession | null;
  onNeedAiSettings?: () => void;
}

/**
 * 恢复上次编辑位置:选区仅在保存点仍有效时恢复,越界时不拉到文末。
 * 滚动先同步写一次,再多帧补写:长文 setContent 后图片/代码块 NodeView 会继续撑高,
 * 只写一帧会被 clamp 到接近顶部,切回就像「没记位置」。
 * isCurrent 与切文档代数对齐,过期的 rAF 不得改写新文档的 scrollTop。
 * onReady:滚动连续稳定后回调(切文档时用来揭开被藏住的正文,避免闪旧文/跳滚动)。
 */
function restoreCursor(
  editor: Editor,
  restore: { pos: number; scrollTop: number },
  scrollEl: HTMLElement | null,
  isCurrent: () => boolean,
  onPrimeFocus?: () => void,
  onReady?: () => void,
): void {
  const max = editor.state.doc.content.size;
  // 保存点越界(文档被外部改短/元数据滞后)时夹到 doc 末尾会让光标落底,
  // PM 再把选区滚进视口,把刚恢复的 scrollTop 顶掉 —— 症状就是「打开文档光标在底部」。
  // 越界直接放弃选区恢复(停在文首),只恢复滚动位置。
  if (restore.pos < max) {
    try {
      const tr = editor.state.tr.setSelection(
        TextSelection.near(editor.state.doc.resolve(restore.pos)),
      );
      tr.setMeta("addToHistory", false);
      editor.view.dispatch(tr);
    } catch {
      /* 位置解析失败就算了,停在文首 */
    }
  }
  if (!scrollEl) {
    onPrimeFocus?.();
    onReady?.();
    return;
  }
  const target = Math.max(0, restore.scrollTop);
  scrollEl.scrollTop = target;
  // 顶部(或几乎顶部):一帧都不多等,直接同步聚焦收尾;缓存切回最常见的就是这里
  if (target <= 8) {
    onPrimeFocus?.();
    onReady?.();
    return;
  }
  let tries = 0;
  let stableFrames = 0;
  let primedFocus = false;
  let readySent = false;
  let userTookOver = false;
  // 滚动已同步写到目标位,后台只需等图片/代码卡撑高后微差修正;少量稳定帧即可收尾
  const MIN_SETTLE_FRAMES = 3;
  const REQUIRED_STABLE_FRAMES = 2;
  const notifyReady = () => {
    if (readySent) return;
    readySent = true;
    onReady?.();
  };
  // PM/浏览器可能在下一轮 selection flush 里把光标滚进视口,晚于一次 rAF 校正;
  // 补写窗口内持续钉住目标位。用户一旦主动滚动/按键,立即让位,不跟用户抢滚动条。
  const cancelByUser = () => {
    userTookOver = true;
    detachUserGuards();
    notifyReady();
  };
  const detachUserGuards = () => {
    for (const [event, handler] of userGuards) {
      scrollEl.removeEventListener(event, handler, true);
    }
  };
  const userGuards: [string, () => void][] = [
    ["pointerdown", cancelByUser],
    ["wheel", cancelByUser],
    ["touchstart", cancelByUser],
    ["keydown", cancelByUser],
  ];
  for (const [event, handler] of userGuards) {
    scrollEl.addEventListener(event, handler, { capture: true, passive: true });
  }
  const applyScroll = () => {
    if (!isCurrent() || !scrollEl.isConnected || userTookOver) {
      detachUserGuards();
      notifyReady();
      return;
    }
    const before = scrollEl.scrollTop;
    const layoutMax = scrollEl.scrollHeight - scrollEl.clientHeight;
    // jsdom 无布局时保留目标值;真实浏览器里目标超过可滚动范围则接受 clamp 后的最大值。
    const expected =
      layoutMax > 0 ? Math.min(target, layoutMax) : target;
    const heldAtFrameStart = Math.abs(before - expected) <= 1;
    scrollEl.scrollTop = target;
    const after = scrollEl.scrollTop;
    tries += 1;
    stableFrames =
      heldAtFrameStart && Math.abs(after - expected) <= 1
        ? stableFrames + 1
        : 0;

    const settled =
      tries >= MIN_SETTLE_FRAMES && stableFrames >= REQUIRED_STABLE_FRAMES;
    if (settled && !primedFocus) {
      // 先在正文仍隐藏时聚焦,让 PM/浏览器处理 selection flush;
      // 若它挪动滚动条,继续钉回目标位。等二次稳定后才揭开正文。
      primedFocus = true;
      stableFrames = 0;
      onPrimeFocus?.();
      window.requestAnimationFrame(applyScroll);
      return;
    }
    if ((settled && primedFocus) || tries >= 24) {
      detachUserGuards();
      notifyReady();
      return;
    }
    window.requestAnimationFrame(applyScroll);
  };
  window.requestAnimationFrame(applyScroll);
}

export function YanzhiEditor({
  markdown,
  onMarkdownChange,
  onReady,
  scrollContainerRef,
  docHeader,
  topBanner,
  onSourceOutlineController,
  wikiDocs,
  onOpenWikiLink,
  onImageFiles,
  onPickImage,
  onReplaceImage,
  onPickAttachment,
  onOpenAttachment,
  locateSignal,
  getRestoreCursor,
  getTableWidths,
  onTableWidthsChange,
  getTableHeights,
  onTableHeightsChange,
  getTableVAligns,
  onTableVAlignsChange,
  contentPath = null,
  contentEpoch = 0,
  contentReading = false,
  onContentReady,
  flushPendingRef,
  cardBorder = true,
  codeTheme = "yanzhi",
  tableCellCopy = false,
  onToggleTableCellCopy,
  showToolbar = true,
  sourceModeApiRef,
  onSourceModeChange,
  tabIndentSize = 4,
  typewriter = false,
  shortcuts = DEFAULT_SHORTCUTS,
  codeLanguageRecents = [],
  onCodeLanguageUsed,
  onExportMd,
  onExportHtml,
  onExportDocx,
  onExportPdf,
  aiReady = false,
  aiSession = null,
  onNeedAiSettings,
}: YanzhiEditorProps) {
  // 回调走 ref:onUpdate 闭包不随父组件重渲染重建
  const onChangeRef = useRef(onMarkdownChange);
  onChangeRef.current = onMarkdownChange;
  const wikiDocsRef = useRef(wikiDocs);
  wikiDocsRef.current = wikiDocs;
  const openWikiRef = useRef(onOpenWikiLink);
  openWikiRef.current = onOpenWikiLink;
  const imageFilesRef = useRef(onImageFiles);
  imageFilesRef.current = onImageFiles;
  const pickImageRef = useRef(onPickImage);
  pickImageRef.current = onPickImage;
  const replaceImageRef = useRef(onReplaceImage);
  replaceImageRef.current = onReplaceImage;
  const restoreCursorRef = useRef(getRestoreCursor);
  restoreCursorRef.current = getRestoreCursor;
  const getTableWidthsRef = useRef(getTableWidths);
  getTableWidthsRef.current = getTableWidths;
  const onTableWidthsChangeRef = useRef(onTableWidthsChange);
  onTableWidthsChangeRef.current = onTableWidthsChange;
  const getTableHeightsRef = useRef(getTableHeights);
  getTableHeightsRef.current = getTableHeights;
  const onTableHeightsChangeRef = useRef(onTableHeightsChange);
  onTableHeightsChangeRef.current = onTableHeightsChange;
  const getTableVAlignsRef = useRef(getTableVAligns);
  getTableVAlignsRef.current = getTableVAligns;
  const onTableVAlignsChangeRef = useRef(onTableVAlignsChange);
  onTableVAlignsChangeRef.current = onTableVAlignsChange;
  const contentPathRef = useRef(contentPath);
  contentPathRef.current = contentPath;
  const onContentReadyRef = useRef(onContentReady);
  onContentReadyRef.current = onContentReady;
  const contentLoadSeqRef = useRef(0);
  const pickAttachmentRef = useRef(onPickAttachment);
  pickAttachmentRef.current = onPickAttachment;
  const openAttachmentRef = useRef(onOpenAttachment);
  openAttachmentRef.current = onOpenAttachment;
  // editorProps 只在创建时定型,打字机开关/滚动容器用 ref 读最新值
  const typewriterRef = useRef(typewriter);
  typewriterRef.current = typewriter;
  const scrollElRef = useRef<HTMLDivElement | null>(null);
  /** 切文档时先藏正文再换文,避免 Windows 上「旧文一帧 + 滚动跳变」闪一下 */
  const contentSurfaceRef = useRef<HTMLDivElement | null>(null);
  const bindScrollRef = (el: HTMLDivElement | null) => {
    scrollElRef.current = el;
    scrollContainerRef?.(el);
  };
  const timerRef = useRef<number | undefined>(undefined);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [sourceMode, setSourceMode] = useState(false);
  const [sourceDraft, setSourceDraft] = useState(markdown);
  const [sourceCursor, setSourceCursor] = useState(0);
  const sourceDraftRef = useRef(markdown);
  const sourceTimerRef = useRef<number | undefined>(undefined);
  const sourceModeRef = useRef(false);
  const sourceCursorApiRef = useRef<MarkdownSourceCursorApi | null>(null);
  const scrollRestoreFrameRef = useRef<number | undefined>(undefined);
  const editorRef = useRef<Editor | null>(null);

  // 设置窗即时改 Tab 宽度:更新扩展 storage,不销毁 ProseMirror 实例。
  useEffect(() => {
    if (editorRef.current && !editorRef.current.isDestroyed) {
      setTabIndentSize(editorRef.current, tabIndentSize);
    }
  }, [tabIndentSize]);

  /* ---------------- 全文档 Markdown 源码模式 ---------------- */

  const clearSourceTimer = () => window.clearTimeout(sourceTimerRef.current);

  const scheduleSourceSave = (md: string) => {
    window.clearTimeout(sourceTimerRef.current);
    sourceTimerRef.current = window.setTimeout(() => onChangeRef.current?.(md), CHANGE_DEBOUNCE_MS);
  };

  const cancelPendingScrollRestore = () => {
    if (scrollRestoreFrameRef.current == null) return;
    window.cancelAnimationFrame(scrollRestoreFrameRef.current);
  };

  /** 把排版光标滚进外层滚动容器可视区(源码/排版高度不同,优先跟光标而不是比例) */
  const scrollPmCaretIntoView = (ed: Editor) => {
    const el = scrollElRef.current;
    if (!el || ed.isDestroyed) return;
    try {
      const coords = ed.view.coordsAtPos(ed.state.selection.from);
      const box = el.getBoundingClientRect();
      if (coords.top >= box.top && coords.bottom <= box.bottom) return;
      const mid = (coords.top + coords.bottom) / 2;
      el.scrollTop += mid - (box.top + box.height / 2);
    } catch {
      /* 位置不可测时忽略 */
    }
  };

  /** 光标不在可视区时(只滚没点),用视口中线对应的 PM 位映射源码行 */
  const mdOffsetForSourceEnter = (ed: Editor): number => {
    const caret = ed.state.selection.from;
    const el = scrollElRef.current;
    if (!el) return pmPosToMdOffset(ed.state.doc, caret);
    try {
      const coords = ed.view.coordsAtPos(caret);
      const box = el.getBoundingClientRect();
      const visible = coords.top < box.bottom && coords.bottom > box.top;
      if (visible) return pmPosToMdOffset(ed.state.doc, caret);
      const hit = ed.view.posAtCoords({
        left: box.left + box.width / 2,
        top: box.top + box.height / 2,
      });
      if (hit) return pmPosToMdOffset(ed.state.doc, hit.pos);
    } catch {
      /* 回落光标 */
    }
    return pmPosToMdOffset(ed.state.doc, caret);
  };

  /** 等 CM 真正挂上再滚;首次 lazy 可能要几十帧 */
  const scrollSourceCursorWhenReady = (attempt = 0) => {
    cancelPendingScrollRestore();
    const api = sourceCursorApiRef.current;
    if (api) {
      api.scrollCursorIntoView();
      return;
    }
    if (attempt >= 90) return;
    scrollRestoreFrameRef.current = window.requestAnimationFrame(() => {
      scrollSourceCursorWhenReady(attempt + 1);
    });
  };

  const enterSourceMode = () => {
    const ed = editorRef.current;
    if (!ed || ed.isDestroyed) return;
    window.clearTimeout(timerRef.current);
    const md = docToMarkdown(ed.state.doc);
    const mdPos = mdOffsetForSourceEnter(ed);
    sourceDraftRef.current = md;
    setSourceDraft(md);
    setSourceCursor(mdPos);
    setFindBar(false);
    closeFind(ed);
    sourceModeRef.current = true;
    setSourceMode(true);
    scheduleSourceSave(md);
    scrollSourceCursorWhenReady();
  };

  const leaveSourceMode = () => {
    const ed = editorRef.current;
    if (!ed || ed.isDestroyed) return;
    // 先读光标再卸源码树,否则 CM 销毁后拿不到位置
    const mdCursor = sourceCursorApiRef.current?.getCursor() ?? sourceCursor;
    clearSourceTimer();
    cancelPendingScrollRestore(); // 取消「等 CM 挂载」的滚动轮询
    const md = sourceDraftRef.current;
    onChangeRef.current?.(md);
    sourceModeRef.current = false;
    setSourceMode(false);
    ed.commands.setContent(mdToHtml(md), { emitUpdate: false });
    // 源码态内容来自 CodeMirror history;重进 PM 后旧 PM undo 栈不再有效。
    clearEditorHistory(ed);
    // 源码里不含列宽;重进富文本后按当前文档的 meta 偏好恢复
    const savedWidths = contentPathRef.current
      ? getTableWidthsRef.current?.(contentPathRef.current)
      : null;
    if (savedWidths) applySavedTableWidths(ed, savedWidths);
    const savedHeights = contentPathRef.current
      ? getTableHeightsRef.current?.(contentPathRef.current)
      : null;
    if (savedHeights) applySavedTableHeights(ed, savedHeights);
    const savedVAligns = contentPathRef.current
      ? getTableVAlignsRef.current?.(contentPathRef.current)
      : null;
    if (savedVAligns) applySavedTableVAligns(ed, savedVAligns);
    const pmPos = mdOffsetToPmPos(ed.state.doc, mdCursor);
    try {
      const tr = ed.state.tr
        .setSelection(TextSelection.near(ed.state.doc.resolve(pmPos)))
        .setMeta("addToHistory", false);
      ed.view.dispatch(tr);
    } catch {
      /* 解析失败停在 setContent 默认选区 */
    }
    cancelPendingScrollRestore();
    scrollRestoreFrameRef.current = window.requestAnimationFrame(() => {
      if (ed.isDestroyed) return;
      ed.view.focus();
      scrollPmCaretIntoView(ed);
    });
  };

  const toggleSourceMode = () => {
    if (sourceModeRef.current) leaveSourceMode();
    else enterSourceMode();
  };

  const onSourceModeChangeRef = useRef(onSourceModeChange);
  onSourceModeChangeRef.current = onSourceModeChange;
  const applySourceModeRef = useRef<(next: boolean) => void>(() => {});
  applySourceModeRef.current = (next: boolean) => {
    if (sourceModeRef.current === next) return;
    if (next) enterSourceMode();
    else leaveSourceMode();
  };

  useEffect(() => {
    onSourceModeChangeRef.current?.(sourceMode);
  }, [sourceMode]);

  useEffect(() => {
    if (!sourceModeApiRef) return;
    sourceModeApiRef.current = (next) => applySourceModeRef.current(next);
    return () => {
      sourceModeApiRef.current = null;
    };
  }, [sourceModeApiRef]);

  useEffect(
    () => () => {
      onSourceModeChangeRef.current?.(false);
    },
    [],
  );

  const updateSourceDraft = (md: string) => {
    sourceDraftRef.current = md;
    setSourceDraft(md);
    scheduleSourceSave(md);
  };

  const [findBar, setFindBar] = useState(false);
  const [replaceRow, setReplaceRow] = useState(false);
  /** 外部读盘 loading 延迟防抖(快速读取不闪遮罩) */
  const delayedReadingVeil = useDelayedFlag(contentReading, READ_VEIL_DELAY_MS, READ_VEIL_MIN_MS);

  // ⌘F 查找 / ⌥⌘F 查找并替换;preventDefault 拦下 webview 原生查找。
  // 用 e.code 判断:macOS Option+F 的 e.key 是特殊字符(ƒ),code 不受影响
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // 源码态的查找条绑定 PM doc,textarea 场景先显式屏蔽,避免打开一个不可见目标。
      if (
        sourceModeRef.current &&
        (shortcutMatches(e, shortcuts.find) || shortcutMatches(e, shortcuts.replace))
      ) {
        e.preventDefault();
        return;
      }
      if (shortcutMatches(e, shortcuts.replace)) {
        e.preventDefault();
        setFindBar(true);
        setReplaceRow(true);
      } else if (shortcutMatches(e, shortcuts.find)) {
        e.preventDefault();
        setFindBar(true);
        setReplaceRow(false);
      } else if (shortcutMatches(e, "Mod+Slash")) {
        e.preventDefault();
        toggleSourceMode();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shortcuts.find, shortcuts.replace]);

  useEffect(
    () => () => {
      window.clearTimeout(sourceTimerRef.current);
      cancelPendingScrollRestore();
    },
    [],
  );

  // useEditor 首次创建时只吃一次初始 content;之前内联 mdToHtml(markdown) 会在每次组件重渲染时白跑一遍全文解析
  const initialContentHtmlRef = useRef<string | null>(null);
  if (initialContentHtmlRef.current === null) initialContentHtmlRef.current = mdToHtml(markdown);

  // Tiptap useEditor 每次渲染按引用比对 extensions/editorProps;不缓存会每次渲染都触发 editor.setOptions(view.setProps + updateState)
  const editorExtensions = useMemo(
    () => [
      ...baseExtensions,
      SlashMenuExtension,
      WikiLinkSuggestExtension.configure({ getDocs: () => wikiDocsRef.current?.() ?? [] }),
      FindReplaceExtension,
      HeadingBadge, // 标题层级徽标(视图装饰,不影响 Schema)
      MoveBlock, // ⌘⌥↑/↓ 块级上下移动
      TabIndent.configure({ indentSize: tabIndentSize }), // 列表/表格之外:Tab/Shift+Tab 缩进文本,不移动焦点
    ],
    [tabIndentSize],
  );

  const editorPropsMemo = useMemo<EditorOptions["editorProps"]>(
    () => ({
      attributes: { class: "yz-editor-doc", spellcheck: "false" },
      // 打字机:接管 PM 默认 scrollIntoView(键入/多数键盘命令会请求),鼠标拖选不走此路径
      handleScrollToSelection: (view) => {
        if (!typewriterRef.current) return false;
        const el = scrollElRef.current;
        if (!el) return false;
        scrollCaretToTypewriterLine(view, el);
        return true;
      },
      // 外部文件拖拽必须先取消 dragover,目标才是合法落点;否则松手时
      // WebKit 走默认动作「打开文件」= 整窗导航到图片(PM 不替你取消,只管内部节点拖动)
      handleDOMEvents: {
        dragover: (_view, event) => {
          const e = event as DragEvent;
          if (e.dataTransfer?.types?.includes("Files")) {
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
          }
          return false; // 内部拖动(文本/树节点)继续走 PM 自己的 dragover 处理
        },
        // 单击双链跳转(语雀式);⌘/Ctrl 或中键在新标签页打开。
        // 放光标可用键盘/拖选进入链接文本,所以不用 handleClick(拿不到修饰键)。
        click: (view, event) => {
          const e = event as MouseEvent;
          if (e.button !== 0 && e.button !== 1) return false;
          const at = view.posAtCoords({ left: e.clientX, top: e.clientY });
          if (!at) return false;
          const mark = view.state.doc
            .resolve(at.pos)
            .marks()
            .find((m) => m.type.name === "wikiLink");
          if (!mark) return false;
          e.preventDefault();
          openWikiRef.current?.(String(mark.attrs.target ?? ""), {
            newTab: e.button === 1 || e.metaKey || e.ctrlKey,
          });
          return true;
        },
      },
      // 粘贴清洗(PRD §5.7):微信/网页/Word HTML 先洗干净再进 schema
      transformPastedHTML: cleanPastedHtml,
      // 剪贴板里有图片文件 → 直接走 assets 落盘(5.3.7),不吃 HTML 清洗路径
      handlePaste: (view, event) => {
        if (handleWikiLinkPaste(view, event)) return true;
        const files = imageFilesOf(event.clipboardData?.files);
        if (files.length && imageFilesRef.current) {
          event.preventDefault();
          void imageFilesRef.current(files);
          return true;
        }
        // 复制“图片地址”通常是纯文本 URL;不拦截会被 Link 扩展变成普通链接
        if (handleImageURLPaste(view, event)) return true;
        // 纯文本 Markdown 源码粘贴 → md-it 统一解析进排版视图;
        // 含 HTML 的剪贴板仍走上面的 cleanPastedHtml 富文本路径。
        return handleMarkdownPaste(view, event);
      },
      // 拖入图片文件(moved=true 是编辑器内部拖动文本,不拦)
      handleDrop: (_view, event, _slice, moved) => {
        if (moved) return false;
        const files = imageFilesOf(event.dataTransfer?.files);
        // DEV 诊断:真机拖拽排查用(文件是否送达 JS / 有无 MIME)
        if (import.meta.env.DEV) {
          const dt = event.dataTransfer;
          console.log(
            "[editor] drop:",
            dt?.types && Array.from(dt.types).join(","),
            `files=${dt?.files?.length ?? 0}`,
            files.map((f) => `${f.name}:${f.type || "no-mime"}`).join(" | "),
          );
        }
        if (!files.length || !imageFilesRef.current) return false;
        event.preventDefault();
        // PM 捕获阶段在此接住即停传播:窗口级兜底(App)就不会重复插入
        event.stopPropagation();
        void imageFilesRef.current(files);
        return true;
      },
    }),
    [],
  );

  const editor = useEditor({
    // SlashMenu / WikiLinkSuggest / FindReplace 是 UI 交互插件不贡献 Schema,单独挂载(baseExtensions 保持纯 Schema 集合)
    extensions: editorExtensions,
    // HTML 字符串:编辑器内部 DOMParser 与 markdownToDoc 同一条路径(parse.ts)
    content: initialContentHtmlRef.current,
    editorProps: editorPropsMemo,
    onUpdate: ({ editor, transaction }) => {
      // 主事务没改 doc(focus/blur/选区等元事务)却被插件 appendTransaction 修正
      // (StarterKit TrailingNode 在首次 focus 时补尾部空段落)→ 不是用户编辑,不回灌。
      // 否则打开文档即被标「未保存」(单文件模式显式保存,脏态会一直挂着)。
      if (!transaction.docChanged) return;
      window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        onChangeRef.current?.(docToMarkdown(editor.state.doc));
      }, CHANGE_DEBOUNCE_MS);
    },
  });

  editorRef.current = editor;

  /**
   * 点到正文滚动区任意留白(左右外侧留白、正文列 padding、上下留白)时补聚焦
   * (正文/链接/按钮仍走 PM 默认;源码态不聚焦隐藏的富文档树)。
   * 左右白边:按点击高度落到对应行头/行尾(不滚到文末);上方 → 文首;下方 → 文末。
   */
  const focusEditorFromBlankArea = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0 || sourceMode || !editor || editor.isDestroyed) return;
    const target = event.target as HTMLElement;
    if (target.closest(".yz-editor-doc, a, button, input, textarea, select")) return;
    event.preventDefault();

    const view = editor.view;
    const docRect = view.dom.getBoundingClientRect();
    const y = event.clientY;
    if (y < docRect.top) {
      editor.commands.focus("start", { scrollIntoView: false });
      return;
    }
    if (y > docRect.bottom) {
      editor.commands.focus("end");
      return;
    }
    // 左右留白(含滚动区外侧):X 夹进正文列,Y 保持 → 命中同一高度的行头/行尾
    const x = Math.min(Math.max(event.clientX, docRect.left + 1), docRect.right - 1);
    let hit: { pos: number } | null = null;
    try {
      hit = view.posAtCoords({ left: x, top: y });
    } catch {
      hit = null;
    }
    if (hit) {
      editor.commands.focus(hit.pos, { scrollIntoView: false });
      return;
    }
    // 块间缝隙等解析不到坐标的位置:按所在上下半区落文首/文末,避免一点缝隙就跳文末
    editor.commands.focus(y < (docRect.top + docRect.bottom) / 2 ? "start" : "end", {
      scrollIntoView: false,
    });
  };

  useEffect(() => {
    if (editor) onReady?.(editor);
  }, [editor, onReady]);

  useEffect(() => {
    setCodeLanguageRecents(codeLanguageRecents);
    setCodeLanguageUsedHandler(onCodeLanguageUsed ?? null);
    return () => setCodeLanguageUsedHandler(null);
  }, [codeLanguageRecents, onCodeLanguageUsed]);

  // 斜杠菜单「图片」:模块级回调注册(菜单 COMMANDS 拿不到 props)
  useEffect(() => {
    setSlashImagePicker((ed) => {
      void pickImageRef.current?.().then((srcs) => {
        if (srcs) for (const src of srcs) insertImage(ed, { src });
      });
    });
    return () => setSlashImagePicker(null);
  }, []);

  // 斜杠菜单「表情 Emoji」:删除 /emoji 后记录插入位置,弹出轻量搜索浮层
  const [slashEmojiOpen, setSlashEmojiOpen] = useState(false);
  const slashEmojiRangeRef = useRef<{ from: number; to: number } | null>(null);
  useEffect(() => {
    setSlashEmojiPicker((ed) => {
      slashEmojiRangeRef.current = { from: ed.state.selection.from, to: ed.state.selection.to };
      setSlashEmojiOpen(true);
    });
    return () => setSlashEmojiPicker(null);
  }, []);

  // 斜杠菜单「附件」+ 附件卡点击打开(同上,模块级注入)
  useEffect(() => {
    setSlashAttachmentPicker((ed) => {
      void pickAttachmentRef.current?.().then((items) => {
        if (!items) return;
        for (const it of items) {
          ed.chain()
            .focus()
            .insertContent({ type: "attachment", attrs: { name: it.name, href: it.href } })
            .run();
        }
      });
    });
    setAttachmentOpener((href) => openAttachmentRef.current?.(href));
    return () => {
      setSlashAttachmentPicker(null);
      setAttachmentOpener(null);
    };
  }, []);

  // 斜杠 / 代码块卡片 AI:未开开关 → 引导设置;续写与卡片节点动作允许空选区
  useEffect(() => {
    if (!aiSession) {
      setSlashAiHandler(null);
      setCardAiHandler(null);
      return;
    }
    setSlashAiHandler((ed, actionId) => {
      if (!aiReady) {
        onNeedAiSettings?.();
        return;
      }
      void aiSession.run(ed, actionId);
    });
    setCardAiHandler(
      aiReady
        ? (ed, actionId, nodePos) => {
            void aiSession.run(ed, actionId, undefined, undefined, nodePos);
          }
        : null,
    );
    return () => {
      setSlashAiHandler(null);
      setCardAiHandler(null);
    };
  }, [aiSession, aiReady, onNeedAiSettings]);

  // 全局搜索定位:文档载入完成后跳首个命中 + 高亮 + 打开查找条
  const lastLocateSeq = useRef(-1);
  useEffect(() => {
    if (!editor || !locateSignal || locateSignal.seq === lastLocateSeq.current) return;
    lastLocateSeq.current = locateSignal.seq;
    setFindBar(true);
    setReplaceRow(false);
    setSearch(editor, locateSignal.term);
  }, [editor, locateSignal]);

  // 开启打字机(含专注切入)后补一次居中;等 padding 类生效后再滚
  useEffect(() => {
    if (!editor || editor.isDestroyed || !typewriter) return;
    const id = window.requestAnimationFrame(() => {
      const el = scrollElRef.current;
      if (el && !editor.isDestroyed) scrollCaretToTypewriterLine(editor.view, el);
    });
    return () => window.cancelAnimationFrame(id);
  }, [editor, typewriter]);

  // 切文档前冲刷去抖中的最新稿(由 App 在改 path 之前调用)
  useEffect(() => {
    if (!flushPendingRef) return;
    flushPendingRef.current = () => {
      window.clearTimeout(timerRef.current);
      window.clearTimeout(sourceTimerRef.current);
      if (sourceModeRef.current) {
        onChangeRef.current?.(sourceDraftRef.current);
        return;
      }
      const ed = editorRef.current;
      if (ed && !ed.isDestroyed) onChangeRef.current?.(docToMarkdown(ed.state.doc));
    };
    return () => {
      flushPendingRef.current = null;
    };
  }, [flushPendingRef]);

  // 外部内容切换(知识库 openDoc):markdown prop 变化 → 重载编辑器。
  // 显式 emitUpdate:false,避免换文回灌 onMarkdownChange;同时收起查找条。
  // 派发挪进微任务:setContent 挂载 React NodeView(代码块/图片卡片)时 Tiptap
  // 内部走 flushSync,effect 里同步调会触发 React「lifecycle 里 flushSync」警告。
  // 去抖冲刷必须在 path 切换前完成(见 flushPendingRef);这里只丢弃定时器,避免旧稿回灌。
  // 换文档不再提前藏正文:旧文保持可见到换文帧,换文后新文以 yz-doc-enter 淡入,
  // 滚动恢复由 restoreCursor 在背后钉住(用户几乎看不到修正),并用 preventScroll 聚焦。
  const lastLoadedRef = useRef(markdown);
  const lastLoadedPathRef = useRef<string | null | undefined>(contentPath);
  const lastLoadedEpochRef = useRef(contentEpoch);
  useEffect(() => {
    if (!editor) return;
    const prevPath = lastLoadedPathRef.current;
    const prevEpoch = lastLoadedEpochRef.current;
    // 空文档互切时 markdown 字面量相同,用装载代次区分真正换文;
    // 同文档改名只改 path、不改代次,不能把编辑器里的未回调去抖稿重载掉。
    if (markdown === lastLoadedRef.current && contentEpoch === prevEpoch) {
      // 只换了 path(改名/另存为):记住新 path,后续同文档外部刷新才能认出是同一篇
      lastLoadedPathRef.current = contentPath;
      return;
    }
    const path = contentPath;
    // 同文档内容刷新(单文件外部修改后点「确定」重新加载):正文还是这一篇,原地替换。
    // 不走换文那套「藏正文 + loading + 两帧等待 + 滚动归零」,否则会闪一下并跳回顶部。
    const inPlaceRefresh = path != null && path === prevPath && contentEpoch === prevEpoch;
    window.clearTimeout(timerRef.current);
    window.clearTimeout(sourceTimerRef.current);
    lastLoadedRef.current = markdown;
    lastLoadedPathRef.current = path;
    lastLoadedEpochRef.current = contentEpoch;
    // 按即将呈现的 path 取恢复点(不要用「调用瞬间的 currentPath」闭包)
    const rawRestore = path ? (restoreCursorRef.current?.(path) ?? null) : null;
    // 空文档不可能有可恢复的滚动空间;忽略过期 meta,避免为了一个空正文等待滚动稳定。
    const restore = isEmptyMarkdown(markdown) ? null : rawRestore;
    const seq = ++contentLoadSeqRef.current;
    sourceDraftRef.current = markdown;
    setSourceDraft(markdown);
    const surface = contentSurfaceRef.current;
    if (surface?.isConnected) {
      surface.style.visibility = "";
      surface.classList.remove("yz-doc-fade", "yz-doc-enter");
    }
    const primeFocus = () => {
      if (seq !== contentLoadSeqRef.current || editor.isDestroyed) return;
      if (sourceModeRef.current) {
        sourceCursorApiRef.current?.focus();
        return;
      }
      try {
        editor.view.dom.focus({ preventScroll: true });
      } catch {
        editor.view.focus();
      }
    };
    let revealed = false;
    const revealContent = () => {
      if (revealed || seq !== contentLoadSeqRef.current) return;
      revealed = true;
      if (contentSurfaceRef.current) contentSurfaceRef.current.style.visibility = "";
      if (path) onContentReadyRef.current?.(path);
    };
    if (inPlaceRefresh) {
      // 同文档刷新:一帧后原地 setContent,不藏正文、不闪 loading、滚动位置保持不动
      const frame = window.requestAnimationFrame(() => {
        if (editor.isDestroyed || seq !== contentLoadSeqRef.current) return;
        setFindBar(false);
        closeFind(editor);
        editor.commands.setContent(mdToHtml(markdown), { emitUpdate: false });
        clearEditorHistory(editor);
        const savedWidths = path ? getTableWidthsRef.current?.(path) : null;
        if (savedWidths) applySavedTableWidths(editor, savedWidths);
        const savedHeights = path ? getTableHeightsRef.current?.(path) : null;
        if (savedHeights) applySavedTableHeights(editor, savedHeights);
        const savedVAligns = path ? getTableVAlignsRef.current?.(path) : null;
        if (savedVAligns) applySavedTableVAligns(editor, savedVAligns);
        primeFocus();
        revealContent();
      });
      return () => window.cancelAnimationFrame(frame);
    }
    const swapContent = () => {
      if (editor.isDestroyed || seq !== contentLoadSeqRef.current) return;
      setFindBar(false);
      closeFind(editor);
      const html = mdToHtml(markdown);
      // emitUpdate:false:换文本身不进 onUpdate;选区在下一行手动恢复
      editor.commands.setContent(html, { emitUpdate: false });
      // 单一 PM 实例跨 tab 复用;setContent 不重置 plugin state,必须切断
      // 上一篇文档的 undo 栈,否则新文档 Cmd/Ctrl+Z 会回到其他文件内容。
      clearEditorHistory(editor);
      // 表格列宽是 meta 偏好,不进 md:换文后按 path 恢复
      const savedWidths = path ? getTableWidthsRef.current?.(path) : null;
      if (savedWidths) applySavedTableWidths(editor, savedWidths);
      const savedHeights = path ? getTableHeightsRef.current?.(path) : null;
      if (savedHeights) applySavedTableHeights(editor, savedHeights);
      const savedVAligns = path ? getTableVAlignsRef.current?.(path) : null;
      if (savedVAligns) applySavedTableVAligns(editor, savedVAligns);
      const scrollEl = scrollElRef.current;
      // 一帧内完成换入,选区与滚动同步落到目标位置,立即就绪
      if (restore) {
        restoreCursor(editor, restore, scrollEl, () => seq === contentLoadSeqRef.current);
      } else if (scrollEl) {
        scrollEl.scrollTop = 0;
      }
      primeFocus();
      playSurfaceFade(surface);
      revealContent();
    };
    // 一帧后换入(脱离 effect 避免 NodeView flushSync 警告)
    const frame = window.requestAnimationFrame(swapContent);
    return () => window.cancelAnimationFrame(frame);
  }, [editor, markdown, contentPath, contentEpoch]);

  // 表格列宽偏好:拖拽/自适应通过事务 meta 通知,应用层写入 .yanzhi/meta.json
  useEffect(() => {
    if (!editor) return;
    const handler = ({ transaction }: { transaction: Transaction }) => {
      const path = contentPathRef.current;
      if (!path) return;
      const widthsChange = transaction.getMeta(TABLE_WIDTHS_META) as
        | TableWidthsChange
        | undefined;
      if (widthsChange) {
        onTableWidthsChangeRef.current?.(path, widthsChange.key, widthsChange.widths);
      }
      const heightsChange = transaction.getMeta(TABLE_HEIGHTS_META) as
        | TableHeightsChange
        | undefined;
      if (heightsChange) {
        onTableHeightsChangeRef.current?.(path, heightsChange.key, heightsChange.heights);
      }
      const vAlignsChange = transaction.getMeta(TABLE_VALIGNS_META) as
        | TableVAlignsChange
        | undefined;
      if (vAlignsChange) {
        onTableVAlignsChangeRef.current?.(path, vAlignsChange.key, vAlignsChange.vAligns);
      }
    };
    editor.on("transaction", handler);
    return () => {
      editor.off("transaction", handler);
    };
  }, [editor]);

  // 首篇挂载:useEditor 已带上 content,不会走上面的换文微任务。
  // 但应用重启/欢迎页首次打开同样需要恢复 meta 里的位置;不能只依赖「prop 变化」分支。
  const didInitialReadyRef = useRef(false);
  useEffect(() => {
    if (!editor || !contentPath || didInitialReadyRef.current) return;
    didInitialReadyRef.current = true;
    const seq = ++contentLoadSeqRef.current;
    const savedWidths = getTableWidthsRef.current?.(contentPath);
    if (savedWidths) applySavedTableWidths(editor, savedWidths);
    const savedHeights = getTableHeightsRef.current?.(contentPath);
    if (savedHeights) applySavedTableHeights(editor, savedHeights);
    const savedVAligns = getTableVAlignsRef.current?.(contentPath);
    if (savedVAligns) applySavedTableVAligns(editor, savedVAligns);
    const rawRestore = restoreCursorRef.current?.(contentPath) ?? null;
    // 首次挂载同样不给空文档制造 loading/滚动等待。
    const restore = isEmptyMarkdown(markdown) ? null : rawRestore;
    const surface = contentSurfaceRef.current;
    // 首篇挂载正文已在 useEditor 里渲染好:不藏正文、不亮骨架屏,直接同步定位
    const primeFocus = () => {
      if (seq !== contentLoadSeqRef.current || editor.isDestroyed) return;
      try {
        editor.view.dom.focus({ preventScroll: true });
      } catch {
        editor.view.focus();
      }
    };
    let revealed = false;
    const revealContent = () => {
      if (revealed || seq !== contentLoadSeqRef.current) return;
      revealed = true;
      if (surface?.isConnected) surface.style.visibility = "";
      onContentReadyRef.current?.(contentPath);
    };
    if (restore) {
      restoreCursor(editor, restore, scrollElRef.current, () => seq === contentLoadSeqRef.current);
      primeFocus();
    } else {
      if (scrollElRef.current) scrollElRef.current.scrollTop = 0;
      primeFocus();
    }
    revealContent();
  }, [editor, contentPath]);

  /** 正文滚动区(标题 + 正文 + 浮层):整个区域接管右键,含左右/上下留白。 */
  const docScrollArea = (
        <div
          ref={bindScrollRef}
          data-editor-scroll="true"
          className="relative flex min-h-0 flex-1 flex-col overflow-y-auto [scrollbar-gutter:stable]"
          onMouseDown={focusEditorFromBlankArea}
        >
          {/* relative 是 TableToolbar/ImageToolbar/AiChrome 浮层的定位锚;
              打字机加大上下留白,首行/文末也能滚到视口中线 */}
          <div
            ref={contentSurfaceRef}
            data-code-theme={codeTheme}
            className={`relative mx-auto flex w-full ${EDITOR_COLUMN_CLASS} flex-1 flex-col px-16 ${
              typewriter && !sourceMode ? "pt-[42vh] pb-[58vh]" : "pt-5 pb-24"
            }`}
          >
            {docHeader && <div className="mt-8 mb-10 shrink-0">{docHeader}</div>}
            {editor ? (
              <>
                {/* 表格单元格菜单(最内层):hover 单元格时接管右键并 preventDefault,
                    其余落点冒泡给外层 EditorContextMenu(整个正文滚动区,含留白)。
                    源码态只隐藏同一棵 PM 编辑器树,避免切换时重挂载导致滚动被钳到顶部。 */}
                <div className={sourceMode ? "hidden" : "contents"}>
                  <TableContextMenu editor={editor}>
                    <EditorContent editor={editor} className="flex flex-1 flex-col" />
                  </TableContextMenu>
                </div>
                {!sourceMode && (
                  <TableToolbar
                    editor={editor}
                    cellCopy={tableCellCopy}
                    onToggleCellCopy={onToggleTableCellCopy}
                  />
                )}
                {sourceMode && (
                  <Suspense
                    fallback={
                      <div className="text-muted-foreground min-h-16 py-1 font-mono text-sm">
                        加载源码模式…
                      </div>
                    }
                  >
                    <MarkdownSourceEditor
                      value={sourceDraft}
                      indentSize={tabIndentSize}
                      initialCursor={sourceCursor}
                      onChange={updateSourceDraft}
                      onOutlineController={onSourceOutlineController}
                      cursorApiRef={sourceCursorApiRef}
                    />
                  </Suspense>
                )}
              </>
            ) : (
              <EditorContent editor={editor} className="flex flex-1 flex-col" />
            )}
            {editor && !sourceMode && <TableCellCopy editor={editor} enabled={tableCellCopy} />}
            {editor && !sourceMode && (
              <ImageToolbar
                editor={editor}
                onPreview={setPreviewSrc}
                onReplaceImage={
                  replaceImageRef.current
                    ? async () => (await replaceImageRef.current?.()) ?? null
                    : undefined
                }
              />
            )}
            {editor && !sourceMode && (
              <SelectionBubble
                editor={editor}
                ai={
                  aiSession && aiReady
                    ? { session: aiSession, enabled: true }
                    : null
                }
              />
            )}
            {editor && !sourceMode && aiSession && (
              <AiChrome
                editor={editor}
                session={aiSession}
                enabled={aiReady}
                menuShortcut={shortcuts.aiMenu}
                onNeedSettings={() => onNeedAiSettings?.()}
              />
            )}
          </div>
        </div>
  );

  return (
    <div className={`relative flex min-h-0 flex-1 flex-col${cardBorder ? "" : " yz-flat-cards"}`}>
      {editor && showToolbar && (
        <EditorToolbar editor={editor} sourceMode={sourceMode} onToggleSource={toggleSourceMode} />
      )}
      {topBanner}
      {editor && findBar && (
        <FindReplaceBar
          editor={editor}
          className={showToolbar ? "top-14" : "top-3"}
          showReplace={replaceRow}
          onToggleReplace={() => setReplaceRow((v) => !v)}
          onClose={() => setFindBar(false)}
        />
      )}
      <DocLoadingVeil active={delayedReadingVeil} />
      {editor && (
        <Dialog open={slashEmojiOpen} onOpenChange={setSlashEmojiOpen}>
          <DialogContent
            className="w-[368px] max-w-[calc(100vw-2rem)] gap-3 p-4 sm:max-w-[368px]"
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              if (!editor.isDestroyed) editor.commands.focus();
            }}
          >
            <DialogHeader>
              <DialogTitle className="text-sm">插入表情</DialogTitle>
            </DialogHeader>
            <EmojiPickerPanel
              listHeightClassName="h-[300px]"
              onPick={(item) => {
                const range = slashEmojiRangeRef.current;
                setSlashEmojiOpen(false);
                if (!editor.isDestroyed) {
                  if (range) editor.chain().focus().insertContentAt(range, item.char).run();
                  else editor.chain().focus().insertContent(item.char).run();
                }
              }}
            />
          </DialogContent>
        </Dialog>
      )}
      {/* 统一右键菜单挂到整个正文滚动区(含留白与标题区):留白区右键不再落到系统默认菜单;
          表格菜单在更内层,preventDefault 后这里不重复弹。源码态/无编辑器不接管:
          菜单动作锚在富文档 PM 上,不能打到源码草稿。 */}
      {editor ? (
        <EditorContextMenu
          editor={editor}
          aiSession={aiSession}
          aiReady={aiReady}
          onNeedAiSettings={onNeedAiSettings}
          onExportMd={onExportMd}
          onExportHtml={onExportHtml}
          onExportDocx={onExportDocx}
          onExportPdf={onExportPdf}
          disabled={sourceMode}
        >
          {docScrollArea}
        </EditorContextMenu>
      ) : (
        docScrollArea
      )}
      <ImageLightbox src={previewSrc} onClose={() => setPreviewSrc(null)} />
    </div>
  );
}
