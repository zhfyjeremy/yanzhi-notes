import { useMemo, useState } from "react";
import { FileText, FolderOpen, FolderPlus, X } from "lucide-react";
import appIcon from "../../src-tauri/icons/icon.png";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * 首启欢迎页(PRD 5.0.1):三种工作区动作保持同等权重。
 * Apple 式无边框布局:整页一块干净台面,无外层卡片、无分割线、无图标底块;
 * 层级完全由留白、字重和字号拉开,悬停时才浮现柔和圆角底色。
 */

interface WelcomePageProps {
  recent: string[];
  recentFiles?: string[];
  bootError: string | null;
  onPickCreate: () => Promise<
    | null
    | { kind: "cancelled" }
    | { kind: "not-empty" | "is-yanzhi"; root: string }
    | { kind: "error"; message: string }
  >;
  onForceCreate: (root: string) => Promise<string | null>;
  onPickOpen: () => Promise<"cancelled" | string | null>;
  onOpenRecent: (root: string) => Promise<string | null>;
  onRemoveRecent: (root: string) => Promise<string | null>;
  onPickSingleFile: () => Promise<string | null>;
  onOpenRecentFile?: (path: string) => Promise<string | null>;
  onRemoveRecentFile?: (path: string) => Promise<string | null>;
}

function rootLabel(root: string) {
  const parts = root.replace(/[\\/]+$/, "").split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? root;
}

function parentLabel(root: string) {
  const parts = root.replace(/[\\/]+$/, "").split(/[\\/]/).filter(Boolean);
  if (parts.length < 2) return root;
  const parent = parts.slice(0, -1).join("/");
  // Windows 盘符路径不补前导斜杠(避免显示成 /C:/Users/...)
  return /^[A-Za-z]:$/.test(parts[0]) ? parent : `/${parent}`;
}

type FailedRecent =
  | { kind: "kb"; root: string }
  | { kind: "file"; path: string };

