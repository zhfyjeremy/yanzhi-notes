import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Editor } from "@tiptap/react";
import { YanzhiEditor } from "../YanzhiEditor";

/**
 * 点击正文左右外侧留白(正文列 .editor-column 以外的红框区域)也要
 * 按点击高度落到对应行头/行尾;正文内部点击仍走 PM 默认,源码态不聚焦隐藏树。
 */
describe("YanzhiEditor 外侧留白点击聚焦", () => {
  const roots: Root[] = [];
  let readyEditor: Editor | null = null;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    Element.prototype.scrollIntoView = () => undefined;
    Range.prototype.getClientRects = () =>
      [new DOMRect(300, 100, 100, 20)] as unknown as DOMRectList;
    vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    readyEditor = null;
  });

  afterEach(() => {
    while (roots.length) act(() => roots.pop()!.unmount());
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  async function mount() {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    const sourceModeApiRef = createRef<((next: boolean) => void) | null>() as {
      current: ((next: boolean) => void) | null;
    };
    act(() =>
      root.render(
        createElement(YanzhiEditor, {
          markdown: "第一段正文内容\n\n第二段正文内容\n\n第三段正文内容",
          contentPath: "notes/a.md",
          sourceModeApiRef,
          onReady: (editor: Editor) => {
            readyEditor = editor;
          },
        }),
      ),
    );
    await act(async () => {
      for (let i = 0; i < 20; i++) await new Promise((r) => requestAnimationFrame(r));
    });
    const editor = readyEditor!;
    const domRect = new DOMRect(300, 100, 672, 400);
    vi.spyOn(editor.view.dom, "getBoundingClientRect").mockReturnValue(domRect);
    const scrollEl = container.querySelector<HTMLElement>("[data-editor-scroll='true']")!;
    return { editor, scrollEl, sourceModeApiRef };
  }

  function mousedown(target: Element, clientX: number, clientY: number) {
    const ev = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX,
      clientY,
    });
    act(() => {
      target.dispatchEvent(ev);
    });
    return ev;
  }

  it("点击左侧外侧留白:X 夹到正文左缘、Y 保持原高度,光标落到目标行附近", async () => {
    const { editor, scrollEl } = await mount();
    const posSpy = vi.spyOn(editor.view, "posAtCoords").mockReturnValue({ pos: 5, inside: 1 });

    const ev = mousedown(scrollEl, 40, 180);

    expect(ev.defaultPrevented).toBe(true);
    expect(posSpy).toHaveBeenCalledWith({ left: 301, top: 180 });
    expect(editor.state.selection.from).toBe(5);
    expect(editor.isFocused).toBe(true);
  });

  it("点击右侧外侧留白:X 夹到正文右缘,落到对应行尾位置", async () => {
    const { editor, scrollEl } = await mount();
    const posSpy = vi.spyOn(editor.view, "posAtCoords").mockReturnValue({ pos: 11, inside: 2 });

    const ev = mousedown(scrollEl, 1600, 260);

    expect(ev.defaultPrevented).toBe(true);
    expect(posSpy).toHaveBeenCalledWith({ left: 971, top: 260 });
    expect(editor.state.selection.from).toBe(11);
  });

  it("点击正文 DOM 内部不拦截,交给 ProseMirror 默认处理", async () => {
    const { editor, scrollEl } = await mount();
    const posSpy = vi.spyOn(editor.view, "posAtCoords").mockReturnValue({ pos: 2, inside: 1 });
    const p = editor.view.dom.querySelector("p")!;

    const ev = mousedown(p, 400, 180);

    expect(scrollEl).toBeTruthy();
    expect(ev.defaultPrevented).toBe(false);
    expect(posSpy.mock.calls.some(([c]) => c.left === 301 || c.left === 971)).toBe(false);
  });

  it("点击正文上方留白聚焦文首,不触发坐标命中", async () => {
    const { editor, scrollEl } = await mount();
    const posSpy = vi.spyOn(editor.view, "posAtCoords").mockReturnValue({ pos: 5, inside: 1 });

    mousedown(scrollEl, 40, 60);

    expect(posSpy).not.toHaveBeenCalled();
    expect(editor.state.selection.from).toBe(1);
  });

  it("源码态点击外侧留白不聚焦隐藏的富文本编辑器", async () => {
    const { editor, scrollEl, sourceModeApiRef } = await mount();
    const posSpy = vi.spyOn(editor.view, "posAtCoords").mockReturnValue({ pos: 5, inside: 1 });
    act(() => sourceModeApiRef.current?.(true));
    editor.commands.blur();
    posSpy.mockClear();

    const ev = mousedown(scrollEl, 40, 180);

    expect(ev.defaultPrevented).toBe(false);
    expect(posSpy).not.toHaveBeenCalled();
  });
});
