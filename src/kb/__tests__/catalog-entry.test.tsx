import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createElement } from "react";
import { DocTree } from "../DocTree";
import type { TreeNode } from "../types";

/** 首页入口:搜索框下方伪目录行(带文档总数),搜索时隐藏,点击切换。 */
const tree: TreeNode[] = [
  {
    path: "文件夹",
    name: "文件夹",
    isDir: true,
    children: [{ path: "文件夹/文档.md", name: "文档", isDir: false, children: [] }],
  },
  { path: "根文档.md", name: "根文档", isDir: false, children: [] },
];

function props(overrides: Record<string, unknown> = {}) {
  return {
    root: "/tmp/kb",
    tree,
    currentPath: null,
    indexReady: true,
    onToggleCollapse: () => undefined,
    onSetAllCollapsed: () => undefined,
    iconMap: new Map<string, string>(),
    onSetEntryIcon: () => undefined,
    onOpenDoc: () => undefined,
    onRevealEntry: () => undefined,
    onCreateDoc: () => undefined,
    onCreateFolder: async () => null,
    onRenameEntry: () => undefined,
    onRemoveEntry: () => undefined,
    onReorder: () => undefined,
    onMoveEntry: () => undefined,
    onSearch: () => [],
    onSearchSelect: () => undefined,
    recentDocs: [],
    canCopyWikiRef: () => true,
    onCopyWikiRef: () => undefined,
    onDuplicateDoc: () => undefined,
    onRebuildIndex: () => undefined,
    onOpenTrash: () => undefined,
    onOpenMarkdownFile: () => undefined,
    onBackHome: () => undefined,
    onOpenOtherKb: () => undefined,
    onCreateKb: () => undefined,
    onCopyRootPath: () => undefined,
    trashCount: 0,
    orphanCount: 0,
    onOpenOrphans: () => undefined,
    pinnedSet: new Set<string>(),
    onTogglePin: () => undefined,
    allTags: [],
    tagCounts: {},
    tagFilter: null,
    onTagFilter: () => undefined,
    onBatchMove: async () => ({ ok: 0, failed: 0, errors: [] }),
    onBatchSetTags: async () => ({ ok: 0, failed: 0, errors: [] }),
    onBatchRename: async () => ({ ok: 0, failed: 0, errors: [] }),
    onBatchTrash: async () => ({ ok: 0, failed: 0, errors: [] }),
    onToast: () => undefined,
    collapsed: new Set<string>(),
    ...overrides,
  };
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(overrides: Record<string, unknown> = {}) {
  act(() => root.render(createElement(DocTree, props(overrides) as never)));
}

describe("左栏首页入口", () => {
  it("渲染在搜索框下方,显示文档总数,点击触发切换", () => {
    const onToggleCatalog = vi.fn();
    render({ onToggleCatalog });
    const entry = container.querySelector<HTMLButtonElement>('button[aria-label="打开知识库首页"]');
    expect(entry).toBeTruthy();
    expect(entry!.textContent).toContain("首页");
    expect(entry!.textContent).toContain("共 2 篇");
    const search = container.querySelector('input[aria-label="全库搜索"]')!;
    // 入口位于搜索框之后
    expect(search.compareDocumentPosition(entry!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    act(() => entry!.click());
    expect(onToggleCatalog).toHaveBeenCalledTimes(1);
  });

  it("首页打开时高亮并显示返回文档", () => {
    render({ onToggleCatalog: vi.fn(), catalogOpen: true });
    const entry = container.querySelector<HTMLButtonElement>('button[aria-label="返回文档"]');
    expect(entry).toBeTruthy();
    expect(entry!.getAttribute("aria-pressed")).toBe("true");
    expect(entry!.textContent).toContain("返回文档");
  });

  it("搜索框输入关键词时隐藏入口,清空后恢复", () => {
    render({ onToggleCatalog: vi.fn() });
    const input = container.querySelector<HTMLInputElement>('input[aria-label="全库搜索"]')!;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(input, "文档");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.querySelector('button[aria-label="打开知识库首页"]')).toBeNull();
    act(() => {
      setter.call(input, "");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.querySelector('button[aria-label="打开知识库首页"]')).toBeTruthy();
  });
});
