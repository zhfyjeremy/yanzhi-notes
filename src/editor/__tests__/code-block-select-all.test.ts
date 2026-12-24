import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { baseExtensions } from "../extensions";

function makeEditor(content: string): Editor {
  return new Editor({ extensions: baseExtensions, content });
}

/** commands.keyboardShortcut 只回放事务 steps,选区型命令不会落 state;这里走真实 keydown 路径 */
function pressModA(editor: Editor): boolean {
  const isMac = /Mac|iP(hone|[oa]d)/.test(navigator.platform);
  const event = new KeyboardEvent("keydown", {
    key: "a",
    metaKey: isMac,
    ctrlKey: !isMac,
    bubbles: true,
    cancelable: true,
  });
  return Boolean(
    editor.view.someProp("handleKeyDown", (handler) => handler(editor.view, event)),
  );
}

describe("代码块内 Cmd/Ctrl+A", () => {
  const editors: Editor[] = [];
  function track(editor: Editor): Editor {
    editors.push(editor);
    return editor;
  }

  afterEach(() => {
    editors.forEach((editor) => editor.destroy());
    editors.length = 0;
  });

  it("只选中光标所在代码块的内容", () => {
    const editor = track(
      makeEditor("<p>before</p><pre><code>alpha\nbeta</code></pre><p>after</p>"),
    );
    let codePos = -1;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === "codeBlock") {
        codePos = pos;
        return false;
      }
      return true;
    });
    expect(codePos).toBeGreaterThanOrEqual(0);

    editor.commands.setTextSelection(codePos + 2);
    expect(pressModA(editor)).toBe(true);
    const { selection } = editor.state;
    expect(selection.from).toBe(codePos + 1);
    expect(selection.to).toBe(codePos + 1 + "alpha\nbeta".length);
    expect(editor.state.doc.textBetween(selection.from, selection.to, "\n")).toBe(
      "alpha\nbeta",
    );
  });

  it("keeps an empty code block scoped instead of selecting the document", () => {
    const editor = track(makeEditor("<p>before</p><pre><code></code></pre>"));
    let codePos = -1;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === "codeBlock") {
        codePos = pos;
        return false;
      }
      return true;
    });

    editor.commands.setTextSelection(codePos + 1);
    expect(pressModA(editor)).toBe(true);
    expect(editor.state.selection.from).toBe(codePos + 1);
    expect(editor.state.selection.to).toBe(codePos + 1);
  });

  it("光标在段落时保持全文档选中", () => {
    const editor = track(makeEditor("<p>before</p><pre><code>code</code></pre>"));
    editor.commands.setTextSelection(2);
    expect(pressModA(editor)).toBe(true);
    expect(editor.state.selection.from).toBe(0);
    expect(editor.state.selection.to).toBe(editor.state.doc.content.size);
  });
});
