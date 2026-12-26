import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { baseExtensions } from "../extensions";
import { mdToHtml } from "../markdown/md-instance";
import {
  deleteAxisHighlightKey,
  setDeleteAxisHighlight,
} from "../extensions/delete-axis-highlight";

const TABLE_MD = `| 甲 | 乙 | 丙 |
| --- | --- | --- |
| a | b | c |
| d | e | f |
`;

function makeEditor() {
  return new Editor({ extensions: baseExtensions, content: mdToHtml(TABLE_MD) });
}

function findTablePos(editor: Editor): number {
  let pos = -1;
  editor.state.doc.descendants((node, p) => {
    if (node.type.name === "table") pos = p;
  });
  return pos;
}

function highlightedCells(editor: Editor): string[] {
  return [...editor.view.dom.querySelectorAll<HTMLElement>("th.yz-delete-target, td.yz-delete-target")].map(
    (el) => el.textContent ?? "",
  );
}

describe("删除行/列悬停高亮", () => {
  it("悬停删除行时高亮对应整行,离开清除", () => {
    const editor = makeEditor();
    try {
      const tablePos = findTablePos(editor);
      setDeleteAxisHighlight(editor, { tablePos, axis: "row", index: 1 });
      expect(highlightedCells(editor)).toEqual(["a", "b", "c"]);

      setDeleteAxisHighlight(editor, null);
      expect(highlightedCells(editor)).toEqual([]);
    } finally {
      editor.destroy();
    }
  });

  it("悬停删除列时高亮对应整列(含表头)", () => {
    const editor = makeEditor();
    try {
      const tablePos = findTablePos(editor);
      setDeleteAxisHighlight(editor, { tablePos, axis: "column", index: 1 });
      expect(highlightedCells(editor)).toEqual(["乙", "b", "e"]);

      // 切到另一列时旧高亮不残留
      setDeleteAxisHighlight(editor, { tablePos, axis: "column", index: 2 });
      expect(highlightedCells(editor)).toEqual(["丙", "c", "f"]);
    } finally {
      editor.destroy();
    }
  });

  it("悬停删除表格时高亮整张表所有单元格", () => {
    const editor = makeEditor();
    try {
      const tablePos = findTablePos(editor);
      setDeleteAxisHighlight(editor, { tablePos, axis: "table", index: 0 });
      expect(highlightedCells(editor)).toEqual(["甲", "乙", "丙", "a", "b", "c", "d", "e", "f"]);

      setDeleteAxisHighlight(editor, null);
      expect(highlightedCells(editor)).toEqual([]);
    } finally {
      editor.destroy();
    }
  });

  it("越界下标或非表格位置不产生高亮", () => {
    const editor = makeEditor();
    try {
      const tablePos = findTablePos(editor);
      setDeleteAxisHighlight(editor, { tablePos, axis: "row", index: 9 });
      expect(deleteAxisHighlightKey.getState(editor.state)?.decorations).toBeDefined();
      expect(highlightedCells(editor)).toEqual([]);

      setDeleteAxisHighlight(editor, { tablePos: 999, axis: "column", index: 0 });
      expect(highlightedCells(editor)).toEqual([]);
    } finally {
      editor.destroy();
    }
  });
});
