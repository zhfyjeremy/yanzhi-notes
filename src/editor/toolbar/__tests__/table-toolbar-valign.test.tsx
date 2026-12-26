import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createElement } from "react";
import { Editor } from "@tiptap/react";
import { TextSelection } from "@tiptap/pm/state";
import { CellSelection } from "@tiptap/pm/tables";
import { baseExtensions } from "../../extensions";
import { mdToHtml } from "../../markdown/md-instance";
import { TableToolbar } from "../TableToolbar";

const TABLE_MD = `| 甲 | 乙 | 丙 |
| --- | --- | --- |
| a | b | c |
| d | e | f |
`;

describe("TableToolbar 垂直对齐", () => {
  const roots: Root[] = [];
  const editors: Editor[] = [];
  let container: HTMLDivElement;
  let editorHost: HTMLDivElement;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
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
    container.remove();
    editorHost.remove();
  });

  it("光标在第二列时,选择垂直居中只作用于第二列", async () => {
    const editor = new Editor({
      element: editorHost,
      extensions: baseExtensions,
      content: mdToHtml(TABLE_MD),
    });
    editors.push(editor);

    // 光标放进表体第一行第二列(b)
    const cellPositions: number[] = [];
    editor.state.doc.descendants((node, pos) => {
      if (node.type.spec.tableRole === "cell" || node.type.spec.tableRole === "header_cell") {
        cellPositions.push(pos);
      }
    });
    const target = cellPositions[4]; // 表头 3 格后:表体第 1 行第 2 列
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.near(editor.state.doc.resolve(target + 2))),
    );
    const selectionBefore = editor.state.selection.from;
    const cellBefore = editor.view.dom.querySelectorAll("tr")[1].children[1];

    const root = createRoot(container);
    roots.push(root);
    await act(async () => {
      root.render(createElement(TableToolbar, { editor }));
      await Promise.resolve();
    });

    const trigger = container.querySelector<HTMLElement>('button[aria-label="垂直对齐"]');
    expect(trigger).not.toBeNull();
    await act(async () => {
      trigger!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
      await Promise.resolve();
    });

    expect(editor.view.hasFocus()).toBe(false);
    const items = [...document.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-radio-item"]')];
    const middle = items.find((el) => el.textContent?.includes("垂直居中"));
    expect(middle, "未找到垂直居中菜单项").toBeTruthy();
    await act(async () => {
      middle!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
      middle!.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0 }));
      middle!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
    });

    const tablePos = editor.state.doc.firstChild ? 0 : -1;
    const table = editor.state.doc.nodeAt(tablePos)!;
    const col0 = table.child(0).child(0).attrs.vAlign;
    const col1 = table.child(0).child(1).attrs.vAlign;
    const col2 = table.child(0).child(2).attrs.vAlign;
    expect({ col0, col1, col2 }).toEqual({ col0: null, col1: "middle", col2: null });
    // 光标仍留在原单元格原位置,且单元格 DOM 未被重建
    expect(editor.state.selection.from).toBe(selectionBefore);
    const cellAfter = editor.view.dom.querySelectorAll("tr")[1].children[1];
    expect(cellAfter).toBe(cellBefore);
    expect((cellAfter as HTMLElement).style.verticalAlign).toBe("middle");
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(editor.view.hasFocus()).toBe(true);
    const domSel = window.getSelection();
    const anchorCell = domSel?.anchorNode
      ? (domSel.anchorNode instanceof Element
          ? domSel.anchorNode
          : domSel.anchorNode.parentElement
        )?.closest("td, th")
      : null;
    expect(anchorCell).toBe(editor.view.dom.querySelectorAll("tr")[1].children[1]);
  });

  it("多列选区时,选择底部对齐对全部选中列生效", async () => {
    const editor = new Editor({
      element: editorHost,
      extensions: baseExtensions,
      content: mdToHtml(TABLE_MD),
    });
    editors.push(editor);

    const cellPositions: number[] = [];
    editor.state.doc.descendants((node, pos) => {
      if (node.type.spec.tableRole === "cell" || node.type.spec.tableRole === "header_cell") {
        cellPositions.push(pos);
      }
    });
    // 划选第二列到第三列
    editor.view.dispatch(
      editor.state.tr.setSelection(
        CellSelection.create(editor.state.doc, cellPositions[1], cellPositions[2]),
      ),
    );

    const root = createRoot(container);
    roots.push(root);
    await act(async () => {
      root.render(createElement(TableToolbar, { editor }));
      await Promise.resolve();
    });

    const trigger = container.querySelector<HTMLElement>('button[aria-label="垂直对齐"]');
    expect(trigger).not.toBeNull();
    await act(async () => {
      trigger!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
      await Promise.resolve();
    });

    const items = [...document.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-radio-item"]')];
    const bottom = items.find((el) => el.textContent?.includes("底部对齐"));
    expect(bottom, "未找到底部对齐菜单项").toBeTruthy();
    await act(async () => {
      bottom!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
      bottom!.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0 }));
      bottom!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
    });

    const table = editor.state.doc.nodeAt(0)!;
    for (let r = 0; r < table.childCount; r += 1) {
      const row = table.child(r);
      expect(row.child(0).attrs.vAlign).toBeNull();
      expect(row.child(1).attrs.vAlign).toBe("bottom");
      expect(row.child(2).attrs.vAlign).toBe("bottom");
    }
  });
});
