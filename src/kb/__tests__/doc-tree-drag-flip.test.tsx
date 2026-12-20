import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DocTree } from "../DocTree";
import type { TreeNode } from "../types";

/**
 * 目录树拖拽是 pointer 事件驱动(tauri 的 dragDropEnabled 开着时页内 HTML5 dragover/drop 不再派发)。
 * FLIP 的关键回归不变:落点不变时不得重渲染。
 * 曾经每次 move 都返回新落点对象 → setDropHint 每帧触发 → layout effect 每帧 cancel 上一轮动画 →
 * 动画永远播不完(用户看到的是瞬移)。
 */
const tree: TreeNode[] = [
  { path: "a.md", name: "a.md", isDir: false, children: [] },
  { path: "b.md", name: "b.md", isDir: false, children: [] },
  { path: "c.md", name: "c.md", isDir: false, children: [] },
];

let container: HTMLDivElement;
let root: Root;
let animateMock: ReturnType<typeof vi.fn>;
let cancelCount = 0;
/** 有状态的 Pointer Capture stub:记录已捕获的 pointerId,hasPointerCapture 据此回答 */
const captured = new Set<number>();
const captureMock = vi.fn((id: number) => void captured.add(id));
const releaseMock = vi.fn((id: number) => void captured.delete(id));

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollIntoView = () => undefined;
  cancelCount = 0;
  animateMock = vi.fn();
  (Element.prototype as unknown as { animate: unknown }).animate = animateMock;
  animateMock.mockImplementation(() => ({ cancel: () => void cancelCount++ }));
  // jsdom 没有 Pointer Capture API:装 stub,断言「普通点击不得捕获(捕获会把 click 重定向到 nav)、拖起来后才捕获」
  captureMock.mockReset();
  releaseMock.mockReset();
  captured.clear();
  Element.prototype.setPointerCapture = captureMock;
  Element.prototype.releasePointerCapture = releaseMock;
  Element.prototype.hasPointerCapture = (id: number) => captured.has(id);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete (Element.prototype as unknown as { setPointerCapture?: unknown }).setPointerCapture;
  delete (Element.prototype as unknown as { releasePointerCapture?: unknown }).releasePointerCapture;
  delete (Element.prototype as unknown as { hasPointerCapture?: unknown }).hasPointerCapture;
  delete (Element.prototype as unknown as { animate?: unknown }).animate;
  vi.restoreAllMocks();
});

/** 按 DOM 顺序给每行 32px,模拟真实布局(预览增删行后顺序变化 → 位置变化) */
function mockLayout() {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
    this: Element,
  ) {
    // 必须在挂载前装:挂载那一轮记录的基线要就是真实布局,否则会凭空多出动画
    if (this.tagName === "NAV") {
      return { top: 0, height: 300, bottom: 300, left: 0, right: 300, width: 300, x: 0, y: 0 } as DOMRect;
    }
    const rows = Array.from(container.querySelectorAll("[data-path]"));
    const index = rows.indexOf(this as HTMLElement);
    const top = index < 0 ? 0 : index * 32;
    return { top, height: 32, bottom: top + 32, left: 0, right: 300, width: 300, x: 0, y: top } as DOMRect;
  });
}

/** pointer 事件:有 PointerEvent 用真的,否则同名 MouseEvent 也能触发 React 的 onPointerDown */
function firePointer(target: EventTarget, type: string, x: number, y: number) {
  const init = { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 };
  const event =
    typeof PointerEvent === "function" ? new PointerEvent(type, init) : new MouseEvent(type, init);
  act(() => {
    target.dispatchEvent(event);
  });
}

/** 落点 / 滚屏按帧合并(丝滑),断言前要等一帧 */
function nextFrame() {
  return act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 24));
  });
}

function fireClick(target: EventTarget) {
  act(() => {
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

type Overrides = Partial<{
  onOpenDoc: (path: string) => void;
  onReorder: (parent: string, paths: string[]) => void;
  onMoveEntry: (src: string, dest: string, ordered?: string[]) => void;
}>;

function renderDocTree(overrides: Overrides = {}) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root.render(
      <DocTree
        root="/tmp/kb"
        tree={tree}
        currentPath={null}
        collapsed={new Set<string>()}
        indexReady={true}
        onToggleCollapse={() => undefined}
        onSetAllCollapsed={() => undefined}
        iconMap={new Map<string, string>()}
        onSetEntryIcon={() => undefined}
        onOpenDoc={() => undefined}
        onRevealEntry={() => undefined}
        onCreateDoc={() => undefined}
        onCreateFolder={async () => null}
        onRenameEntry={() => undefined}
        onRemoveEntry={() => undefined}
        onReorder={() => undefined}
        onMoveEntry={() => undefined}
        onSearch={() => []}
        onSearchSelect={() => undefined}
        recentDocs={[]}
        canCopyWikiRef={() => true}
        onCopyWikiRef={() => undefined}
        onDuplicateDoc={() => undefined}
        onRebuildIndex={() => undefined}
        onOpenTrash={() => undefined}
        onOpenMarkdownFile={() => undefined}
        onBackHome={() => undefined}
        onOpenOtherKb={() => undefined}
        onCreateKb={() => undefined}
        onCopyRootPath={() => undefined}
        trashCount={0}
        orphanCount={0}
        onOpenOrphans={() => undefined}
        pinnedSet={new Set<string>()}
        onTogglePin={() => undefined}
        allTags={[]}
        tagCounts={{}}
        tagFilter={null}
        onTagFilter={() => undefined}
        onBatchMove={async () => ({ ok: 0, failed: 0, errors: [] })}
        onBatchSetTags={async () => ({ ok: 0, failed: 0, errors: [] })}
        onBatchRename={async () => ({ ok: 0, failed: 0, errors: [] })}
        onBatchTrash={async () => ({ ok: 0, failed: 0, errors: [] })}
        onToast={() => undefined}
        {...overrides}
      />,
    );
  });
}