export function WelcomePage({
  recent,
  recentFiles = [],
  bootError,
  onPickCreate,
  onForceCreate,
  onPickOpen,
  onOpenRecent,
  onRemoveRecent,
  onPickSingleFile,
  onOpenRecentFile,
  onRemoveRecentFile,
}: WelcomePageProps) {
  const [error, setError] = useState<string | null>(null);
  const [failedRecent, setFailedRecent] = useState<FailedRecent | null>(null);
  const [pending, setPending] = useState<{ root: string; yanzhi: boolean } | null>(null);
  const recentItems = useMemo(
    () => recent.map((root) => ({ root, name: rootLabel(root), parent: parentLabel(root) })),
    [recent],
  );
  const recentFileItems = useMemo(
    () => recentFiles.map((path) => ({ path, name: rootLabel(path), parent: parentLabel(path) })),
    [recentFiles],
  );
  const hasRecent = recentItems.length > 0 || recentFileItems.length > 0;

  const handleCreate = async () => {
    setError(null);
    setFailedRecent(null);
    setPending(null);
    const result = await onPickCreate();
    if (!result || result.kind === "cancelled") return;
    if (result.kind === "not-empty") setPending({ root: result.root, yanzhi: false });
    else if (result.kind === "is-yanzhi") setPending({ root: result.root, yanzhi: true });
    else if (result.kind === "error") setError(result.message);
  };

  const handleOpen = async () => {
    setError(null);
    setFailedRecent(null);
    setPending(null);
    const err = await onPickOpen();
    if (err && err !== "cancelled") setError(err);
  };

  const openRecent = async (root: string) => {
    setError(null);
    setFailedRecent(null);
    const err = await onOpenRecent(root);
    if (err) {
      setError(err);
      setFailedRecent({ kind: "kb", root });
    }
  };
  const openRecentFile = async (path: string) => {
    if (!onOpenRecentFile) return;
    setError(null);
    setFailedRecent(null);
    const err = await onOpenRecentFile(path);
    if (err) {
      setError(err);
      setFailedRecent({ kind: "file", path });
    }
  };
  const openSingle = async () => {
    setError(null);
    setFailedRecent(null);
    setPending(null);
    const err = await onPickSingleFile();
    if (err) setError(err);
  };

  const removeRecent = async (root: string) => {
    setError(null);
    setFailedRecent(null);
    const err = await onRemoveRecent(root);
    if (err) setError(err);
  };
  const removeRecentFile = async (path: string) => {
    if (!onRemoveRecentFile) return;
    setError(null);
    setFailedRecent(null);
    const err = await onRemoveRecentFile(path);
    if (err) setError(err);
  };
  /** 打开失败的最近记录:让用户直接删掉这条失效记录 */
  const removeFailedRecent = async () => {
    const target = failedRecent;
    if (!target) return;
    setFailedRecent(null);
    setError(null);
    if (target.kind === "file") {
      if (!onRemoveRecentFile) return;
      const err = await onRemoveRecentFile(target.path);
      if (err) setError(err);
    } else {
      const err = await onRemoveRecent(target.root);
      if (err) setError(err);
    }
  };

  return (
    <main className="bg-background text-foreground flex h-screen flex-col overflow-y-auto px-6">
      <div className="mx-auto flex min-h-full w-full max-w-[820px] flex-1 flex-col py-12">
        {/* 顶部品牌与入口固定;有最近记录时由下方区域独立滚动 */}
        <div className={cn("shrink-0", !hasRecent && "my-auto")}>
          {/* 品牌头:图标 + 大号无衬线标题 + 一句说明,无胶囊徽章 */}
          <section className="welcome-rise flex flex-col items-center text-center">
            <img
              src={appIcon}
              alt=""
              aria-hidden="true"
              className="welcome-icon size-16 rounded-[18px] shadow-[0_8px_24px_-8px_color-mix(in_oklab,var(--foreground)_20%,transparent)]"
              width={64}
              height={64}
            />
            <h1 className="mt-5 text-[32px] leading-tight font-semibold tracking-[-0.03em]">砚知</h1>
            <p className="text-muted-foreground mt-2.5 max-w-full text-[15px] leading-7 sm:whitespace-nowrap">
              一方砚,存所知。选一个本地文件夹沉淀笔记,或直接打开一篇 Markdown。
            </p>
          </section>

          {/* 三动作同权:直接落在台面上,无外盒无边线,hover 才浮现柔和圆角底 */}
          <div className="welcome-rise mt-10 grid gap-2 sm:grid-cols-3">
            <button
              type="button"
              className="focus-visible:ring-ring group flex cursor-pointer flex-col items-center rounded-2xl px-5 py-6 text-center outline-none transition-colors duration-150 hover:bg-raised focus-visible:ring-2"
              onClick={handleCreate}
            >
              <FolderPlus className="text-primary size-8" strokeWidth={1.6} />
              <span className="mt-3.5 text-[16px] font-semibold tracking-[-0.015em]">新建知识库</span>
              <span className="text-muted-foreground mt-1.5 text-xs leading-5">
                选一个空文件夹,长期沉淀笔记
              </span>
            </button>
            <button
              type="button"
              className="focus-visible:ring-ring group flex cursor-pointer flex-col items-center rounded-2xl px-5 py-6 text-center outline-none transition-colors duration-150 hover:bg-raised focus-visible:ring-2"
              onClick={handleOpen}
            >
              <FolderOpen className="text-primary size-8" strokeWidth={1.6} />
              <span className="mt-3.5 text-[16px] font-semibold tracking-[-0.015em]">打开知识库</span>
              <span className="text-muted-foreground mt-1.5 text-xs leading-5">
                已有 Markdown 文件夹,直接继续使用
              </span>
            </button>
            <button
              type="button"
              className="focus-visible:ring-ring group flex cursor-pointer flex-col items-center rounded-2xl px-5 py-6 text-center outline-none transition-colors duration-150 hover:bg-raised focus-visible:ring-2"
              onClick={() => void openSingle()}
            >
              <FileText className="text-primary size-8" strokeWidth={1.6} />
              <span className="mt-3.5 text-[16px] font-semibold tracking-[-0.015em]">打开 Markdown 文件</span>
              <span className="text-muted-foreground mt-1.5 text-xs leading-5">
                直接编辑一个 .md,不创建知识库
              </span>
            </button>
          </div>

          <p className="welcome-note text-muted-foreground/80 mt-6 text-center text-[13px] leading-5">
            知识库就是本地文件夹,文档采用标准 .md 格式,复制文件夹即可完成备份。
          </p>

          {(bootError || error || pending) && (
            <div className="mx-auto mt-6 max-w-xl space-y-2.5">
              {bootError && (
                <p className="bg-destructive/8 text-destructive rounded-2xl px-4 py-3 text-xs leading-5">
                  {bootError}
                </p>
              )}
              {error && (
                <div className="bg-destructive/8 text-destructive flex items-center gap-3 rounded-2xl px-4 py-3 text-xs leading-5">
                  <p className="min-w-0 flex-1 break-words">{error}</p>
                  {failedRecent && (
                    <button
                      type="button"
                      className="hover:bg-destructive/10 focus-visible:ring-ring shrink-0 cursor-pointer rounded-md px-2 py-1 font-medium underline decoration-destructive/40 underline-offset-2 outline-none transition-colors hover:decoration-destructive focus-visible:ring-2"
                      onClick={() => void removeFailedRecent()}
                    >
                      删除记录
                    </button>
                  )}
                </div>
              )}
              {pending && (
                <div
                  className={cn(
                    "rounded-2xl p-4 text-xs leading-5",
                    pending.yanzhi ? "bg-selection" : "bg-raised",
                  )}
                >
                  <p className={cn("font-medium", pending.yanzhi && "text-primary")}>
                    {pending.yanzhi
                      ? `「${pending.root}」已经是砚知知识库`
                      : `「${pending.root}」不是空文件夹`}
                  </p>
                  <p className="text-muted-foreground mt-1">
                    {pending.yanzhi
                      ? "检测到 .yanzhi,建议直接打开它。"
                      : "建议选择空文件夹,避免与其它资料混在一起。"}
                  </p>
                  <div className="mt-3 flex justify-end gap-2">
                    <Button size="xs" variant="ghost" onClick={() => setPending(null)}>
                      重选
                    </Button>
                    <Button
                      size="xs"
                      onClick={async () => {
                        const err = pending.yanzhi
                          ? await onOpenRecent(pending.root)
                          : await onForceCreate(pending.root);
                        if (err) setError(err);
                        setPending(null);
                      }}
                    >
                      {pending.yanzhi ? "打开该知识库" : "仍要在此创建"}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {hasRecent && (
          <section className="welcome-rise-delayed mt-10 flex min-h-[120px] flex-1 flex-col">
            <h2 className="text-muted-foreground mb-3 shrink-0 px-3 text-xs font-semibold tracking-[0.02em]">
              最近打开
            </h2>

            {/* 记录多或窗口较矮时只在此区域内滚动,品牌与三个入口不跟着滚走 */}
            <div
              data-recent-scroll
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1.5 pb-1"
            >
              <div
                className={cn(
                  "grid gap-x-6 gap-y-7",
                  recentItems.length > 0 && recentFileItems.length > 0 && "md:grid-cols-2",
                )}
              >
                {recentItems.length > 0 && (
                  <section>
                    <p className="text-muted-foreground/80 mb-2 px-3 text-[11px] font-medium">知识库</p>
                    <ul className="space-y-0.5">
                      {recentItems.map((item) => (
                        <li
                          key={item.root}
                          className="group flex items-center rounded-xl transition-colors duration-150 hover:bg-raised"
                        >
                          <button
                            type="button"
                            title={item.root}
                            className="focus-visible:ring-ring flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl py-2.5 pr-1 pl-3 text-left outline-none focus-visible:ring-2"
                            onClick={() => void openRecent(item.root)}
                          >
                            <FolderOpen className="text-primary size-[18px] shrink-0" strokeWidth={1.7} />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13px] font-medium tracking-[-0.01em]">
                                {item.name}
                              </span>
                              <span className="text-muted-foreground/80 mt-0.5 block truncate text-xs">
                                {item.parent}
                              </span>
                            </span>
                          </button>
                          <button
                            type="button"
                            title="从最近打开中移除"
                            aria-label={`删除最近记录：${item.name}`}
                            className="text-muted-foreground/60 hover:text-destructive hover:bg-destructive/10 focus-visible:ring-ring mr-2 flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md opacity-0 outline-none transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                            onClick={() => void removeRecent(item.root)}
                          >
                            <X className="size-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {recentFileItems.length > 0 && (
                  <section>
                    <p className="text-muted-foreground/80 mb-2 px-3 text-[11px] font-medium">
                      Markdown 文件
                    </p>
                    <ul className="space-y-0.5">
                      {recentFileItems.map((item) => (
                        <li
                          key={item.path}
                          className="group flex items-center rounded-xl transition-colors duration-150 hover:bg-raised"
                        >
                          <button
                            type="button"
                            title={item.path}
                            className="focus-visible:ring-ring flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl py-2.5 pr-1 pl-3 text-left outline-none focus-visible:ring-2"
                            onClick={() => void openRecentFile(item.path)}
                          >
                            <FileText
                              className="text-muted-foreground size-[17px] shrink-0"
                              strokeWidth={1.7}
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13px] font-medium tracking-[-0.01em]">
                                {item.name}
                              </span>
                              <span className="text-muted-foreground/80 mt-0.5 block truncate text-xs">
                                {item.parent}
                              </span>
                            </span>
                          </button>
                          {onRemoveRecentFile && (
                            <button
                              type="button"
                              title="从最近打开中移除"
                              aria-label={`删除最近记录：${item.name}`}
                              className="text-muted-foreground/60 hover:text-destructive hover:bg-destructive/10 focus-visible:ring-ring mr-2 flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md opacity-0 outline-none transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                              onClick={() => void removeRecentFile(item.path)}
                            >
                              <X className="size-3.5" />
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>
            </div>
          </section>
        )}

        <p className="text-muted-foreground/70 mt-6 shrink-0 text-center text-xs">本地离线运行 · 不上传云端</p>
      </div>
    </main>
  );
}
