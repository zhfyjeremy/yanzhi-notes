import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import type { Editor } from "@tiptap/react";
import { TextSelection } from "@tiptap/pm/state";
import { CellSelection } from "@tiptap/pm/tables";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "../../components/ui/context-menu";
import { copyPlainText } from "../clipboard";
import {
  applyTableStructure,
  cellCaretPosition,
  deleteTableAt,
  getTableContext,
  insertTableAxis,
  setColumnAlignAt,
  tableContextAtPos,
  toStructureAnchor,
  type ColumnAlign,
  type ColumnVAlign,
  type TableStructureAnchor,
} from "../table-utils";
import { setColumnVAlignAt } from "../extensions/table-resize";
import { setMenuSelectionHighlight } from "../extensions/menu-selection-highlight";
import { setDeleteAxisHighlight } from "../extensions/delete-axis-highlight";
import { TableCountInsertRow } from "./TableCountInsertRow";

/**
 * 表格右键菜单:「单元格」复制内容 +「行操作」/「列操作」(数量框插入/删除)+ 对齐 + 删表。
 * 落点按鼠标所在单元格,不按打开前的光标。长表滚到下面时不用再滚回顶部点浮条。
 * 插入行/列与表工具条同款:标签 + 数量框 + 勾选确认。
 * ContextMenuTrigger 包住编辑器区域,但只在 hover 单元格时启用;
 * 非表格右键继续交给 AI 菜单或系统默认菜单。
 */

const ALIGN_ITEMS: { key: Exclude<ColumnAlign, null>; label: string }[] = [
  { key: "left", label: "左对齐" },
  { key: "center", label: "居中" },
  { key: "right", label: "右对齐" },
];

const VALIGN_ITEMS: { key: ColumnVAlign; label: string }[] = [
  { key: "top", label: "顶部对齐" },
  { key: "middle", label: "垂直居中" },
  { key: "bottom", label: "底部对齐" },
];

interface TableContextMenuProps {
  editor: Editor;
  children: ReactNode;
}

type TableMenuContext = {
  anchor: TableStructureAnchor;
  /** 对齐作用列:右键落在多列选区内时取选中列,否则取落点列 */
  colIndexes: number[];
  align: ColumnAlign;
  vAlign: ColumnVAlign;
  /** 右键落点格的纯文本;空格禁用「复制内容」 */
  cellText: string;
};

/** 右键按下瞬间的选区快照:浏览器右键可能先把选区收成光标,菜单里要据此判断是否保留选区 */
type TableSelSnapshot =
  | { kind: "text"; from: number; to: number }
  | {
      kind: "cells";
      tablePos: number;
      rowIndexes: number[];
      colIndexes: number[];
      anchorCell: number;
      headCell: number;
    };

function cellFromEvent(event: { target: EventTarget | null }, root: HTMLElement): HTMLTableCellElement | null {
  const node = event.target;
  const el = node instanceof Element ? node : node instanceof Node ? node.parentElement : null;
  if (!el) return null;
  const cell = el.closest("td, th");
  if (!(cell instanceof HTMLTableCellElement)) return null;
  if (!root.contains(cell)) return null;
  return cell;
}

function cellPlainText(cell: HTMLTableCellElement): string {
  return (cell.innerText || cell.textContent || "").replace(/\u00a0/g, " ").trim();
}

