import { afterEach, describe, expect, it, vi } from "vitest";
import { Editor } from "@tiptap/core";
import { baseExtensions } from "../extensions";
import { TabIndent } from "../extensions/tab-indent";
import { codeHighlightKey } from "../extensions/code-highlight";
import { mdToHtml } from "../markdown/md-instance";

/**
 * 代码块内 Tab/输入只重分词「被改动的那个代码块」,
 * 未改动的其它代码块走 PM 不可变节点引用缓存,不再每次整篇 Shiki 重分词。
 */
describe("代码高亮增量缓存与多行缩进", () => {
  const editors: Editor[] = [];
  const containers: HTMLElement[] = [];

  afterEach(() => {
    while (editors.length) editors.pop()!.destroy();
    while (containers.length) containers.pop()!.remove();
    vi.restoreAllMocks();
  });

  function mount(markdown: string): Editor {
    const host = document.createElement("div");
    document.body.append(host);
    containers.push(host);
    const editor = new Editor({
      element: host,
      extensions: [...baseExtensions, TabIndent],
      content: mdToHtml(markdown),
    });
    editors.push(editor);
    return editor;
  }

  it("在第一个代码块按 Tab 只对改动块分词,未改动代码块不重复分词且高亮保留", async () => {
    const editor = mount("```js\nconst a = 1;\nlet a2 = 2;\n```\n\n```js\nconst b = 1;\nlet b2 = 3;\n```");

    let hl = codeHighlightKey.getState(editor.state)?.highlighter;
    for (let i = 0; i < 120 && !hl; i++) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      hl = codeHighlightKey.getState(editor.state)?.highlighter;
    }
    expect(hl, "Shiki 高亮器应在测试环境就绪").toBeTruthy();

    // 等语言分包到位并完成装饰构建
    let initialDecos = codeHighlightKey.getState(editor.state)!.decos.find();
    for (let i = 0; i < 80 && initialDecos.length < 4; i++) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      initialDecos = codeHighlightKey.getState(editor.state)!.decos.find();
    }
    expect(initialDecos.length).toBeGreaterThan(0);

    const blocks: { pos: number; size: number; text: string }[] = [];
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === "codeBlock") blocks.push({ pos, size: node.nodeSize, text: node.textContent });
      return true;
    });
    expect(blocks.length).toBe(2);

    const spy = vi.spyOn(hl!, "codeToTokensBase");
    // 光标放在第一个代码块末尾,按 Tab
    editor.commands.setTextSelection(blocks[0]!.pos + blocks[0]!.size - 1);
    const event = new KeyboardEvent("keydown", {
      key: "Tab",
      code: "Tab",
      bubbles: true,
      cancelable: true,
    });
    editor.view.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    // 只有被改动的第一个代码块重新分词一次;第二个代码块命中缓存
    expect(spy.mock.calls.length).toBe(1);

    // 第二个代码块的高亮装饰仍在正确位置,且首块代码文本已缩进
    const nextBlocks: number[] = [];
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === "codeBlock") nextBlocks.push(pos);
      return true;
    });
    const secondPos = nextBlocks[1]!;
    const decosNow = codeHighlightKey.getState(editor.state)!.decos;
    expect(decosNow.find(secondPos + 1, secondPos + 60).length).toBeGreaterThan(0);
    expect(editor.state.doc.textContent).toContain("let a2 = 2;    ");
  }, 20_000);
});
