import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createElement } from "react";
import type { Editor } from "@tiptap/react";
import { YanzhiEditor } from "../YanzhiEditor";

/** 首次挂载恢复 meta 位置;换文期展示 loading,避免大文档解析时界面像卡死。 */
describe("YanzhiEditor 文档装载", () => {
  const roots: Root[] = [];
  let readyEditor: Editor | null = null;
  let contentReady: string[] = [];

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    Element.prototype.scrollIntoView = () => undefined;
    Range.prototype.getClientRects = () => [new DOMRect(0, 0, 100, 20)] as unknown as DOMRectList;
    vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    readyEditor = null;
    contentReady = [];
  });

  afterEach(() => {
    while (roots.length) {
      act(() => roots.pop()!.unmount());
    }
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  function renderInitial() {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    act(() =>
      root.render(
        createElement(YanzhiEditor, {
          markdown: "# 标题\n\n正文",
          contentPath: "notes/a.md",
          getRestoreCursor: () => ({ pos: 6, scrollTop: 321 }),
          onReady: (editor: Editor) => {
            readyEditor = editor;
          },
          onContentReady: (path: string) => contentReady.push(path),
        }),
      ),
    );
    return { container, root };
  }

  it("切换大文档时先显示 loading,解析完成后关闭", async () => {
    const { container, root } = renderInitial();
    act(() =>
      root.render(
        createElement(YanzhiEditor, {
          markdown: `# 第二篇\n\n${"内容较多".repeat(6000)}`,
          contentPath: "notes/b.md",
          contentEpoch: 1,
          onReady: (editor: Editor) => {
            readyEditor = editor;
          },
          onContentReady: (path: string) => contentReady.push(path),
        }),
      ),
    );
    expect(container.querySelector('[role="status"][aria-label="正在打开文档"]')).not.toBeNull();

    await act(async () => {
      for (let i = 0; i < 20; i++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
    });
    expect(container.querySelector('[role="status"][aria-label="正在打开文档"]')).toBeNull();
    expect(readyEditor?.state.doc.textContent).toContain("第二篇");
    expect(contentReady).toContain("notes/b.md");
  });

  it("空文档不显示 loading,也不等待滚动恢复", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    act(() =>
      root.render(
        createElement(YanzhiEditor, {
          markdown: "",
          contentPath: "notes/empty.md",
          getRestoreCursor: () => ({ pos: 6, scrollTop: 321 }),
          onContentReady: (path: string) => contentReady.push(path),
        }),
      ),
    );
    expect(container.querySelector('[role="status"][aria-label="正在打开文档"]')).toBeNull();
    expect(contentReady).toEqual(["notes/empty.md"]);
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(container.querySelector('[role="status"][aria-label="正在打开文档"]')).toBeNull();
  });

  it("同文档外部刷新原地替换,不藏正文、不闪 loading、不重置滚动", async () => {
    const { container, root } = renderInitial();
    await act(async () => {
      for (let i = 0; i < 20; i++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
    });
    const surface = container.querySelector<HTMLElement>("[data-code-theme]")!;
    const scroll = container.querySelector<HTMLElement>('[data-editor-scroll="true"]')!;
    scroll.scrollTop = 120;

    act(() =>
      root.render(
        createElement(YanzhiEditor, {
          markdown: "# 新标题\n\n正文",
          contentPath: "notes/a.md",
          onReady: (editor: Editor) => {
            readyEditor = editor;
          },
          onContentReady: (path: string) => contentReady.push(path),
        }),
      ),
    );
    // 换文才做的「藏正文 + loading」在外部刷新时都不该出现
    expect(container.querySelector('[role="status"][aria-label="正在打开文档"]')).toBeNull();
    expect(surface.style.visibility).toBe("");

    await act(async () => {
      for (let i = 0; i < 5; i++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
    });
    expect(readyEditor?.state.doc.textContent).toContain("新标题");
    expect(surface.style.visibility).toBe("");
    expect(scroll.scrollTop).toBe(120);
  });

  it("首篇挂载时恢复保存的选区与滚动位置", async () => {
    const { container } = renderInitial();

    expect(readyEditor).not.toBeNull();
    await act(async () => {
      for (let i = 0; i < 20; i++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
    });

    const scroll = container.querySelector<HTMLElement>('[data-editor-scroll="true"]');
    expect(scroll?.scrollTop).toBe(321);
    expect(readyEditor?.state.selection.from).toBeGreaterThan(1);
    expect(contentReady).toEqual(["notes/a.md"]);

    act(() => {
      scroll!.dispatchEvent(new WheelEvent("wheel", { bubbles: true }));
      scroll!.scrollTop = 77;
    });
    await act(async () => {
      for (let i = 0; i < 3; i++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
    });
    expect(scroll?.scrollTop).toBe(77);
  });

  it("160ms 内完成的外部读盘不显示 loading 遮罩,避免一闪而过", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    const renderWith = (contentReading: boolean) => (
      <YanzhiEditor
        markdown={"普通短文档内容"}
        contentPath="notes/fast.md"
        contentReading={contentReading}
      />
    );
    act(() => {
      root.render(renderWith(false));
    });
    act(() => {
      root.render(renderWith(true));
    });
    expect(container.querySelector('[role="status"][aria-label="正在打开文档"]')).toBeNull();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
    act(() => {
      root.render(renderWith(false));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 220));
    });
    expect(container.querySelector('[role="status"][aria-label="正在打开文档"]')).toBeNull();
  });

  it("慢速读盘超过延迟才亮纸面遮罩,亮起后至少停留再平滑淡出卸载", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    const renderWith = (contentReading: boolean) => (
      <YanzhiEditor
        markdown={"普通短文档内容"}
        contentPath="notes/slow.md"
        contentReading={contentReading}
      />
    );
    act(() => {
      root.render(renderWith(true));
    });
    expect(container.querySelector('[role="status"][aria-label="正在打开文档"]')).toBeNull();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 210));
    });
    expect(container.querySelector('[role="status"][aria-label="正在打开文档"]')).not.toBeNull();

    // 遮罩刚亮 50ms 就读完了:最短停留保护让它继续亮着,避免「刚亮就灭」闪断
    act(() => {
      root.render(renderWith(false));
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
    expect(container.querySelector('[role="status"][aria-label="正在打开文档"]')).not.toBeNull();

    // 到 400ms 左右满最短停留:立即摘掉 role=status 进入 210ms 淡出,淡出结束后彻底卸载
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 180));
    });
    expect(container.querySelector('[role="status"][aria-label="正在打开文档"]')).toBeNull();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 260));
    });
    expect(container.querySelector(".yz-loading-veil")).toBeNull();
  });

  it("普通/缓存小文档带非顶部恢复点切换时不显示骨架屏,一帧换入后滚动已就位", async () => {
    const { container, root } = renderInitial();
    await act(async () => {
      for (let i = 0; i < 10; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    const scroll = container.querySelector<HTMLElement>('[data-editor-scroll="true"]')!;

    act(() =>
      root.render(
        createElement(YanzhiEditor, {
          markdown: "# 缓存的第二篇\n\n直接内容",
          contentPath: "notes/cached-b.md",
          contentEpoch: 1,
          getRestoreCursor: () => ({ pos: 4, scrollTop: 240 }),
          onReady: (editor: Editor) => {
            readyEditor = editor;
          },
          onContentReady: (path: string) => contentReady.push(path),
        }),
      ),
    );
    expect(container.querySelector('[role="status"][aria-label="正在打开文档"]')).toBeNull();

    await act(async () => {
      for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(readyEditor?.state.doc.textContent).toContain("缓存的第二篇");
    expect(scroll.scrollTop).toBe(240);
    expect(container.querySelector('[role="status"][aria-label="正在打开文档"]')).toBeNull();
    expect(contentReady).toContain("notes/cached-b.md");
  });
});
