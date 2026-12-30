import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { baseExtensions } from "../../editor/extensions";
import { mdToHtml } from "../../editor/markdown/md-instance";
import { docToMarkdown } from "../../editor/markdown/serialize";
import { applyAiMarkdown } from "../apply";
import { unwrapMarkdownDocumentFence } from "../chat-context";

function makeEditor(html: string): Editor {
  return new Editor({ extensions: baseExtensions, content: html });
}

function selectText(editor: Editor, match: string, startOffset: number, endOffset: number) {
  let pos: number | null = null;
  editor.state.doc.descendants((node, p) => {
    if (pos === null && node.isText && node.text?.includes(match)) {
      pos = p + node.text.indexOf(match) + match.length;
    }
  });
  if (pos === null) throw new Error(`text not found: ${match}`);
  const from = pos - match.length + startOffset;
  const to = pos + endOffset;
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to)));
  return { from, to };
}

describe("applyAiMarkdown", () => {
  it("标题内替换不把 AI 输出的标题语法变成新块", () => {
    const editor = makeEditor(mdToHtml("# 项目说明文档"));
    const range = selectText(editor, "说明", 0, 0);
    applyAiMarkdown(editor, "# 更清晰", "replace", range);
    expect(docToMarkdown(editor.state.doc)).toBe("# 项目更清晰文档\n");
  });

  it("块内局部替换继承原有行内样式", () => {
    const editor = makeEditor(mdToHtml("<strong>Hello world</strong>"));
    const range = selectText(editor, "world", 0, 0);
    applyAiMarkdown(editor, "there", "replace", range);
    expect(docToMarkdown(editor.state.doc)).toBe("**Hello there**\n");
  });

  it("blockApply 允许结构类把标题语法写成新块", () => {
    const editor = makeEditor(mdToHtml("一段需要拆开的长文"));
    const range = selectText(editor, "一段需要拆开的长文", 0, 0);
    applyAiMarkdown(editor, "## 小节\n\n拆开后的正文", "replace", range, {
      blockApply: true,
    });
    expect(docToMarkdown(editor.state.doc)).toContain("## 小节");
    expect(docToMarkdown(editor.state.doc)).toContain("拆开后的正文");
  });

  it("起草回写按标准 Markdown 节点插入,不被整篇围栏变成代码块", () => {
    const editor = makeEditor(mdToHtml(""));
    const draft = unwrapMarkdownDocumentFence(
      "```markdown\n# 项目周报\n\n本周完成：\n\n- 已完成 A\n- 计划 B\n```",
    );
    applyAiMarkdown(editor, draft, "insert", { from: 1, to: 1 }, { blockApply: true });
    const md = docToMarkdown(editor.state.doc);
    expect(md).toContain("# 项目周报");
    expect(md).toContain("- 已完成 A");
    expect(editor.state.doc.firstChild?.type.name).not.toBe("codeBlock");
  });
});
