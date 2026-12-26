import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createElement } from "react";
import { Editor } from "@tiptap/react";
import { TextSelection } from "@tiptap/pm/state";
import { CellSelection } from "@tiptap/pm/tables";
import { baseExtensions } from "../../extensions";
import { mdToHtml } from "../../markdown/md-instance";
import { TableContextMenu } from "../TableContextMenu";
import {
  menuSelectionPluginKey,
  setMenuSelectionHighlight,
} from "../../extensions/menu-selection-highlight";

const TABLE_MD = `| 甲 | 乙 | 丙 |
| --- | --- | --- |
| ab | cd | ef |
| gh | ij | kl |
`;

describe("TableContextMenu 右键保留选区", () => {
  const roots: Root[] = [];
  const editors: Editor[] = [];
  let container: HTMLDivElement;
  let editorHost: HTMLDivElement;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    editorHost = document.createElement("div");
    document.body.append(container);
    // jsdom 没有布局 API;右键路径会调用 elementFromPoint
    document.elementFromPoint = () => null;
  });

  afterEach(() => {
    for (const root of roots) act(() => root.unmount());
    roots.length = 0;
    for (const editor of editors) editor.destroy();
    editors.length = 0;
    container.remove();
  });

  function mount(editor: Editor) {
    const root = createRoot(container);
    roots.push(root);
    act(() => {
      root.render(
        createElement(TableContextMenu, {
          editor,
          children: createElement("div", {
            ref: (el: HTMLDivElement | null) => {
              if (el && !el.contains(editorHost)) el.appendChild(editorHost);
            },
          }),
        }),
      );
    });
    return root;
  }

  function cellPositionsOf(editor: Editor): number[] {
    const positions: number[] = [];
    editor.state.doc.descendants((node, pos) => {
      if (node.type.spec.tableRole === "cell" || node.type.spec.tableRole === "header_cell") {
        positions.push(pos);
      }
    });
    return positions;
  }

  async function rightClick(el: Element) {
    await act(async () => {
      el.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
      await Promise.resolve();
    });
    await act(async () => {
      el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 2 }));
      el.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          button: 2,
          clientX: 0,
          clientY: 0,
        }),
      );
      await Promise.resolve();
    });
  }

  it("选中单元格内文本后右键,选区保留不被收成光标", async () => {
    const editor = new Editor({
      element: editorHost,
      extensions: baseExtensions,
      content: mdToHtml(TABLE_MD),
    });
    editors.push(editor);

    const cellPositions = cellPositionsOf(editor);
    // 表体第一行第一列 "ab" 的单元格(表头 3 格之后)
    const cellPos = cellPositions[3];
    const cellEl = editor.view.nodeDOM(cellPos) as HTMLTableCellElement;
    const textStart = cellPos + 2; // 单元格内段落起点
    const from = textStart;
    const to = textStart + 2;
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to)),
    );
    // jsdom 没有布局,posAtCoords 无法按坐标命中,直接返回选区内位置
    editor.view.posAtCoords = () => ({ pos: from + 1, inside: 0 });
    // 屏蔽表格插件在右键 mousedown 时的坐标定位
    document.elementFromPoint = () => null;

    mount(editor);
    await rightClick(cellEl);

    expect(editor.state.selection.from).toBe(from);
    expect(editor.state.selection.to).toBe(to);
    // 菜单打开期间用同色 decoration 保留选中视觉
    expect(editor.view.dom.querySelector(".yz-menu-selection")).not.toBeNull();

    // 菜单关闭时清除补的高亮,恢复原生选区
    act(() => setMenuSelectionHighlight(editor, null));
    expect(menuSelectionPluginKey.getState(editor.state)?.range).toBeNull();
    expect(editor.view.dom.querySelector(".yz-menu-selection")).toBeNull();
  });

  it("划选多个单元格后右键,CellSelection 保留", async () => {
    const editor = new Editor({
      element: editorHost,
      extensions: baseExtensions,
      content: mdToHtml(TABLE_MD),
    });
    editors.push(editor);

    const cellPositions = cellPositionsOf(editor);
    const anchorCell = cellPositions[1];
    const headCell = cellPositions[2];
    editor.view.dispatch(
      editor.state.tr.setSelection(CellSelection.create(editor.state.doc, anchorCell, headCell)),
    );
    const cellEl = editor.view.nodeDOM(headCell) as HTMLTableCellElement;

    mount(editor);
    await rightClick(cellEl);

    const sel = editor.state.selection;
    expect(sel).toBeInstanceOf(CellSelection);
    expect((sel as CellSelection).$anchorCell.pos).toBe(anchorCell);
    expect((sel as CellSelection).$headCell.pos).toBe(headCell);
  });
});
