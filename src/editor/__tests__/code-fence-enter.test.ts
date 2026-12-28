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

/** 回归:敲 ``` 后直接按回车应转成代码块(输入规则只在敲空格/换行字符时生效) */
describe("代码围栏回车归一", () => {
  it("``` 后按回车转成代码块并清空围栏文本", () => {
    const editor = makeEditor("<p>```</p>");
    editor.commands.setTextSelection(4);
    pressEnter(editor);

    // 代码块落在文档末尾时 TrailingNode 会补一个尾部空段落,首块应为空代码块
    const block = editor.state.doc.child(0);
    expect(block.type.name).toBe("codeBlock");
    expect(block.attrs.language).toBeNull();
    expect(block.textContent).toBe("");
    expect(editor.state.selection.$from.parent.type.name).toBe("codeBlock");
    editor.destroy();
  });

  it("```ts 后按回车转成 ts 代码块", () => {
    const editor = makeEditor("<p>```ts</p>");
    editor.commands.setTextSelection(6);
    pressEnter(editor);

    const block = editor.state.doc.child(0);
    expect(block.type.name).toBe("codeBlock");
    expect(block.attrs.language).toBe("ts");
    expect(docToMarkdown(editor.state.doc)).toContain("```ts");
    editor.destroy();
  });

  it("代码块内回车仍换行,不重复触发", () => {
    const editor = makeEditor("<pre><code>const a = 1;</code></pre>");
    // 光标放到代码块文本末尾(后面是 TrailingNode 补的空段落,不是代码块内容)
    editor.commands.setTextSelection(1 + "const a = 1;".length);
    pressEnter(editor);

    expect(editor.state.doc.child(0).type.name).toBe("codeBlock");
    expect(editor.state.doc.child(0).textContent).toBe("const a = 1;\n");
    editor.destroy();
  });
});
