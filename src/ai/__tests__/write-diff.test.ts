import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { baseExtensions } from "../../editor/extensions";
import { mdToHtml } from "../../editor/markdown/md-instance";
import { docToMarkdown } from "../../editor/markdown/serialize";
import { applyAiMarkdown } from "../apply";
import { diffLines, revertAiWrite, type AiWriteRecord } from "../write-diff";

function makeEditor(md: string): Editor {
  return new Editor({ extensions: baseExtensions, content: mdToHtml(md) });
}

describe("diffLines", () => {
  it("正确区分新增/删除/相同行", () => {
    expect(diffLines("甲\n乙", "甲\n丙\n乙")).toEqual([
      { type: "same", text: "甲" },
      { type: "added", text: "丙" },
      { type: "same", text: "乙" },
    ]);
    expect(diffLines("甲\n乙", "甲")).toEqual([
      { type: "same", text: "甲" },
      { type: "removed", text: "乙" },
    ]);
  });

  it("空白文档起草时全部为新增行", () => {
    expect(diffLines("", "# 周报\n\n本周完成三件事。")).toEqual([
      { type: "added", text: "# 周报" },
      { type: "added", text: "" },
      { type: "added", text: "本周完成三件事。" },
    ]);
  });
});

describe("revertAiWrite", () => {
  it("撤销后再次按同一锚点插入应一次生效,不留空块外壳", () => {
    const editor = makeEditor("");
    const draft = "# 项目周报\n\n本周完成三件事。";
    const range = { from: 1, to: 1 };
    const runInsert = (): AiWriteRecord => {
      const beforeDoc = editor.state.doc;
      editor.chain().focus().setTextSelection(range.from).run();
      applyAiMarkdown(editor, draft, "insert", range, { blockApply: true });
      return {
        mode: "insert",
        beforeText: "",
        afterText: draft,
        beforeDoc,
        afterDoc: editor.state.doc,
      };
    };
    const first = runInsert();
    expect(docToMarkdown(editor.state.doc)).toContain("# 项目周报");
    expect(revertAiWrite(editor, first)).toBe(true);
    expect(docToMarkdown(editor.state.doc).trim()).toBe("");

    const second = runInsert();
    expect(docToMarkdown(editor.state.doc)).toBe("# 项目周报\n\n本周完成三件事。\n");
    expect(revertAiWrite(editor, second)).toBe(true);
    expect(docToMarkdown(editor.state.doc).trim()).toBe("");
  });

  it("撤销替换后精确回到原文;文档已被改动时拒绝自动回滚", () => {
    const editor = makeEditor("原文");
    const beforeDoc = editor.state.doc;
    const range = { from: 1, to: 3 };
    editor.chain().focus().insertContentAt(range, "<p>改写内容</p>").run();
    const rec: AiWriteRecord = {
      mode: "replace",
      beforeText: "原文",
      afterText: "改写内容",
      beforeDoc,
      afterDoc: editor.state.doc,
    };
    expect(docToMarkdown(editor.state.doc)).toBe("改写内容\n");
    expect(revertAiWrite(editor, rec)).toBe(true);
    expect(docToMarkdown(editor.state.doc)).toBe("原文\n");

    // 写入后又改过正文 -> 不再自动回滚,避免覆盖用户编辑
    editor.chain().focus().insertContentAt(range, "<p>AI 草稿</p>").run();
    editor.view.dispatch(editor.state.tr.insertText("（用户补充）", 2));
    expect(revertAiWrite(editor, rec)).toBe(false);
    expect(docToMarkdown(editor.state.doc)).toContain("（用户补充）");
  });
});
