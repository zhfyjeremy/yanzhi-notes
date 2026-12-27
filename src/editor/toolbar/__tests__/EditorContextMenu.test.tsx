import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createElement } from "react";
import { Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { EditorContextMenu } from "../EditorContextMenu";
import type { AiSession } from "@/ai/useAiSession";

/**
 * 回归:正文右键的嵌套子菜单既要在叶子项 click/select 前保持可点,
 * 也要在鼠标/焦点移到下一个菜单项时正常关闭。
 */
describe("EditorContextMenu 三级菜单", () => {
  const roots: Root[] = [];
  const editors: Editor[] = [];
  let originalElementFromPoint: Document["elementFromPoint"];
  let originalGetClientRects: Range["getClientRects"];
  let container: HTMLDivElement;
  let editorHost: HTMLDivElement;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    originalElementFromPoint = document.elementFromPoint;
    originalGetClientRects = Range.prototype.getClientRects;
    Range.prototype.getClientRects = () => [new DOMRect(0, 0, 100, 20)] as unknown as DOMRectList;
    // jsdom 没有布局;右键落点交给 posAtCoords stub。
    document.elementFromPoint = () => null;
    container = document.createElement("div");
    editorHost = document.createElement("div");
    document.body.append(editorHost);
    document.body.append(container);
  });

  afterEach(() => {
    for (const root of roots) act(() => root.unmount());
    roots.length = 0;
    for (const editor of editors) editor.destroy();
    editors.length = 0;
    document.elementFromPoint = originalElementFromPoint;
    Range.prototype.getClientRects = originalGetClientRects;
    container.remove();
    editorHost.remove();
  });

  function findTrigger(label: string, scope: ParentNode = document): HTMLElement | undefined {
    return [...scope.querySelectorAll<HTMLElement>('[data-slot="context-menu-sub-trigger"]')].find(
      (el) => el.textContent?.includes(label),
    );
  }

  function findItem(label: string, scope: ParentNode = document): HTMLElement | undefined {
    return [...scope.querySelectorAll<HTMLElement>('[data-slot="context-menu-item"]')].find(
      (el) => el.textContent?.trim() === label,
    );
  }

  it("AI 三级选项点击后根菜单关闭,并按锁定选区触发动作", async () => {
    const editor = new Editor({
      element: editorHost,
      extensions: [StarterKit],
      content: "hello world",
    });
    editors.push(editor);
    editor.commands.setTextSelection({ from: 1, to: 6 });
    editor.view.posAtCoords = () => ({ pos: 3, inside: 0 });

    const calls: Array<{ id: string; option: string | undefined; from: number; to: number }> = [];
    const aiSession = {
      run: (
        _editor: Editor,
        id: string,
        option?: string,
        range?: { from: number; to: number },
      ) => {
        calls.push({ id, option, from: range?.from ?? -1, to: range?.to ?? -1 });
      },
    } as unknown as AiSession;

    const root = createRoot(container);
    roots.push(root);
    await act(async () => {
      root.render(
        createElement(EditorContextMenu, {
          editor,
          aiSession,
          aiReady: true,
          children: createElement("div", { "data-testid": "editor-surface" }),
        }),
      );
      await Promise.resolve();
    });

    await act(async () => {
      container
        .querySelector<HTMLElement>('[data-testid="editor-surface"]')!
        .dispatchEvent(
          new MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            button: 2,
            clientX: 10,
            clientY: 10,
          }),
        );
      await Promise.resolve();
    });

    await act(async () => {
      findTrigger("AI 助手")!.click();
      await Promise.resolve();
    });
    await act(async () => {
      findTrigger("语气")!.click();
      await Promise.resolve();
    });
    const optionItem = findItem("正式")!;
    await act(async () => {
      optionItem.dispatchEvent(new MouseEvent("pointermove", { bubbles: true }));
      await Promise.resolve();
    });
    // 真实浏览器里,ProseMirror 编辑器会在子菜单项 click/select 前重新拿回焦点。
    // 这个 focusOutside 若被 Radix 放行,三级 SubContent 会先卸载,叶子项永远收不到点击。
    await act(async () => {
      editor.view.dom.focus();
      await Promise.resolve();
    });
    await act(async () => {
      optionItem.click();
      await Promise.resolve();
    });

    expect(calls).toEqual([{ id: "tone", option: "正式", from: 1, to: 6 }]);
    // 给 Presence 的 closed 动画一拍时间;jsdom 没有真实动画时立即卸载。
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    expect(document.querySelector("[data-radix-menu-content]")).toBeNull();
  });

  it("焦点移到下一个顶级菜单项后,已打开的二级菜单关闭", async () => {
    const editor = new Editor({
      element: editorHost,
      extensions: [StarterKit],
      content: "hello world",
    });
    editors.push(editor);
    editor.commands.setTextSelection({ from: 1, to: 6 });
    editor.view.posAtCoords = () => ({ pos: 3, inside: 0 });

    const root = createRoot(container);
    roots.push(root);
    await act(async () => {
      root.render(
        createElement(EditorContextMenu, {
          editor,
          aiSession: {} as AiSession,
          aiReady: true,
          children: createElement("div", { "data-testid": "editor-surface" }),
        }),
      );
      await Promise.resolve();
    });

    await act(async () => {
      container
        .querySelector<HTMLElement>('[data-testid="editor-surface"]')!
        .dispatchEvent(
          new MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            button: 2,
            clientX: 10,
            clientY: 10,
          }),
        );
      await Promise.resolve();
    });

    await act(async () => {
      findTrigger("AI 助手")!.click();
      await Promise.resolve();
    });
    expect(findTrigger("语气")).toBeDefined();

    await act(async () => {
      findTrigger("插入")!.focus();
      await Promise.resolve();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 180));
    });

    expect(findTrigger("语气")).toBeUndefined();
    expect(findTrigger("插入")).toBeDefined();
  });

  it("右键「粘贴」保留剪贴板 HTML 格式", async () => {
    const editor = new Editor({
      element: editorHost,
      extensions: [StarterKit],
      content: "<p>hello</p>",
    });
    editors.push(editor);
    editor.commands.setTextSelection({ from: 6, to: 6 });
    editor.view.posAtCoords = () => ({ pos: 6, inside: 0 });

    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        read: async () => [
          {
            types: ["text/html", "text/plain"],
            getType: async (type: string) =>
              new Blob(
                [type === "text/html" ? "<p><strong>加粗</strong> <em>斜体</em></p>" : "加粗 斜体"],
                { type },
              ),
          },
        ],
        readText: async () => "加粗 斜体",
      },
    });

    try {
      const root = createRoot(container);
      roots.push(root);
      await act(async () => {
        root.render(
          createElement(EditorContextMenu, {
            editor,
            aiReady: false,
            children: createElement("div", { "data-testid": "editor-surface" }),
          }),
        );
        await Promise.resolve();
      });

      await act(async () => {
        container
          .querySelector<HTMLElement>('[data-testid="editor-surface"]')!
          .dispatchEvent(
            new MouseEvent("contextmenu", {
              bubbles: true,
              cancelable: true,
              button: 2,
              clientX: 10,
              clientY: 10,
            }),
          );
        await Promise.resolve();
      });

      await act(async () => {
        findItem("粘贴")!.click();
        await new Promise((resolve) => setTimeout(resolve, 20));
      });

      expect(editor.getHTML()).toContain("<strong>加粗</strong>");
      expect(editor.getHTML()).toContain("<em>斜体</em>");
    } finally {
      if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
      else delete (navigator as unknown as { clipboard?: unknown }).clipboard;
    }
  });
});
