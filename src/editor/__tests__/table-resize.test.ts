import { describe, expect, it, vi } from "vitest";
import { Editor } from "@tiptap/core";
import { TableMap } from "@tiptap/pm/tables";
import { baseExtensions } from "../extensions";
import { mdToHtml } from "../markdown/md-instance";
import { docToMarkdown } from "../markdown/serialize";
import {
  TABLE_HEIGHTS_META,
  TABLE_VALIGNS_META,
  TABLE_WIDTHS_META,
  applySavedTableHeights,
  applySavedTableVAligns,
  applySavedTableWidths,
  resetTableColumnWidths,
  resizeColumnWidths,
  setColumnVAlignAt,
  tableKeyAt,
  type TableHeightsChange,
  type TableVAlignsChange,
  type TableWidthsChange,
} from "../extensions/table-resize";

const TABLE_MD = `| 甲 | 乙 | 丙 |
| --- | --- | --- |
| a | b | c |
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

describe("表格列宽拖拽", () => {
  it("拖拽只影响目标列与相邻列,其它已调好的列保持不变", () => {
    // 拖中间列:只与右邻互补,第一列不动
    const middle = resizeColumnWidths([300, 300, 300], 1, 400, 48);
    expect(middle).toEqual([300, 400, 200]);

    // 拖窄末列:只与左邻互补,第一列不动
    const narrow = resizeColumnWidths([300, 300, 300], 2, 200, 48);
    expect(narrow).toEqual([300, 400, 200]);
    expect(narrow.reduce((a, b) => a + b, 0)).toBeCloseTo(900);

    // 拖宽末列到超出容器:夹到左邻最小宽,总宽不变、不产生横向溢出
    const wide = resizeColumnWidths([300, 300, 300], 2, 5000, 48);
    expect(wide).toEqual([300, 48, 552]);
    expect(wide.reduce((a, b) => a + b, 0)).toBeCloseTo(900);

    // 单列表格无法改变总宽
    expect(resizeColumnWidths([600], 0, 100, 48)).toEqual([600]);
  });

  it("列宽按百分比渲染,表格始终 100% 占满容器", () => {
    const editor = makeEditor();
    try {
      const tableEl = editor.view.dom.querySelector<HTMLTableElement>("table")!;
      const cols = [...tableEl.querySelectorAll<HTMLTableColElement>("colgroup > col")];
      expect(cols.map((c) => c.style.width)).toEqual(["33.3333%", "33.3333%", "33.3333%"]);
      expect(tableEl.style.width).toBe("100%");

      // 模拟拖拽写回 colwidth 后的重渲染
      const tablePos = findTablePos(editor);
      const table = editor.state.doc.nodeAt(tablePos)!;
      const row = table.firstChild!;
      const tr = editor.state.tr;
      const widths = [100, 200, 100];
      let pos = tablePos + 2;
      row.forEach((cell, _offset, i) => {
        tr.setNodeMarkup(pos, null, { ...cell.attrs, colwidth: [widths[i]] });
        pos += cell.nodeSize;
      });
      editor.view.dispatch(tr);
      expect(editor.state.doc.nodeAt(tablePos)!.firstChild!.child(0).attrs.colwidth).toEqual([100]);

      const freshTable = editor.view.dom.querySelector<HTMLTableElement>("table")!;
      const nextCols = [...freshTable.querySelectorAll<HTMLTableColElement>("colgroup > col")];
      expect(nextCols.map((c) => c.style.width)).toEqual(["25%", "50%", "25%"]);
      expect(freshTable.style.width).toBe("100%");
    } finally {
      editor.destroy();
    }
  });

  it("拖拽最后一列:预览与提交都按比例归一,不留白不溢出", () => {
    const editor = makeEditor();
    try {
      const tablePos = findTablePos(editor);
      const tableNode = editor.state.doc.nodeAt(tablePos)!;
      const map = TableMap.get(tableNode);
      const lastCellPos = tablePos + 1 + map.map[map.width - 1];
      const cells = [...editor.view.dom.querySelectorAll<HTMLElement>("tr:first-child > *")];
      expect(cells).toHaveLength(3);

      const rect = (left: number, right: number) =>
        ({
          left,
          right,
          width: right - left,
          top: 0,
          bottom: 20,
          height: 20,
          x: left,
          y: 0,
          toJSON: () => ({}),
        }) as DOMRect;
      const setWidths = (widths: number[]) => {
        let left = 0;
        widths.forEach((w, i) => {
          vi.spyOn(cells[i], "getBoundingClientRect").mockReturnValue(rect(left, left + w));
          left += w;
        });
      };
      setWidths([300, 300, 300]);
      vi.spyOn(editor.view, "posAtCoords").mockReturnValue({
        pos: lastCellPos + 1,
        inside: -1,
      } as ReturnType<typeof editor.view.posAtCoords>);

      // 悬停到末列右边线 → 出现拖拽手柄
      cells[2].dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 898, clientY: 10 }));
      expect(editor.view.dom.classList.contains("resize-cursor")).toBe(true);

      // 向左拖 200px:末列 300→100,左邻 300→500,第一列保持 300
      cells[2].dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, clientX: 898, clientY: 10, button: 0 }),
      );
      window.dispatchEvent(new MouseEvent("mousemove", { clientX: 698, clientY: 10 }));
      const previewCols = [...editor.view.dom.querySelectorAll<HTMLTableColElement>("colgroup > col")];
      expect(previewCols.map((c) => c.style.width)).toEqual([
        "33.3333%",
        "55.5556%",
        "11.1111%",
      ]);
      window.dispatchEvent(new MouseEvent("mouseup", { clientX: 698, clientY: 10 }));

      const afterNarrow = editor.state.doc.nodeAt(tablePos)!;
      expect(afterNarrow.firstChild!.child(0).attrs.colwidth).toEqual([300]);
      expect(afterNarrow.firstChild!.child(1).attrs.colwidth).toEqual([500]);
      expect(afterNarrow.firstChild!.child(2).attrs.colwidth).toEqual([100]);
      const cols = [...editor.view.dom.querySelectorAll<HTMLTableColElement>("colgroup > col")];
      expect(cols.map((c) => c.style.width)).toEqual([
        "33.3333%",
        "55.5556%",
        "11.1111%",
      ]);
      const tableEl = editor.view.dom.querySelector<HTMLTableElement>("table")!;
      expect(tableEl.style.width).toBe("100%");

      // 向右大幅拖:末列夹到 552(左邻保留最小 48),第一列仍不变,总宽不变
      const cells2 = [...editor.view.dom.querySelectorAll<HTMLElement>("tr:first-child > *")];
      let left2 = 0;
      [300, 500, 100].forEach((w, i) => {
        vi.spyOn(cells2[i], "getBoundingClientRect").mockReturnValue(rect(left2, left2 + w));
        left2 += w;
      });
      cells2[2].dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, clientX: 898, clientY: 10, button: 0 }),
      );
      window.dispatchEvent(new MouseEvent("mousemove", { clientX: 2000, clientY: 10 }));
      window.dispatchEvent(new MouseEvent("mouseup", { clientX: 2000, clientY: 10 }));
      const afterWide = editor.state.doc.nodeAt(tablePos)!;
      expect(afterWide.firstChild!.child(0).attrs.colwidth).toEqual([300]);
      expect(afterWide.firstChild!.child(1).attrs.colwidth).toEqual([48]);
      expect(afterWide.firstChild!.child(2).attrs.colwidth).toEqual([552]);
    } finally {
      editor.destroy();
    }
  });

  it("列宽偏好:按表格 key 恢复,重置后回自适应并发出清除通知", () => {
    const editor = makeEditor();
    try {
      const tablePos = findTablePos(editor);
      const key = tableKeyAt(editor.state.doc, tablePos)!;
      expect(key).toBe("0:甲 | 乙 | 丙");

      const changes: TableWidthsChange[] = [];
      editor.on("transaction", ({ transaction }) => {
        const change = transaction.getMeta(TABLE_WIDTHS_META) as TableWidthsChange | undefined;
        if (change) changes.push(change);
      });

      applySavedTableWidths(editor, { [key]: [100, 200, 300] });
      const restored = editor.state.doc.nodeAt(tablePos)!;
      expect(restored.firstChild!.child(0).attrs.colwidth).toEqual([100]);
      expect(restored.firstChild!.child(1).attrs.colwidth).toEqual([200]);
      expect(restored.firstChild!.child(2).attrs.colwidth).toEqual([300]);
      const cols = [...editor.view.dom.querySelectorAll<HTMLTableColElement>("colgroup > col")];
      expect(cols.map((c) => c.style.width)).toEqual(["16.6667%", "33.3333%", "50%"]);

      // 列数不匹配的旧偏好应忽略,不污染当前表格
      applySavedTableWidths(editor, { [key]: [100, 200] });
      expect(editor.state.doc.nodeAt(tablePos)!.firstChild!.child(2).attrs.colwidth).toEqual([300]);

      resetTableColumnWidths(editor, tablePos);
      const reset = editor.state.doc.nodeAt(tablePos)!;
      expect(reset.firstChild!.child(0).attrs.colwidth).toBeNull();
      expect(reset.firstChild!.child(1).attrs.colwidth).toBeNull();
      expect(reset.firstChild!.child(2).attrs.colwidth).toBeNull();
      const resetCols = [...editor.view.dom.querySelectorAll<HTMLTableColElement>("colgroup > col")];
      expect(resetCols.map((c) => c.style.width)).toEqual(["33.3333%", "33.3333%", "33.3333%"]);
      expect(changes[changes.length - 1]).toEqual({ key, widths: null });
    } finally {
      editor.destroy();
    }
  });

  it("行高偏好:按表格 key 恢复,行数不匹配的旧偏好忽略", () => {
    const editor = makeEditor();
    try {
      const tablePos = findTablePos(editor);
      const key = tableKeyAt(editor.state.doc, tablePos)!;
      applySavedTableHeights(editor, { [key]: [null, 120] });
      const table = editor.state.doc.nodeAt(tablePos)!;
      expect(table.child(0).attrs.height).toBeNull();
      expect(table.child(1).attrs.height).toBe(120);
      const trs = [...editor.view.dom.querySelectorAll<HTMLTableRowElement>("tbody > tr")];
      expect(trs[0].style.height).toBe("");
      expect(trs[1].style.height).toBe("120px");

      // 行数不匹配的旧偏好忽略,不污染当前表格
      applySavedTableHeights(editor, { [key]: [80] });
      expect(editor.state.doc.nodeAt(tablePos)!.child(1).attrs.height).toBe(120);
    } finally {
      editor.destroy();
    }
  });

  it("列垂直对齐:整列写入并通知持久化,top 归一为空,恢复时列数不匹配忽略", () => {
    const editor = makeEditor();
    try {
      const tablePos = findTablePos(editor);
      const key = tableKeyAt(editor.state.doc, tablePos)!;
      const changes: TableVAlignsChange[] = [];
      editor.on("transaction", ({ transaction }) => {
        const change = transaction.getMeta(TABLE_VALIGNS_META) as TableVAlignsChange | undefined;
        if (change) changes.push(change);
      });

      setColumnVAlignAt(editor, tablePos, [1], "middle");
      let table = editor.state.doc.nodeAt(tablePos)!;
      expect(table.child(0).child(0).attrs.vAlign).toBeNull();
      expect(table.child(0).child(1).attrs.vAlign).toBe("middle");
      expect(table.child(1).child(1).attrs.vAlign).toBe("middle");
      expect(changes[changes.length - 1]).toEqual({ key, vAligns: [null, "middle", null] });

      const cellEl = editor.view.dom.querySelectorAll<HTMLTableCellElement>(
        "tr:first-child > *",
      )[1];
      expect(cellEl.style.verticalAlign).toBe("middle");
      expect(docToMarkdown(editor.state.doc)).not.toContain("vertical-align");

      // 顶部对齐:清除该列属性,全部为默认时通知清除
      setColumnVAlignAt(editor, tablePos, [1], "top");
      table = editor.state.doc.nodeAt(tablePos)!;
      expect(table.child(0).child(1).attrs.vAlign).toBeNull();
      expect(changes[changes.length - 1]).toEqual({ key, vAligns: null });

      // 按 key 恢复;列数不匹配的旧偏好忽略
      applySavedTableVAligns(editor, { [key]: [null, null, "bottom"] });
      table = editor.state.doc.nodeAt(tablePos)!;
      expect(table.child(0).child(2).attrs.vAlign).toBe("bottom");
      expect(table.child(1).child(2).attrs.vAlign).toBe("bottom");
      applySavedTableVAligns(editor, { [key]: ["middle", null] });
      expect(editor.state.doc.nodeAt(tablePos)!.child(0).child(0).attrs.vAlign).toBeNull();
      expect(editor.state.doc.nodeAt(tablePos)!.child(0).child(2).attrs.vAlign).toBe("bottom");
    } finally {
      editor.destroy();
    }
  });

  it("拖拽行底边调整行高,提交写回 height 属性并发出偏好通知", () => {
    const editor = makeEditor();
    try {
      const tablePos = findTablePos(editor);
      const key = tableKeyAt(editor.state.doc, tablePos)!;
      const changes: TableHeightsChange[] = [];
      editor.on("transaction", ({ transaction }) => {
        const change = transaction.getMeta(TABLE_HEIGHTS_META) as TableHeightsChange | undefined;
        if (change) changes.push(change);
      });

      const cell = editor.view.dom.querySelector<HTMLElement>("tbody tr td, tbody tr th")!;
      const rowEl = cell.closest("tr") as HTMLTableRowElement;
      const rect = (bottom: number, height: number) =>
        ({
          left: 0,
          right: 300,
          width: 300,
          top: bottom - height,
          bottom,
          height,
          x: 0,
          y: bottom - height,
          toJSON: () => ({}),
        }) as DOMRect;
      vi.spyOn(cell, "getBoundingClientRect").mockReturnValue(rect(40, 40));
      vi.spyOn(rowEl, "getBoundingClientRect").mockReturnValue(rect(40, 40));

      // 悬停到行底边 → 出现行高拖拽手柄
      cell.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 150, clientY: 37 }));
      expect(editor.view.dom.classList.contains("row-resize-cursor")).toBe(true);
      expect(rowEl.classList.contains("row-resize-active")).toBe(true);

      cell.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, clientX: 150, clientY: 37, button: 0 }),
      );
      window.dispatchEvent(new MouseEvent("mousemove", { clientX: 150, clientY: 77 }));
      // 拖动过程中实时预览,尚未提交到文档
      expect(rowEl.style.height).toBe("80px");
      expect(editor.state.doc.nodeAt(tablePos)!.child(0).attrs.height).toBeNull();
      window.dispatchEvent(new MouseEvent("mouseup", { clientX: 150, clientY: 77 }));

      const table = editor.state.doc.nodeAt(tablePos)!;
      expect(table.child(0).attrs.height).toBe(80);
      expect(table.child(1).attrs.height).toBeNull();
      expect(rowEl.style.height).toBe("80px");
      expect(changes[changes.length - 1]).toEqual({ key, heights: [80, null] });
    } finally {
      editor.destroy();
    }
  });
});
