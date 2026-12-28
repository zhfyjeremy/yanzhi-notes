import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { baseExtensions } from "../extensions";
import { docToMarkdown } from "../markdown/serialize";

function pressEnter(editor: Editor): void {
  const event = new KeyboardEvent("keydown", { key: "Enter", cancelable: true });
  editor.view.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
}

function makeEditor(content: string): Editor {
  const editor = new Editor({ extensions: baseExtensions, content });
  editor.commands.focus();
  return editor;
}

/**
 * 回归:先敲两个反引号、回退光标填内容、再把光标移到闭合反引号右侧按回车。
 * 输入规则不会在移动光标/回车时触发，需要在 Enter 时补一次 `…` → 行内代码 的归一。
 */
describe("行内代码回车归一", () => {
  it("光标位于闭合反引号右侧时,回车把 `abc` 转成行内代码并拆出新行", () => {
    const editor = makeEditor("<p>`abc`</p>");
    // 段落起始位置 1,文本 `abc` 长 5,光标放在末尾
    editor.commands.setTextSelection(6);
    pressEnter(editor);

    expect(editor.state.doc.childCount).toBe(2);
    const first = editor.state.doc.child(0);
    expect(first.textContent).toBe("abc");
    expect(first.firstChild?.marks.map((m) => m.type.name)).toEqual(["code"]);
    expect(editor.state.doc.child(1).textContent).toBe("");
    expect(editor.state.doc.child(1).firstChild).toBeNull();
    expect(docToMarkdown(editor.state.doc)).toContain("`abc`");
    editor.destroy();
  });

  it("光标位于行中闭合反引号右侧时,回车先归一当前段再拆行", () => {
    const editor = makeEditor("<p>`abc`后续</p>");
    editor.commands.setTextSelection(6);
    pressEnter(editor);

    expect(editor.state.doc.childCount).toBe(2);
    expect(editor.state.doc.child(0).textContent).toBe("abc");
    expect(editor.state.doc.child(1).textContent).toBe("后续");
    editor.destroy();
  });

  it("普通文本回车不受影响", () => {
    const editor = makeEditor("<p>普通文本</p>");
    editor.commands.setTextSelection(5);
    pressEnter(editor);

    expect(editor.state.doc.childCount).toBe(2);
    expect(editor.state.doc.child(0).textContent).toBe("普通文本");
    editor.destroy();
  });

  it("空反引号 `` 不误转行内代码", () => {
    const editor = makeEditor("<p>``</p>");
    editor.commands.setTextSelection(3);
    pressEnter(editor);

    expect(editor.state.doc.child(0).textContent).toBe("``");
    expect(editor.state.doc.child(0).firstChild?.marks.length ?? 0).toBe(0);
    editor.destroy();
  });
});