export function TableContextMenu({ editor, children }: TableContextMenuProps) {
  // 受控 open:数量插入确认后要立刻关掉菜单(自定义行不会触发 Radix Item select)。
  // hover 状态先解除 trigger disabled,避免非表格区域出现空菜单。
  const [open, setOpen] = useState(false);
  const [openSeq, setOpenSeq] = useState(0);
  const [overTable, setOverTable] = useState(false);
  const [context, setContext] = useState<TableMenuContext | null>(null);
  const mousedownSelRef = useRef<TableSelSnapshot | null>(null);

  useEffect(() => {
    const dom = editor.view.dom;
    const onDown = (e: globalThis.MouseEvent) => {
      if (e.button !== 2) return;
      const sel = editor.state.selection;
      if (sel instanceof CellSelection) {
        const ctx = getTableContext(editor.state);
        mousedownSelRef.current = ctx
          ? {
              kind: "cells",
              tablePos: ctx.tablePos,
              rowIndexes: ctx.rowIndexes,
              colIndexes: ctx.colIndexes,
              anchorCell: sel.$anchorCell.pos,
              headCell: sel.$headCell.pos,
            }
          : null;
      } else if (sel.from !== sel.to) {
        mousedownSelRef.current = { kind: "text", from: sel.from, to: sel.to };
      } else {
        mousedownSelRef.current = null;
      }
    };
    dom.addEventListener("mousedown", onDown, true);
    return () => dom.removeEventListener("mousedown", onDown, true);
  }, [editor]);

  const prepareContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    const cell = cellFromEvent(event.nativeEvent, editor.view.dom);
    if (!cell) {
      // hover 状态漂移时只阻止 Radix 打开空菜单;trigger 已禁用时保留系统默认菜单。
      if (overTable) event.preventDefault();
      return;
    }

    let docPos: number;
    try {
      docPos = editor.view.posAtDOM(cell, 0);
    } catch {
      event.preventDefault();
      return;
    }
    const tableContext = tableContextAtPos(editor.state, docPos);
    if (!tableContext) {
      event.preventDefault();
      return;
    }

    let hit: { pos: number; inside: number } | null = null;
    try {
      hit = editor.view.posAtCoords({ left: event.clientX, top: event.clientY });
    } catch {
      hit = null;
    }
    const snap = mousedownSelRef.current;
    mousedownSelRef.current = null;
    const selectionCtx = getTableContext(editor.state);

    // 右键落在既有选区内时保留选区(选中样式不消失),否则把光标挪到落点
    let keep: TableSelSnapshot | null = null;
    if (snap?.kind === "text") {
      if (hit?.pos != null && hit.pos >= snap.from && hit.pos <= snap.to) keep = snap;
    } else if (snap?.kind === "cells") {
      if (
        snap.tablePos === tableContext.tablePos &&
        snap.rowIndexes.includes(tableContext.rowIndex) &&
        snap.colIndexes.includes(tableContext.colIndex)
      ) {
        keep = snap;
      }
    } else if (!snap) {
      // 兜底:没有经过右键 mousedown(如合成事件)时按当前选区判断
      const sel = editor.state.selection;
      if (sel instanceof CellSelection) {
        if (
          selectionCtx &&
          selectionCtx.tablePos === tableContext.tablePos &&
          selectionCtx.rowIndexes.includes(tableContext.rowIndex) &&
          selectionCtx.colIndexes.includes(tableContext.colIndex)
        ) {
          keep = {
            kind: "cells",
            tablePos: selectionCtx.tablePos,
            rowIndexes: selectionCtx.rowIndexes,
            colIndexes: selectionCtx.colIndexes,
            anchorCell: sel.$anchorCell.pos,
            headCell: sel.$headCell.pos,
          };
        }
      } else if (
        sel.from !== sel.to &&
        hit?.pos != null &&
        hit.pos >= sel.from &&
        hit.pos <= sel.to
      ) {
        keep = { kind: "text", from: sel.from, to: sel.to };
      }
    }

    // 多列选区里右键:保留选中列,对齐对全部选中列生效;否则只作用落点列
    const colIndexes =
      keep?.kind === "cells"
        ? keep.colIndexes
        : selectionCtx &&
            selectionCtx.tablePos === tableContext.tablePos &&
            selectionCtx.colIndexes.includes(tableContext.colIndex)
          ? selectionCtx.colIndexes
          : [tableContext.colIndex];

    if (keep) {
      const sel = editor.state.selection;
      const same =
        keep.kind === "text"
          ? !(sel instanceof CellSelection) && sel.from === keep.from && sel.to === keep.to
          : sel instanceof CellSelection &&
            sel.$anchorCell.pos === keep.anchorCell &&
            sel.$headCell.pos === keep.headCell;
      if (!same) {
        try {
          const next =
            keep.kind === "text"
              ? TextSelection.create(editor.state.doc, keep.from, keep.to)
              : CellSelection.create(editor.state.doc, keep.anchorCell, keep.headCell);
          editor.view.dispatch(editor.state.tr.setSelection(next));
        } catch {
          // 选区恢复失败时仍保留菜单可用
        }
      }
    } else {
      try {
        // 右键菜单会抢走焦点;这里预先记录“应回到哪儿”。按鼠标落点取位,
        // 夹在当前单元格内,避免设置居中后焦点回到单元格开头导致后续输入前插。
        const caretPos = cellCaretPosition(editor.view, cell, hit?.pos ?? null);
        // 单元格末边界向内取位,避免正向 TextSelection.near 跳到下一格开头。
        const forward = hit?.pos != null && hit.pos === caretPos;
        const caret = TextSelection.near(editor.state.doc.resolve(caretPos), forward ? 1 : -1);
        editor.view.dispatch(editor.state.tr.setSelection(caret));
      } catch {
        // 选区挪不过去时仍按落点锚点改表格
      }
    }

    // 菜单打开会抢走焦点,原生 ::selection 不绘制;用同色 decoration 保留选中样式
    if (overTable) {
      setDeleteAxisHighlight(editor, null);
      setMenuSelectionHighlight(
        editor,
        keep?.kind === "text" ? { from: keep.from, to: keep.to } : null,
      );
    }

    setContext({
      anchor: toStructureAnchor(tableContext),
      colIndexes,
      align: tableContext.align,
      vAlign: tableContext.vAlign ?? "top",
      cellText: cellPlainText(cell),
    });
    setOpenSeq((seq) => seq + 1);
  };

  const closeMenu = () => {
    setOpen(false);
    setDeleteAxisHighlight(editor, null);
  };

  /** 菜单关闭:清掉补的选区高亮,并把焦点/选区还给编辑器(若动作已打开弹窗则不强抢焦点) */
  const handleCloseAutoFocus = (event: Event) => {
    event.preventDefault();
    setMenuSelectionHighlight(editor, null);
    setDeleteAxisHighlight(editor, null);
    if (editor.isDestroyed) return;
    const active = document.activeElement;
    if (
      !active ||
      active === document.body ||
      !active.isConnected ||
      editor.view.dom.contains(active)
    ) {
      editor.view.focus();
    }
  };

  const insertAxis = (axis: "row" | "column", where: "before" | "after", count: number) => {
    if (!context) return;
    insertTableAxis(editor, context.anchor, count, axis, where);
    editor.commands.focus();
    closeMenu();
  };

  const deleteAxis = (op: "deleteRow" | "deleteColumn") => {
    if (!context) return;
    setDeleteAxisHighlight(editor, null);
    applyTableStructure(editor, context.anchor, op);
    editor.commands.focus();
  };

  /** 悬停「删除表格」时高亮整张表 */
  const previewDeleteTable = (hover: boolean) => {
    if (!context) return;
    setDeleteAxisHighlight(
      editor,
      hover ? { tablePos: context.anchor.tablePos, axis: "table", index: 0 } : null,
    );
  };

  /** 悬停「删除行/删除列」时高亮将被删除的行/列 */
  const previewDeleteAxis = (axis: "row" | "column", hover: boolean) => {
    if (!context) return;
    if (!hover) {
      setDeleteAxisHighlight(editor, null);
      return;
    }
    if (axis === "row" && context.anchor.rows <= 1) return;
    if (axis === "column" && context.anchor.cols <= 1) return;
    setDeleteAxisHighlight(editor, {
      tablePos: context.anchor.tablePos,
      axis,
      index: axis === "row" ? context.anchor.rowIndex : context.anchor.colIndex,
    });
  };

  const alignTo = (align: ColumnAlign) => {
    if (!context) return;
    setColumnAlignAt(editor, context.anchor.tablePos, context.colIndexes, align);
    editor.commands.focus();
  };

  const vAlignTo = (vAlign: ColumnVAlign) => {
    if (!context) return;
    setColumnVAlignAt(editor, context.anchor.tablePos, context.colIndexes, vAlign);
    editor.commands.focus();
  };

  const copyCell = () => {
    if (!context?.cellText) return;
    void copyPlainText(context.cellText).then(() => {
      editor.commands.focus();
    });
  };

  return (
    <ContextMenu
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setDeleteAxisHighlight(editor, null);
          setContext(null);
        }
      }}
    >
      <ContextMenuTrigger
        asChild
        disabled={!overTable}
        onPointerOver={(event) => {
          setOverTable(!!cellFromEvent(event.nativeEvent, editor.view.dom));
        }}
        onPointerLeave={() => setOverTable(false)}
        onContextMenu={prepareContextMenu}
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent
        aria-label="表格"
        className="min-w-56 gap-0.5"
        onCloseAutoFocus={handleCloseAutoFocus}
      >
        {context ? (
          <>
            <ContextMenuLabel className="px-2 py-1 text-[10px]">行操作</ContextMenuLabel>
            {/* openSeq 每次右键递增,数量框回到默认 1 */}
            <TableCountInsertRow
              key={`row-before-${openSeq}`}
              label="在上方插入行"
              onCommit={(n) => insertAxis("row", "before", n)}
            />
            <TableCountInsertRow
              key={`row-after-${openSeq}`}
              label="在下方插入行"
              onCommit={(n) => insertAxis("row", "after", n)}
            />
            <ContextMenuItem
              disabled={context.anchor.rows <= 1}
              onPointerEnter={() => previewDeleteAxis("row", true)}
              onPointerLeave={() => previewDeleteAxis("row", false)}
              onFocus={() => previewDeleteAxis("row", true)}
              onBlur={() => previewDeleteAxis("row", false)}
              onSelect={() => deleteAxis("deleteRow")}
            >
              删除行
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuLabel className="px-2 py-1 text-[10px]">列操作</ContextMenuLabel>
            <TableCountInsertRow
              key={`col-before-${openSeq}`}
              label="在左侧插入列"
              onCommit={(n) => insertAxis("column", "before", n)}
            />
            <TableCountInsertRow
              key={`col-after-${openSeq}`}
              label="在右侧插入列"
              onCommit={(n) => insertAxis("column", "after", n)}
            />
            <ContextMenuItem
              disabled={context.anchor.cols <= 1}
              onPointerEnter={() => previewDeleteAxis("column", true)}
              onPointerLeave={() => previewDeleteAxis("column", false)}
              onFocus={() => previewDeleteAxis("column", true)}
              onBlur={() => previewDeleteAxis("column", false)}
              onSelect={() => deleteAxis("deleteColumn")}
            >
              删除列
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuLabel className="px-2 py-1 text-[10px]">单元格</ContextMenuLabel>
            <ContextMenuItem disabled={!context.cellText} onSelect={copyCell}>
              复制内容
            </ContextMenuItem>
            <ContextMenuSub>
              <ContextMenuSubTrigger>对齐方式</ContextMenuSubTrigger>
              <ContextMenuSubContent>
                <ContextMenuRadioGroup
                  value={context.align ?? "default"}
                  onValueChange={(value) =>
                    alignTo(value === "default" ? null : (value as Exclude<ColumnAlign, null>))
                  }
                >
                  <ContextMenuRadioItem value="default">默认对齐</ContextMenuRadioItem>
                  {ALIGN_ITEMS.map((item) => (
                    <ContextMenuRadioItem key={item.key} value={item.key}>
                      {item.label}
                    </ContextMenuRadioItem>
                  ))}
                </ContextMenuRadioGroup>
              </ContextMenuSubContent>
            </ContextMenuSub>
            <ContextMenuSub>
              <ContextMenuSubTrigger>垂直对齐</ContextMenuSubTrigger>
              <ContextMenuSubContent>
                <ContextMenuRadioGroup
                  value={context.vAlign}
                  onValueChange={(value) => vAlignTo(value as ColumnVAlign)}
                >
                  {VALIGN_ITEMS.map((item) => (
                    <ContextMenuRadioItem key={item.key} value={item.key}>
                      {item.label}
                    </ContextMenuRadioItem>
                  ))}
                </ContextMenuRadioGroup>
              </ContextMenuSubContent>
            </ContextMenuSub>
            <ContextMenuSeparator />
            <ContextMenuItem
              variant="destructive"
              onPointerEnter={() => previewDeleteTable(true)}
              onPointerLeave={() => previewDeleteTable(false)}
              onFocus={() => previewDeleteTable(true)}
              onBlur={() => previewDeleteTable(false)}
              onSelect={() => {
                setDeleteAxisHighlight(editor, null);
                deleteTableAt(editor, context.anchor.tablePos);
              }}
            >
              删除表格
            </ContextMenuItem>
          </>
        ) : null}
      </ContextMenuContent>
    </ContextMenu>
  );
}
