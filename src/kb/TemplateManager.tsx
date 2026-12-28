import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import {
  Copy,
  Eye,
  FolderOpen,
  LayoutTemplate,
  Maximize2,
  Minimize2,
  Pencil,
  Plus,
  Save,
  Search,
  Trash2,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/hint";
import { cn } from "@/lib/utils";
import { YanzhiEditor } from "@/editor/YanzhiEditor";
import { docToMarkdown } from "@/editor/markdown/serialize";
import { mdToHtml } from "@/editor/markdown/md-instance";
import { isTauriEnv, kbBackend } from "./backend";
import {
  TEMPLATE_SKELETONS,
  templateBadges,
  templateSummary,
  uniqueTemplateName,
  type TemplateBadge,
} from "./templates";

/**
 * 模板工作台(PRD 7.5):设置页内嵌为主,新建选择器可弹 Dialog 复用。
 * 模板仍是 `.yanzhi/templates/*.md`;列表读出内容做摘要/结构标记,但文件真源不变。
 */

interface TemplateItem {
  name: string;
  content: string;
}

interface EditState {
  id: string;
  original: string | null;
  originalName: string;
  name: string;
  /** 保存时的基线,用于判断是否有未保存修改 */
  initial: string;
  /** 编辑器挂载时的内容初值;切换全屏/预览时同步最新内容,避免重挂载丢失编辑 */
  seed: string;
  content: string;
}

interface TemplateWorkbenchProps {
  root: string | null;
  onToast?: (message: string) => void;
  onChanged?: () => void;
  /** 设置窗独立于主窗:经事件请主窗把当前文档保存为模板 */
  onCreateFromCurrent?: () => void;
  confirmClose?: boolean;
  onConfirmClose?: (close: boolean) => void;
  onDirtyChange?: (dirty: boolean) => void;
  onEditChange?: (editing: boolean) => void;
}

const INVALID_CHARS = /[\\/]|(\.\.)/;
const rootName = (root: string) => root.split("/").filter(Boolean).pop() ?? root;

/** 轻量结构标记:无边框填充胶囊,只作内容提示,不参与点击 */
function BadgeList({ badges }: { badges: TemplateBadge[] }) {
  if (badges.length === 0) return null;
  return (
    <span className="flex shrink-0 flex-wrap justify-end gap-1">
      {badges.map((badge) => (
        <span
          key={badge.label}
          className="bg-settings-control text-muted-foreground rounded-full px-1.5 text-[11px] leading-4"
        >
          {badge.label}
        </span>
      ))}
    </span>
  );
}

export function TemplateWorkbench({
  root,
  onToast,
  onChanged,
  onCreateFromCurrent,
  confirmClose,
  onConfirmClose,
  onDirtyChange,
  onEditChange,
}: TemplateWorkbenchProps) {
  const [templates, setTemplates] = useState<TemplateItem[]>([]);
  const [edit, setEdit] = useState<EditState | null>(null);
  const [query, setQuery] = useState("");
  const [preview, setPreview] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  /** 空库默认展开骨架引导;已有模板时可通过「内置模板」随时再次展开 */
  const [showSkeletons, setShowSkeletons] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [busy, setBusy] = useState(false);
  const editorRef = useRef<Editor | null>(null);

  const refresh = useCallback(async () => {
    if (!root) {
      setTemplates([]);
      return;
    }
    try {
      const names = await kbBackend.listTemplates(root);
      setTemplates(
        await Promise.all(
          names.map(async (name) => ({
            name,
            content: await kbBackend.readTemplate(root, name).catch(() => ""),
          })),
        ),
      );
    } catch {
      setTemplates([]);
    }
  }, [root]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // 主窗响应“从当前文档创建模板”后通知设置窗刷新;浏览器 mock 用 CustomEvent。
  // refresh 用 ref,避免依赖变动时 async listen 清理抢不到句柄而泄漏。
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => {
    const handler = () => void refreshRef.current();
    window.addEventListener("yz-templates-changed", handler);
    let disposed = false;
    let unListen: (() => void) | undefined;
    if (isTauriEnv()) {
      void import("@tauri-apps/api/event").then(async ({ listen }) => {
        const fn = await listen("yz-templates-changed", handler);
        if (disposed) fn();
        else unListen = fn;
      });
    }
    return () => {
      disposed = true;
      window.removeEventListener("yz-templates-changed", handler);
      unListen?.();
    };
  }, []);

  const normalizedQuery = query.trim().toLocaleLowerCase();
  const visibleTemplates = useMemo(
    () =>
      templates.filter(
        (item) =>
          !normalizedQuery ||
          item.name.toLocaleLowerCase().includes(normalizedQuery) ||
          item.content.toLocaleLowerCase().includes(normalizedQuery),
      ),
    [templates, normalizedQuery],
  );
  const dirty = !!edit && (edit.name !== edit.originalName || edit.content !== edit.initial);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => {
    onEditChange?.(!!edit);
  }, [edit, onEditChange]);

  const startCreate = (content = "", name = "") => {
    setConfirmingDelete(null);
    setConfirmCancel(false);
    setPreview(false);
    setFullscreen(false);
    setShowSkeletons(false);
    setEdit({
      id: `edit-${Date.now()}`,
      original: null,
      originalName: name,
      name,
      initial: content,
      seed: content,
      content,
    });
  };

  const startEdit = (item: TemplateItem) => {
    setConfirmingDelete(null);
    setConfirmCancel(false);
    setPreview(false);
    setFullscreen(false);
    setShowSkeletons(false);
    setEdit({
      id: `edit-${Date.now()}`,
      original: item.name,
      originalName: item.name,
      name: item.name,
      initial: item.content,
      seed: item.content,
      content: item.content,
    });
  };

  const latestContent = () => {
    const editor = editorRef.current;
    return editor && !editor.isDestroyed ? docToMarkdown(editor.state.doc) : (edit?.content ?? "");
  };

  /** 切换编辑/预览或全屏会重挂载编辑器:只把当前正文同步为挂载初值,
   *  不动 content/initial 的脏状态基线,避免序列化规范化被误判为「有未保存修改」 */
  const syncEditorSeed = () => {
    const seed = latestContent();
    setEdit((current) => (current ? { ...current, seed } : current));
  };

  const save = useCallback(
    async (stayOpen = true) => {
      if (!root || !edit) return;
      const name = edit.name.trim();
      const content = latestContent();
      if (!name) {
        onToast?.("模板名不能为空");
        return;
      }
      if (INVALID_CHARS.test(name)) {
        onToast?.("模板名不能包含 / \\ ..");
        return;
      }
      if (templates.some((item) => item.name === name) && name !== edit.original) {
        onToast?.(`已有同名模板:${name}`);
        return;
      }
      setBusy(true);
      try {
        await kbBackend.writeTemplate(root, name, content);
        if (edit.original !== null && name !== edit.original) {
          await kbBackend.deleteTemplate(root, edit.original);
        }
        setEdit({ ...edit, original: name, originalName: name, name, initial: content, seed: content, content });
        await refresh();
        onChanged?.();
        onToast?.(`已保存模板「${name}」`);
        if (!stayOpen) {
          setEdit(null);
          setFullscreen(false);
        }
      } catch {
        onToast?.("保存模板失败");
      } finally {
        setBusy(false);
      }
    },
    [edit, onChanged, onToast, refresh, root, templates],
  );

  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    if (!edit) return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.code === "KeyS") {
        event.preventDefault();
        void saveRef.current(true);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [edit]);

  const createCopy = async (item: TemplateItem) => {
    if (!root) return;
    const name = uniqueTemplateName(
      templates.map((template) => template.name),
      `${item.name} 副本`,
    );
    setBusy(true);
    try {
      await kbBackend.writeTemplate(root, name, item.content);
      await refresh();
      onChanged?.();
      onToast?.(`已复制为「${name}」`);
    } catch {
      onToast?.("复制模板失败");
    } finally {
      setBusy(false);
    }
  };

  const createSkeleton = async (name: string, content: string) => {
    if (!root) return;
    const finalName = uniqueTemplateName(
      templates.map((template) => template.name),
      name,
    );
    setBusy(true);
    try {
      await kbBackend.writeTemplate(root, finalName, content);
      await refresh();
      onChanged?.();
      onToast?.(`已创建「${finalName}」`);
      setShowSkeletons(false);
      startEdit({ name: finalName, content });
    } catch {
      onToast?.("创建模板失败");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (name: string) => {
    if (!root) return;
    setBusy(true);
    try {
      await kbBackend.deleteTemplate(root, name);
      setConfirmingDelete(null);
      await refresh();
      onChanged?.();
      onToast?.(`已删除「${name}」`);
    } catch {
      onToast?.("删除模板失败");
    } finally {
      setBusy(false);
    }
  };

  if (!root) {
    return (
      <div className="bg-settings-group text-muted-foreground rounded-xl p-8 text-center text-sm">
        未打开知识库,无法管理模板
      </div>
    );
  }

  if (edit) {
    const modeSwitch = (
      <div className="bg-settings-group flex shrink-0 rounded-xl p-1" role="radiogroup" aria-label="模板查看方式">
        {(
          [
            { id: false, label: "编辑", icon: Pencil },
            { id: true, label: "预览", icon: Eye },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={label}
            type="button"
            role="radio"
            aria-checked={preview === id}
            className={cn(
              "flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-xs transition-all",
              preview === id
                ? "bg-editor text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => {
              syncEditorSeed();
              setPreview(id);
            }}
          >
            <Icon className="size-3.5" />
            {label}
          </button>
        ))}
      </div>
    );

    const nameField = (
      <div className={fullscreen ? "w-full shrink-0" : "min-w-0 flex-1"}>
        <input
          aria-label="模板名称"
          className={cn(
            "bg-settings-control focus:ring-ring/35 w-full rounded-lg px-3 outline-none transition-shadow focus:ring-2",
            fullscreen ? "h-9 text-sm" : "h-8 text-[13px]",
          )}
          placeholder="模板名称"
          value={edit.name}
          onChange={(event) => setEdit({ ...edit, name: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void save(true);
            }
          }}
        />
        <p className="text-muted-foreground/80 mt-1.5 px-1 text-[11px] leading-[1.5]">
          模板存于当前知识库 `.yanzhi/templates/`;首行 H1 在新建文档时会自动剥离
        </p>
      </div>
    );

    const editorSurface = (
      <div
        className={cn(
          "bg-editor min-h-0 flex flex-col overflow-hidden rounded-xl",
          fullscreen ? "flex-1" : "h-[min(34rem,58vh)]",
          preview && "overflow-y-auto",
        )}
      >
        {preview ? (
          <div
            className={cn("yz-editor-doc", fullscreen ? "px-8 py-6" : "px-4 py-3")}
            dangerouslySetInnerHTML={{ __html: mdToHtml(edit.content) }}
          />
        ) : (
          <YanzhiEditor
            key={edit.id}
            markdown={edit.seed}
            onReady={(editor) => {
              editorRef.current = editor;
            }}
            onMarkdownChange={(markdown) =>
              setEdit((current) => (current ? { ...current, content: markdown } : current))
            }
          />
        )}
      </div>
    );

    const fullscreenButton = (
      <Hint label={fullscreen ? "退出全屏" : "全屏编辑"}>
        <Button
          variant="secondary"
          size="icon-sm"
          className="size-7"
          onClick={() => {
            syncEditorSeed();
            setFullscreen(!fullscreen);
          }}
        >
          {fullscreen ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
        </Button>
      </Hint>
    );

    const actionBar = (
      <>
        {(confirmCancel || confirmClose) && (
          <div className="bg-settings-group flex items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-xs">
            <p className="font-medium">有未保存的模板修改,确定丢弃吗?</p>
            <div className="flex shrink-0 gap-1.5">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setConfirmCancel(false);
                  onConfirmClose?.(false);
                }}
              >
                继续编辑
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => {
                  setEdit(null);
                  setConfirmCancel(false);
                  setFullscreen(false);
                  onConfirmClose?.(true);
                }}
              >
                丢弃修改
              </Button>
            </div>
          </div>
        )}

        {!confirmCancel && !confirmClose && (
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                if (dirty) setConfirmCancel(true);
                else {
                  setEdit(null);
                  setFullscreen(false);
                }
              }}
            >
              {dirty ? "取消" : "返回列表"}
            </Button>
            <Button onClick={() => void save(true)} disabled={busy || !dirty}>
              <Save className="size-3.5" />
              {busy ? "保存中…" : dirty ? "保存" : "已保存"}
            </Button>
          </div>
        )}
      </>
    );

    if (!fullscreen) {
      return (
        <div className="space-y-3">
          <div className="flex items-start gap-2">
            {nameField}
            <div className="flex shrink-0 items-center gap-1.5">
              {modeSwitch}
              {fullscreenButton}
            </div>
          </div>
          {editorSurface}
          {actionBar}
        </div>
      );
    }

    // 全屏编辑用独立 Dialog 铺满整个窗口:避开设置内容区的 max-w 与滚动容器限制,
    // 同时保留 Radix 的焦点管理与 Esc 行为(只退出全屏,不丢弃编辑)。
    return (
      <Dialog
        open={fullscreen}
        onOpenChange={(open) => {
          if (!open) {
            syncEditorSeed();
            setFullscreen(false);
          }
        }}
      >
        <DialogContent
          showCloseButton={false}
          overlayClassName="hidden"
          className="fixed inset-0 z-[60] flex h-full max-h-none w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none bg-editor p-0 shadow-none ring-0 outline-none sm:max-w-none"
        >
          <DialogTitle className="sr-only">全屏编辑模板</DialogTitle>
          <DialogDescription className="sr-only">编辑模板名称与 Markdown 内容</DialogDescription>
          <div className="flex h-full min-h-0 flex-col">
            <header className="flex items-center justify-between gap-3 px-8 pt-6 pb-3">
              <div className="min-w-0">
                <h2 className="truncate text-[22px] leading-7 font-semibold tracking-[-0.02em]">编辑模板</h2>
                <p className="text-muted-foreground mt-0.5 truncate text-[13px]">{edit.name || "未命名模板"}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {modeSwitch}
                {fullscreenButton}
              </div>
            </header>
            <div className="flex min-h-0 flex-1 flex-col gap-2 px-8 py-2">
              {nameField}
              {editorSurface}
            </div>
            <footer className="flex items-center justify-end gap-2 px-8 pt-2 pb-6">{actionBar}</footer>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <div className="space-y-6">
      {/* 当前知识库:模板属于本库 .yanzhi/templates/,与设置/应用级偏好区分 */}
      <section className="space-y-2">
        <h3 className="text-muted-foreground px-1 text-[12px] font-medium">当前知识库</h3>
        <div className="bg-settings-group divide-settings-separator divide-y overflow-hidden rounded-xl">
          <div className="flex min-h-11 items-center justify-between gap-3 px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-[13px] font-medium">{rootName(root)}</span>
              <span className="bg-settings-control text-muted-foreground shrink-0 rounded-full px-2 py-0.5 text-[11px]">
                {templates.length} 个模板
              </span>
            </div>
            <Button
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => void kbBackend.openTemplatesDir(root)}
            >
              <FolderOpen className="size-3.5" />
              打开文件夹
            </Button>
          </div>
        </div>
        <p className="text-muted-foreground/80 px-1 text-[11px] leading-[1.5]">
          模板保存在当前知识库的 .yanzhi/templates/ 中,是标准 Markdown 文件,复制知识库即可一并带走
        </p>
      </section>

      {/* 内置骨架:空库默认展开引导;已有模板时可从「内置模板」随时再次展开 */}
      {(templates.length === 0 || showSkeletons) && (
        <section className="space-y-2">
          <div className="flex min-h-6 items-center justify-between gap-3 px-1">
            <h3 className="text-muted-foreground text-[12px] font-medium">从常用骨架开始</h3>
            {templates.length > 0 && (
              <Button size="xs" variant="ghost" onClick={() => setShowSkeletons(false)}>
                收起
              </Button>
            )}
          </div>
          <div className="bg-settings-group divide-settings-separator divide-y overflow-hidden rounded-xl">
            {TEMPLATE_SKELETONS.map((skeleton) => (
              <button
                key={skeleton.id}
                type="button"
                disabled={busy}
                className="hover:bg-settings-group-hover flex min-h-11 w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left transition-colors"
                onClick={() => void createSkeleton(skeleton.name, skeleton.content)}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium">{skeleton.name}</span>
                  <span className="text-muted-foreground mt-0.5 block text-[11px] leading-4">
                    {skeleton.description}
                  </span>
                </span>
                <Plus className="text-muted-foreground size-3.5 shrink-0" />
              </button>
            ))}
          </div>
          <p className="text-muted-foreground/80 px-1 text-[11px] leading-[1.5]">
            点击任一骨架即可创建并编辑,同名模板会自动加序号,不会覆盖已有内容
          </p>
        </section>
      )}

      {/* 模板列表:无边框分组列表,整行进入编辑,行尾图标提供复制/删除 */}
      <section className="space-y-2">
        <div className="flex min-h-6 items-center justify-between gap-3 px-1">
          <h3 className="text-muted-foreground text-[12px] font-medium">模板列表</h3>
          <div className="flex items-center gap-1.5">
            {onCreateFromCurrent && (
              <Button variant="secondary" size="sm" disabled={busy} onClick={onCreateFromCurrent}>
                <Copy className="size-3.5" />
                从当前文档保存
              </Button>
            )}
            {templates.length > 0 && (
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => setShowSkeletons((v) => !v)}
              >
                <LayoutTemplate className="size-3.5" />
                内置模板
              </Button>
            )}
            <Button size="sm" disabled={busy} onClick={() => startCreate()}>
              <Plus className="size-3.5" />
              新建模板
            </Button>
          </div>
        </div>

        {templates.length > 0 && (
          <div className="bg-settings-control focus-within:ring-ring/35 flex h-9 items-center gap-2 rounded-lg px-3 transition-shadow focus-within:ring-2">
            <Search className="text-muted-foreground size-3.5 shrink-0" />
            <input
              aria-label="搜索模板"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索名称或内容…"
              className="placeholder:text-muted-foreground/60 h-full min-w-0 flex-1 bg-transparent text-xs outline-none"
            />
          </div>
        )}

        {templates.length === 0 ? (
          <div className="bg-settings-group text-muted-foreground rounded-xl px-4 py-5 text-center text-xs">
            尚无模板,从上方骨架开始,或把当前文档保存为模板
          </div>
        ) : visibleTemplates.length === 0 ? (
          <div className="bg-settings-group text-muted-foreground rounded-xl px-4 py-8 text-center text-xs">
            没有匹配的模板
          </div>
        ) : (
          <div className="bg-settings-group divide-settings-separator divide-y overflow-hidden rounded-xl">
            {visibleTemplates.map((item) => {
              const badges = templateBadges(item.content);
              const confirming = confirmingDelete === item.name;
              return (
                <div
                  key={item.name}
                  className="group hover:bg-settings-group-hover flex min-h-14 items-center gap-3 px-4 py-2.5 transition-colors"
                >
                  <button
                    type="button"
                    disabled={busy || confirming}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
                    onClick={() => startEdit(item)}
                  >
                    <LayoutTemplate className="text-primary/75 size-4 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium">{item.name}</span>
                      <span className="text-muted-foreground mt-0.5 block truncate text-[11px] leading-4">
                        {templateSummary(item.content)}
                      </span>
                    </span>
                  </button>

                  {!confirming && <BadgeList badges={badges} />}

                  {confirming ? (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="text-destructive text-[11px]">删除?不可恢复</span>
                      <Button size="xs" variant="ghost" onClick={() => setConfirmingDelete(null)}>
                        取消
                      </Button>
                      <Button size="xs" variant="destructive" disabled={busy} onClick={() => void remove(item.name)}>
                        删除
                      </Button>
                    </div>
                  ) : (
                    <div className="flex shrink-0 items-center gap-0.5 opacity-60 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                      <Hint label={`编辑模板 ${item.name}`}>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          className="text-muted-foreground size-7"
                          disabled={busy}
                          onClick={() => startEdit(item)}
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                      </Hint>
                      <Hint label={`复制模板 ${item.name}`}>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          className="text-muted-foreground size-7"
                          disabled={busy}
                          onClick={() => void createCopy(item)}
                        >
                          <Copy className="size-3.5" />
                        </Button>
                      </Hint>
                      <Hint label={`删除模板 ${item.name}`}>
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          className="text-muted-foreground hover:text-destructive size-7"
                          disabled={busy}
                          onClick={() => setConfirmingDelete(item.name)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </Hint>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

interface TemplateManagerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  root: string | null;
  onToast?: (message: string) => void;
  onChanged?: () => void;
}

export function TemplateManager({
  open,
  onOpenChange,
  root,
  onToast,
  onChanged,
}: TemplateManagerProps) {
  const [dirty, setDirty] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && dirty) {
          setConfirmClose(true);
          return;
        }
        if (!next) setEditing(false);
        onOpenChange(next);
      }}
    >
      <DialogContent className={editing ? "sm:max-w-[720px]" : "sm:max-w-[560px]"}>
        <DialogHeader>
          <DialogTitle className="text-sm font-medium">文档模板</DialogTitle>
          <DialogDescription>模板在新建文档时可选,也可以直接管理 .md 文件</DialogDescription>
        </DialogHeader>
        <TemplateWorkbench
          root={root}
          onToast={onToast}
          onChanged={onChanged}
          confirmClose={confirmClose}
          onConfirmClose={(close) => {
            setConfirmClose(false);
            if (close) {
              setEditing(false);
              onOpenChange(false);
            }
          }}
          onDirtyChange={setDirty}
          onEditChange={setEditing}
        />
      </DialogContent>
    </Dialog>
  );
}
