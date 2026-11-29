import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createElement } from "react";
import type { Editor } from "@tiptap/react";
import { YanzhiEditor } from "../YanzhiEditor";

const DEBOUNCE_WAIT = 450;

/**
 * 打开文档不得被判成「有修改」。
 * 根因:StarterKit 的 TrailingNode 在首次 focus 事务上 appendTransaction 补尾部空段落,
 * Tiptap 据此 emit update;若不看主事务 docChanged 就回灌 onMarkdownChange,
 * 单文件模式一打开就显示「未保存」、关闭还弹确认。
 */
describe("YanzhiEditor 打开文档不产生假更新", () => {
  const roots: Root[] = [];
  let readyEditor: Editor | null = null;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    Element.prototype.scrollIntoView = () => undefined;
    Range.prototype.getClientRects = () => [new DOMRect(0, 0, 100, 20)] as unknown as DOMRectList;
    vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    readyEditor = null;
  });

  afterEach(() => {
    while (roots.length) act(() => roots.pop()!.unmount());
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  async function mount(markdown: string, onChange: (md: string) => void) {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    act(() =>
      root.render(
        createElement(YanzhiEditor, {
          markdown,
          contentPath: "notes/a.md",
          onReady: (editor: Editor) => {
            readyEditor = editor;
          },
          onMarkdownChange: onChange,
        }),
      ),
    );
    await act(async () => {
      for (let i = 0; i < 20; i++) await new Promise((r) => requestAnimationFrame(r));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, DEBOUNCE_WAIT));
    });
  }

  it("挂载后(focus + TrailingNode 补段)不回灌 onMarkdownChange", async () => {
    const calls: string[] = [];
    await mount("# 标题\n\n正文一段。\n\n- 列表项\n- 列表项 2", (md) => calls.push(md));
    expect(readyEditor).not.toBeNull();
    expect(calls).toEqual([]);
  });

  it("换文(setContent emitUpdate:false + focus)同样不回灌", async () => {
    const calls: string[] = [];
    await mount("# 第一篇\n\n内容", (md) => calls.push(md));
    expect(calls).toEqual([]);
    const root = roots[0];
    act(() =>
      root.render(
        createElement(YanzhiEditor, {
          markdown: "# 第二篇\n\n- 列表\n",
          contentPath: "notes/b.md",
          contentEpoch: 1,
          onMarkdownChange: (md) => calls.push(md),
        }),
      ),
    );
    await act(async () => {
      for (let i = 0; i < 20; i++) await new Promise((r) => requestAnimationFrame(r));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, DEBOUNCE_WAIT));
    });
    expect(readyEditor?.state.doc.textContent).toContain("第二篇");
    expect(calls).toEqual([]);
  });

  it("用户真实编辑(docChanged)照常回灌", async () => {
    const calls: string[] = [];
    await mount("# 标题\n\n正文", (md) => calls.push(md));
    act(() => {
      readyEditor!.commands.insertContentAt(6, "新增");
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, DEBOUNCE_WAIT));
    });
    expect(calls.length).toBe(1);
    expect(calls[0]).toContain("新增");
  });
});
