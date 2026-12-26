import { useMemo, useState } from "react";
import { BookOpen, ChevronDown, FilePlus2, Pencil, Pin, Search, X } from "lucide-react";
import type { TreeNode } from "./types";
import type { CatalogIntro } from "./meta";
import { treeIconComponent } from "./tree-icons";
import { DocGlyph, FolderGlyph } from "./DocTree";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * 知识库首页(= 原来的目录页):把左栏目录树摊成主区域里的整页目录,
 * 顶部展示知识库名与基本信息,欢迎区给出基本介绍,下方是语雀式目录。
 * 只读视图,不改文件、不占标签页;点击文档仍走 App 的统一打开链路(占/复用标签页)。
 * 数据全部来自已加载的 tree + meta,不额外读盘。
 */

export interface KbCatalogPageProps {
  /** 知识库名(根目录名) */
  kbName: string;
  tree: TreeNode[];
  /** 当前打开的文档(轻标记;目录页打开时仍指向上次打开的文档) */
  currentPath: string | null;
  /** 路径 → 自定义图标 ID(与目录树同一份 meta) */
  icons: Map<string, string>;
  pinned: Set<string>;
  allTags: string[];
  docsByTag: (tag: string) => Set<string>;
  onOpenDoc: (rel: string) => void;
  onCreateDoc?: () => void;
  /** 首页「从这里开始」自定义内容;缺省显示内置文案 */
  catalogIntro?: CatalogIntro | null;
  /** 保存自定义内容;传 null 恢复默认。不传则不显示编辑入口 */
  onSaveCatalogIntro?: (intro: CatalogIntro | null) => void;
}

const countDocs = (node: TreeNode): number =>
  node.isDir ? node.children.reduce((sum, child) => sum + countDocs(child), 0) : 1;

const countFolders = (nodes: TreeNode[]): number =>
  nodes.reduce((sum, node) => sum + (node.isDir ? 1 + countFolders(node.children) : 0), 0);

/** 按关键词过滤:文档命中名称或标签;文件夹自身命中则整棵保留,否则只留命中子树 */
function filterTree(nodes: TreeNode[], query: string, tagsByDoc: Map<string, string[]>): TreeNode[] {
  if (!query) return nodes;
  const out: TreeNode[] = [];
  for (const node of nodes) {
    if (!node.isDir) {
      const nameHit = node.name.toLowerCase().includes(query);
      const tagHit = (tagsByDoc.get(node.path) ?? []).some((tag) =>
        tag.toLowerCase().includes(query),
      );
      if (nameHit || tagHit) out.push(node);
      continue;
    }
    const selfHit = node.name.toLowerCase().includes(query);
    const children = selfHit ? node.children : filterTree(node.children, query, tagsByDoc);
    if (selfHit || children.length > 0) out.push({ ...node, children });
  }
  return out;
}

interface RowContext {
  currentPath: string | null;
  icons: Map<string, string>;
  pinned: Set<string>;
  tagsByDoc: Map<string, string[]>;
  onOpenDoc: (rel: string) => void;
  /** 用户手动翻转过的文件夹:根级默认展开、嵌套默认折叠,记录翻转即可 */
  toggled: Set<string>;
  toggleFolder: (path: string) => void;
  /** 搜索时强制展开全部文件夹:过滤结果不该再被折叠藏起来 */
  forceOpen: boolean;
}