describe("目录树指针拖拽", () => {
  it("落点变化时播放让位动画;同一落点内连续移动不重渲染、不打断动画", async () => {
    mockLayout();
    renderDocTree();
    const rowA = container.querySelector('[data-path="a.md"]')!;

    // 按下 a 并越过阈值(此时仍是原始布局,几何快照在 beginDrag 里取)
    firePointer(rowA, "pointerdown", 10, 10);
    firePointer(window, "pointermove", 12, 70);
    await nextFrame();
    // 落到 c 的上半 → before c;预览:a 移除,b 上移,槽插在 c 前
    expect(container.querySelector('[data-path="a.md"]')).toBeNull();
    expect(container.querySelector('[data-path="__yz-drop-slot__"]')).toBeTruthy();
    expect(animateMock).toHaveBeenCalled();
    const callsAfterFirstDrop = animateMock.mock.calls.length;
    expect(callsAfterFirstDrop).toBeGreaterThan(0);
    // 首次动画不该被取消
    expect(cancelCount).toBe(0);

    // 同一落点内继续移动(指针微动)→ 不得再触发动画,也不得取消上一轮
    firePointer(window, "pointermove", 12, 75);
    firePointer(window, "pointermove", 12, 78);
    await nextFrame();
    expect(animateMock.mock.calls.length).toBe(callsAfterFirstDrop);
    expect(cancelCount).toBe(0);
    firePointer(window, "pointerup", 12, 78);
  });

  it("松手提交:同组改序走 onReorder;松手后的 click 被拦下,不会打开文档", async () => {
    mockLayout();
    const opened: string[] = [];
    const reorders: [string, string[]][] = [];
    renderDocTree({
      onOpenDoc: (p) => opened.push(p),
      onReorder: (parent, paths) => reorders.push([parent, paths]),
    });
    const nav = container.querySelector("nav")!;
    const rowA = container.querySelector('[data-path="a.md"]')!;

    firePointer(rowA, "pointerdown", 10, 10);
    firePointer(window, "pointermove", 12, 90); // c 的下半 → after c
    await nextFrame();
    firePointer(window, "pointerup", 12, 90);
    expect(reorders).toEqual([["", ["b.md", "c.md", "a.md"]]]);
    // 捕获只在拖起来之后挂一次,松手释放
    expect(Element.prototype.setPointerCapture).toHaveBeenCalledTimes(1);
    expect(Element.prototype.releasePointerCapture).toHaveBeenCalledTimes(1);

    // 浏览器在 pointerup 后派发的 click:捕获阶段拦掉,不得到达行上的 onClick
    fireClick(nav);
    expect(opened).toEqual([]);
  });

  it("Esc 取消:不提交落点,预览复原", async () => {
    mockLayout();
    const reorders: [string, string[]][] = [];
    renderDocTree({ onReorder: (parent, paths) => reorders.push([parent, paths]) });
    const rowA = container.querySelector('[data-path="a.md"]')!;

    firePointer(rowA, "pointerdown", 10, 10);
    firePointer(window, "pointermove", 12, 70);
    await nextFrame();
    expect(container.querySelector('[data-path="__yz-drop-slot__"]')).toBeTruthy();
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    expect(container.querySelector('[data-path="__yz-drop-slot__"]')).toBeNull();
    expect(container.querySelector('[data-path="a.md"]')).toBeTruthy();
    expect(reorders).toEqual([]);
  });

  it("没越过 4px 阈值 = 普通点击:不进入拖拽,click 照常打开文档", () => {
    mockLayout();
    const opened: string[] = [];
    renderDocTree({ onOpenDoc: (p) => opened.push(p) });
    const rowA = container.querySelector('[data-path="a.md"]')!;

    firePointer(rowA, "pointerdown", 10, 10);
    firePointer(window, "pointermove", 11, 11);
    firePointer(window, "pointerup", 11, 11);
    expect(container.querySelector('[data-path="__yz-drop-slot__"]')).toBeNull();
    expect(document.body.classList.contains("yz-pointer-dragging")).toBe(false);
    // 回归:按下就捕获会把 click 重定向到 nav,文件夹 / 文档全都点不开
    expect(Element.prototype.setPointerCapture).not.toHaveBeenCalled();
    fireClick(rowA);
    expect(opened).toEqual(["a.md"]);
  });
});