/** 目录行右侧的时间:`MM-DD HH:mm`,跨年补年份;无值不渲染 */
function formatTime(ms?: number | null): string {
  if (!ms) return "";
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  const body = `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return d.getFullYear() === new Date().getFullYear() ? body : `${d.getFullYear()}-${body}`;
}

const DEFAULT_CATALOG_INTRO: CatalogIntro = {
  title: "从这里开始",
  body: "下面是这座知识库的完整目录，按文件夹摊开，点击任意一篇即可打开阅读或编辑。\n\n所有文档都以 Markdown 文件存放在本地磁盘，离线可用；想找特定内容时，用右上角筛选框输入标题或 #标签。",
};

/** 首页欢迎卡片:展示内置/自定义内容,支持就地编辑与恢复默认 */
function CatalogIntroCard({
  intro,
  onSave,
}: {
  intro: CatalogIntro | null;
  onSave?: (intro: CatalogIntro | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(DEFAULT_CATALOG_INTRO.title);
  const [draftBody, setDraftBody] = useState(DEFAULT_CATALOG_INTRO.body);
  const title = intro?.title || DEFAULT_CATALOG_INTRO.title;
  const body = intro?.body || DEFAULT_CATALOG_INTRO.body;
  const paragraphs = body
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const startEdit = () => {
    setDraftTitle(title);
    setDraftBody(body);
    setEditing(true);
  };

  const save = () => {
    const nextTitle = draftTitle.trim() || DEFAULT_CATALOG_INTRO.title;
    const nextBody = draftBody.trim() || DEFAULT_CATALOG_INTRO.body;
    onSave?.(
      nextTitle === DEFAULT_CATALOG_INTRO.title && nextBody === DEFAULT_CATALOG_INTRO.body
        ? null
        : { title: nextTitle, body: nextBody },
    );
    setEditing(false);
  };

  const reset = () => {
    onSave?.(null);
    setDraftTitle(DEFAULT_CATALOG_INTRO.title);
    setDraftBody(DEFAULT_CATALOG_INTRO.body);
    setEditing(false);
  };

  return (
    <section className="border-border-subtle bg-hover/25 mt-6 rounded-xl border px-5 py-4">
      {editing ? (
        <div>
          <div className="flex items-center gap-2">
            <BookOpen className="text-primary size-4 shrink-0" aria-hidden />
            <input
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              aria-label="从这里开始标题"
              placeholder="标题"
              maxLength={40}
              className="border-border-subtle bg-background focus:border-primary/40 h-7 min-w-0 flex-1 rounded-md border px-2 text-[13px] font-semibold outline-none transition-colors"
            />
          </div>
          <textarea
            value={draftBody}
            onChange={(e) => setDraftBody(e.target.value)}
            aria-label="从这里开始正文"
            rows={4}
            maxLength={1000}
            placeholder="正文内容，空行分段"
            className="border-border-subtle bg-background focus:border-primary/40 placeholder:text-muted-foreground/50 mt-2.5 w-full resize-y rounded-md border px-2.5 py-2 text-[13px] leading-relaxed outline-none transition-colors"
          />
          <div className="mt-2.5 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={reset}
              className="text-muted-foreground hover:text-foreground mr-auto cursor-pointer text-xs transition-colors"
            >
              恢复默认
            </button>
            <Button size="xs" variant="ghost" onClick={() => setEditing(false)}>
              取消
            </Button>
            <Button size="xs" onClick={save}>
              保存
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-foreground flex min-w-0 items-center gap-2 text-[13px] font-semibold">
              <BookOpen className="text-primary size-4 shrink-0" aria-hidden />
              <span className="truncate">{title}</span>
            </h2>
            {onSave && (
              <button
                type="button"
                onClick={startEdit}
                aria-label="编辑从这里开始内容"
                title="编辑内容"
                className="text-muted-foreground/60 hover:text-foreground hover:bg-hover -mr-1 flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors"
              >
                <Pencil className="size-3.5" aria-hidden />
              </button>
            )}
          </div>
          {paragraphs.map((p, i) => (
            <p
              key={i}
              className={cn(
                "leading-relaxed whitespace-pre-line",
                i === 0 ? "text-muted-foreground mt-2 text-[13px]" : "text-muted-foreground/80 mt-1.5 text-xs",
              )}
            >
              {p}
            </p>
          ))}
        </>
      )}
    </section>
  );
}

/** 目录行的虚线引导线:标题与右侧信息之间的点线,语雀式目录的关键视觉 */
function LeaderLine({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "h-px min-w-4 flex-1 border-t border-dashed border-[color-mix(in_oklab,var(--muted-foreground)_42%,transparent)]",
        className,
      )}
    />
  );
}

function DocRow({ node, ctx }: { node: TreeNode; ctx: RowContext }) {
  const CustomIcon = treeIconComponent(ctx.icons.get(node.path));
  const tags = ctx.tagsByDoc.get(node.path) ?? [];
  const active = node.path === ctx.currentPath;
  const pinned = ctx.pinned.has(node.path);
  const iconClass = cn(
    "size-4 shrink-0",
    active ? "text-primary" : "text-muted-foreground/65",
  );
  const time = formatTime(node.updatedAt);
  return (
    <button
      type="button"
      onClick={() => ctx.onOpenDoc(node.path)}
      aria-current={active ? "page" : undefined}
      title={node.path}
      className={cn(
        "group flex h-9 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
        active ? "text-primary bg-primary/[0.07] font-medium" : "text-foreground/85 hover:bg-hover",
      )}
    >
      {CustomIcon ? (
        <CustomIcon className={iconClass} aria-hidden />
      ) : (
        <DocGlyph className={iconClass} />
      )}
      <span className="min-w-0 max-w-[68%] shrink-0 truncate">{node.name}</span>
      <LeaderLine />
      {pinned && (
        <Pin className="text-muted-foreground/50 size-3 shrink-0" aria-label="已置顶" />
      )}
      {tags.length > 0 && (
        <span className="hidden max-w-[34%] shrink-0 items-center gap-1 overflow-hidden sm:flex">
          {tags.slice(0, 2).map((tag) => (
            <span
              key={tag}
              className="text-muted-foreground/75 max-w-20 truncate text-[11px] leading-4"
            >
              #{tag}
            </span>
          ))}
          {tags.length > 2 && (
            <span className="text-muted-foreground/50 shrink-0 text-[11px] tabular-nums">
              +{tags.length - 2}
            </span>
          )}
        </span>
      )}
      {time && (
        <time
          dateTime={new Date(node.updatedAt!).toISOString()}
          title={`最近修改于 ${time}`}
          className="text-muted-foreground/65 w-[78px] shrink-0 text-right text-[11px] tabular-nums"
        >
          {time}
        </time>
      )}
    </button>
  );
}

function FolderChildren({
  node,
  depth,
  ctx,
}: {
  node: TreeNode;
  depth: number;
  ctx: RowContext;
}) {
  // 第一级(根级文件夹)默认展开,嵌套文件夹默认折叠;用户点击过则按翻转结果
  const defaultOpen = depth === 0;
  const open = ctx.forceOpen || (ctx.toggled.has(node.path) ? !defaultOpen : defaultOpen);
  const count = countDocs(node);
  const time = formatTime(node.createdAt ?? node.updatedAt);
  return (
    <div>
      <button
        type="button"
        onClick={() => ctx.toggleFolder(node.path)}
        aria-expanded={open}
        title={node.path}
        className="text-foreground/90 hover:bg-hover group flex h-9 w-full cursor-pointer items-center gap-1.5 rounded-md px-2 text-left text-[13px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <ChevronDown
          className={cn(
            "text-muted-foreground/60 size-3.5 shrink-0 transition-transform duration-150",
            !open && "-rotate-90",
          )}
          aria-hidden
        />
        <span className="min-w-0 max-w-[68%] shrink-0 truncate">{node.name}</span>
        <LeaderLine />
        <span className="text-muted-foreground/45 shrink-0 text-[11px] font-normal tabular-nums">
          {count} 篇
        </span>
        {time && (
          <time
            dateTime={new Date(node.createdAt ?? node.updatedAt!).toISOString()}
            title={`创建于 ${time}`}
            className="text-muted-foreground/65 w-[78px] shrink-0 text-right text-[11px] font-normal tabular-nums"
          >
            {time}
          </time>
        )}
      </button>
      {open && node.children.length > 0 && (
        <div className="pl-5">
          {node.children.map((child) =>
            child.isDir ? (
              <FolderChildren key={child.path} node={child} depth={depth + 1} ctx={ctx} />
            ) : (
              <DocRow key={child.path} node={child} ctx={ctx} />
            ),
          )}
        </div>
      )}
    </div>
  );
}

export function KbCatalogPage({
  kbName,
  tree,
  currentPath,
  icons,
  pinned,
  allTags,
  docsByTag,
  onOpenDoc,
  onCreateDoc,
  catalogIntro = null,
  onSaveCatalogIntro,
}: KbCatalogPageProps) {
  const [query, setQuery] = useState("");
  const [toggled, setToggled] = useState<Set<string>>(() => new Set());
  const q = query.trim().toLowerCase().replace(/^#/, "");

  /** 文档 → 标签列表(由全库标签反查,复用 meta 唯一来源) */
  const tagsByDoc = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const tag of allTags) {
      for (const rel of docsByTag(tag)) {
        const list = map.get(rel);
        if (list) list.push(tag);
        else map.set(rel, [tag]);
      }
    }
    return map;
    // tree 在标签/置顶变更时换引用,用来驱动反查刷新
  }, [allTags, docsByTag, tree]);

  const docCount = useMemo(() => tree.reduce((sum, node) => sum + countDocs(node), 0), [tree]);
  const folderCount = useMemo(() => countFolders(tree), [tree]);
  const latestUpdated = useMemo(() => {
    let latest = 0;
    const visit = (nodes: TreeNode[]) => {
      for (const node of nodes) {
        if (node.isDir) visit(node.children);
        else if (node.updatedAt && node.updatedAt > latest) latest = node.updatedAt;
      }
    };
    visit(tree);
    return latest;
  }, [tree]);
  const visibleTree = useMemo(() => filterTree(tree, q, tagsByDoc), [tree, q, tagsByDoc]);
  const visibleDocs = useMemo(
    () => visibleTree.reduce((sum, node) => sum + countDocs(node), 0),
    [visibleTree],
  );
  const statsText = [
    `共 ${docCount} 篇文档`,
    `${folderCount} 个文件夹`,
    ...(allTags.length > 0 ? [`${allTags.length} 个标签`] : []),
    ...(latestUpdated ? [`最近更新 ${formatTime(latestUpdated)}`] : []),
  ].join(" · ");

  const toggleFolder = (path: string) => {
    setToggled((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const ctx: RowContext = {
    currentPath,
    icons,
    pinned,
    tagsByDoc,
    onOpenDoc,
    toggled,
    toggleFolder,
    forceOpen: q.length > 0,
  };

  return (
    <div className="yz-doc-enter flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl px-10 py-10">
        <header className="flex items-start justify-between gap-6">
          <div className="flex min-w-0 items-start gap-3">
            <span className="bg-primary/10 text-primary flex size-10 shrink-0 items-center justify-center rounded-xl">
              <FolderGlyph open className="size-5" />
            </span>
            <div className="min-w-0">
              <h1 className="text-foreground truncate text-[26px] leading-tight font-semibold tracking-[-0.02em]">
                {kbName}
              </h1>
              <p className="text-muted-foreground mt-1.5 text-xs tabular-nums">
                {q ? `匹配 ${visibleDocs} 篇文档` : statsText}
              </p>
            </div>
          </div>
          <div className="relative mt-1 w-56 shrink-0">
            <Search
              className="text-muted-foreground/70 pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2"
              aria-hidden
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="筛选文档或标签"
              aria-label="筛选目录文档"
              className="border-border-subtle placeholder:text-muted-foreground/50 focus:border-primary/40 focus:bg-hover/40 h-8 w-full rounded-lg border bg-transparent pr-7 pl-8 text-[13px] outline-none transition-colors"
            />
            {query && (
              <button
                type="button"
                aria-label="清除筛选"
                onClick={() => setQuery("")}
                className="text-muted-foreground/70 hover:text-foreground hover:bg-hover absolute top-1/2 right-1.5 flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded"
              >
                <X className="size-3" />
              </button>
            )}
          </div>
        </header>

        {/* 使用说明:讲清这个页面是什么、怎么用,只在未筛选时显示,避免打断搜索结果 */}
        {!q && tree.length > 0 && (
          <CatalogIntroCard intro={catalogIntro} onSave={onSaveCatalogIntro} />
        )}

        {tree.length === 0 ? (
          <div className="border-border-subtle text-muted-foreground mt-10 flex flex-col items-center rounded-xl border border-dashed px-6 py-14 text-center">
            <FolderGlyph open className="mb-3 size-6 opacity-45" />
            <p className="text-[13px]">知识库还没有文档</p>
            {onCreateDoc && (
              <Button size="sm" className="mt-4" onClick={onCreateDoc}>
                <FilePlus2 className="size-4" />
                新建文档
              </Button>
            )}
          </div>
        ) : visibleDocs === 0 ? (
          <div className="border-border-subtle text-muted-foreground mt-10 flex flex-col items-center rounded-xl border border-dashed px-6 py-14 text-center">
            <p className="text-[13px]">没有匹配「{query.trim()}」的文档</p>
            <Button
              size="sm"
              variant="outline"
              className="mt-4"
              onClick={() => setQuery("")}
            >
              清除筛选
            </Button>
          </div>
        ) : (
          <div className="mt-6">
            {visibleTree.map((node) =>
              node.isDir ? (
                <FolderChildren key={node.path} node={node} depth={0} ctx={ctx} />
              ) : (
                <DocRow key={node.path} node={node} ctx={ctx} />
              ),
            )}
          </div>
        )}
      </div>
    </div>
  );
}
