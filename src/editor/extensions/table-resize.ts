import { Table, TableRow } from "@tiptap/extension-table";
import type { Editor } from "@tiptap/react";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView, type ViewMutationRecord } from "@tiptap/pm/view";
import type { Node as PMNode } from "@tiptap/pm/model";
import { TableMap, cellAround, pointsAtCell } from "@tiptap/pm/tables";
import type { ColumnVAlign } from "../table-utils";

/**
 * 表格尺寸拖拽(替代 prosemirror-tables 自带 columnResizing)。
 *
 * 原生实现把每列宽度写成固定 px,并把表格宽度设成各列之和:
 * 拖窄最后一列会在右侧留白,拖宽又撑出横向滚动条;窗口缩放后同样会溢出。
 * 这里改为「表格恒占满容器宽度 + 相邻列互补」:
 * - 拖拽某列时,该列按指针移动改变实际像素宽,只有相邻列(优先右侧,末列取左侧)
 *   反向补齐,其余列宽度保持不变(已调好的列不会被后续拖拽带偏);
 * - colgroup 始终输出百分比,表格永远 100% 填满容器,不留白、不溢出;
 * - 没有自定义列宽时按单元格内容长度自动分配(自适应列宽);
 * - 行高同理可拖拽行底边调整,行高写回 row 的 height 属性;
 * - 列宽/行高都不落 md,拖拽/重置通过事务 meta 通知上层写入 .yanzhi/meta.json,
 *   重开文档时按表格稳定 key 恢复。
 */

const yzTableResizeKey = new PluginKey<ResizeState>("yzTableResize");

/** 列宽偏好变更事务 meta(拖拽提交/自适应重置),YanzhiEditor 监听后持久化到 meta */
export const TABLE_WIDTHS_META = "yzTableWidthsChange";

export interface TableWidthsChange {
  key: string;
  widths: number[] | null;
}

/** 行高偏好变更事务 meta(拖拽提交),YanzhiEditor 监听后持久化到 meta */
export const TABLE_HEIGHTS_META = "yzTableHeightsChange";

export interface TableHeightsChange {
  key: string;
  heights: (number | null)[] | null;
}

/** 列垂直对齐偏好(纯视图偏好,不进 md):null 表示默认顶部对齐 */
export type StoredVAlign = "middle" | "bottom" | null;

/** 垂直对齐偏好变更事务 meta(工具栏/右键设置),YanzhiEditor 监听后持久化到 meta */
export const TABLE_VALIGNS_META = "yzTableVAlignsChange";

export interface TableVAlignsChange {
  key: string;
  vAligns: StoredVAlign[] | null;
}

interface ColumnDragging {
  kind: "col";
  startX: number;
  startWidths: number[];
  col: number;
  tablePos: number;
  totalWidth: number;
}

interface RowDragging {
  kind: "row";
  startY: number;
  startHeight: number;
  rowPos: number;
  rowIndex: number;
  tablePos: number;
}

type Dragging = ColumnDragging | RowDragging;

class ResizeState {
  constructor(
    public activeHandle: number,
    public activeRow: number,
    public dragging: Dragging | null,
  ) {}

  apply(tr: Transaction): ResizeState {
    const action = tr.getMeta(yzTableResizeKey) as
      | { setHandle?: number; setRowHandle?: number; setDragging?: Dragging | null }
      | undefined;
    if (action && (action.setHandle !== undefined || action.setRowHandle !== undefined)) {
      return new ResizeState(
        action.setHandle !== undefined ? action.setHandle : this.activeHandle,
        action.setRowHandle !== undefined ? action.setRowHandle : this.activeRow,
        null,
      );
    }
    if (action && action.setDragging !== undefined) {
      return new ResizeState(this.activeHandle, this.activeRow, action.setDragging);
    }
    if (tr.docChanged) {
      let activeHandle = this.activeHandle;
      if (activeHandle > -1) {
        activeHandle = tr.mapping.map(activeHandle, -1);
        if (!pointsAtCell(tr.doc.resolve(activeHandle))) activeHandle = -1;
      }
      let activeRow = this.activeRow;
      if (activeRow > -1) {
        activeRow = tr.mapping.map(activeRow, -1);
        const row = tr.doc.nodeAt(activeRow);
        if (!row || row.type.name !== "tableRow") activeRow = -1;
      }
      if (activeHandle !== this.activeHandle || activeRow !== this.activeRow) {
        return new ResizeState(activeHandle, activeRow, this.dragging);
      }
    }
    return this;
  }
}

/** 自适应列宽:按各列最长文本长度给权重(夹在 8~72,避免极短/极长列失衡) */
function autoColumnWeights(table: PMNode): number[] {
  const maxLens: number[] = [];
  table.forEach((row) => {
    let col = 0;
    row.forEach((cell) => {
      const colspan = (cell.attrs.colspan as number | undefined) ?? 1;
      const len = cell.textContent.replace(/\s+/g, " ").trim().length;
      for (let j = 0; j < colspan; j += 1) {
        maxLens[col] = Math.max(maxLens[col] ?? 0, len);
        col += 1;
      }
    });
  });
  if (!maxLens.length) return [];
  return maxLens.map((len) => Math.min(72, Math.max(8, len + 4)));
}

/** 从首行 colwidth 取各列权重(缺失列按已设置列均值补齐;全缺省则按内容自适应) */
function columnWeights(table: PMNode): number[] {
  const row = table.firstChild;
  if (!row) return [];
  const widths: (number | null)[] = [];
  for (let i = 0; i < row.childCount; i += 1) {
    const cell = row.child(i);
    const { colspan, colwidth } = cell.attrs as { colspan: number; colwidth?: number[] | null };
    for (let j = 0; j < colspan; j += 1) {
      const w = colwidth?.[j];
      widths.push(typeof w === "number" && w > 0 ? w : null);
    }
  }
  if (!widths.length) return [];
  const known = widths.filter((w): w is number => w != null);
  if (!known.length) return autoColumnWeights(table);
  const avg = known.reduce((a, b) => a + b, 0) / known.length;
  return widths.map((w) => w ?? avg);
}

function applyColGroup(table: HTMLTableElement, colgroup: HTMLTableColElement, node: PMNode) {
  const weights = columnWeights(node);
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  let next = colgroup.firstChild;
  for (const weight of weights) {
    let col: HTMLTableColElement;
    if (next) {
      col = next as HTMLTableColElement;
      next = next.nextSibling;
    } else {
      col = document.createElement("col");
      colgroup.appendChild(col);
    }
    col.style.width = `${((weight / total) * 100).toFixed(4)}%`;
    col.style.removeProperty("min-width");
  }
  while (next) {
    const after = next.nextSibling;
    colgroup.removeChild(next);
    next = after;
  }
  table.style.width = "100%";
  table.style.removeProperty("min-width");
}

/** 表格 NodeView:始终按比例渲染列宽,表格占满容器 */
export class YzTableView {
  node: PMNode;
  dom: HTMLDivElement;
  table: HTMLTableElement;
  colgroup: HTMLTableColElement;
  contentDOM: HTMLTableSectionElement;

  constructor(node: PMNode, _cellMinWidth?: number, _view?: EditorView, _attrs?: Record<string, unknown>) {
    this.node = node;
    this.dom = document.createElement("div");
    this.dom.className = "tableWrapper";
    this.table = this.dom.appendChild(document.createElement("table"));
    this.colgroup = this.table.appendChild(document.createElement("colgroup"));
    this.contentDOM = this.table.appendChild(document.createElement("tbody"));
    applyColGroup(this.table, this.colgroup, this.node);
  }

  update(node: PMNode) {
    if (node.type !== this.node.type) return false;
    this.node = node;
    applyColGroup(this.table, this.colgroup, this.node);
    return true;
  }

  ignoreMutation(mutation: ViewMutationRecord) {
    return (
      (mutation.type === "attributes" || mutation.type === "childList") &&
      (mutation.target === this.table || this.colgroup.contains(mutation.target))
    );
  }
}

/** 表格行:增加 height 视图属性(拖拽行高写回,仅 meta 持久化,不进 md) */
export const YzTableRow = TableRow.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      height: {
        default: null,
        parseHTML: (element) => {
          const raw = element.getAttribute("data-height") ?? element.style.height;
          const n = Number.parseFloat(raw ?? "");
          return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
        },
        renderHTML: (attributes) => {
          const h = attributes.height;
          if (typeof h !== "number" || !(h > 0)) return {};
          return { "data-height": String(Math.round(h)), style: `height: ${Math.round(h)}px` };
        },
      },
    };
  },
  addNodeView() {
    return (props: { node: PMNode; decorations?: readonly Decoration[] }) => {
      const dom = document.createElement("tr");
      const render = (node: PMNode, decorations?: readonly Decoration[]) => {
        const h = node.attrs.height;
        if (typeof h === "number" && h > 0) {
          const rounded = Math.round(h);
          dom.setAttribute("data-height", String(rounded));
          dom.style.height = `${rounded}px`;
        } else {
          dom.removeAttribute("data-height");
          dom.style.removeProperty("height");
        }
        const active = (decorations ?? []).some((d) => {
          const cls = (d.spec as { class?: string } | undefined)?.class;
          return typeof cls === "string" && cls.split(/\s+/).includes("row-resize-active");
        });
        dom.classList.toggle("row-resize-active", active);
      };
      render(props.node, props.decorations);
      return {
        dom,
        contentDOM: dom,
        update: (node: PMNode, decorations?: readonly Decoration[]) => {
          if (node.type.name !== props.node.type.name) return false;
          render(node, decorations);
          return true;
        },
        // 拖拽预览直接改 tr.style.height,不让 ProseMirror 把属性变更当外部编辑回滚
        ignoreMutation: (mutation: { type: string }) => mutation.type === "attributes",
      };
    };
  },
});

/**
 * 拖拽后重新分配列宽:目标列落到 desiredWidth(夹在 [minWidth, 相邻列合计 - minWidth]),
 * 只有相邻列(优先右侧,末列取左侧)反向补齐,总宽与其余列宽度保持不变。
 */
export function resizeColumnWidths(
  startWidths: number[],
  col: number,
  desiredWidth: number,
  minWidth: number,
): number[] {
  const count = startWidths.length;
  if (count === 0) return [];
  const total = startWidths.reduce((a, b) => a + b, 0);
  if (count === 1) return [total];
  const neighbor = col < count - 1 ? col + 1 : col - 1;
  const pairTotal = startWidths[col] + startWidths[neighbor];
  const maxWidth = Math.max(minWidth, pairTotal - minWidth);
  const next = Math.min(maxWidth, Math.max(minWidth, desiredWidth));
  const widths = startWidths.slice();
  widths[col] = next;
  widths[neighbor] = pairTotal - next;
  return widths;
}

function findTableDom(view: EditorView, tablePos: number): HTMLTableElement | null {
  const dom = view.nodeDOM(tablePos) as HTMLElement | null;
  if (!dom) return null;
  if (dom.nodeName === "TABLE") return dom as HTMLTableElement;
  return dom.querySelector("table");
}

function columnWidthsFromDom(table: HTMLTableElement, colCount: number): number[] {
  const row = table.querySelector("tbody tr") ?? table.querySelector("tr");
  const widths: number[] = [];
  if (row) {
    for (const cell of Array.from(row.children)) {
      const el = cell as HTMLElement;
      const w = el.getBoundingClientRect().width;
      const colspan = Number(el.getAttribute("colspan") ?? 1) || 1;
      for (let i = 0; i < colspan; i += 1) widths.push(w / colspan);
    }
  }
  if (widths.length !== colCount || widths.some((w) => !(w > 0))) {
    const total = table.getBoundingClientRect().width || table.clientWidth || 1;
    return Array.from({ length: colCount }, () => total / colCount);
  }
  return widths;
}

function applyPreviewWidths(table: HTMLTableElement, widths: number[], totalWidth: number) {
  const cols = table.querySelectorAll<HTMLTableColElement>("colgroup > col");
  const sum = widths.reduce((a, b) => a + b, 0) || totalWidth || 1;
  widths.forEach((w, i) => {
    const col = cols[i];
    if (!col) return;
    col.style.width = `${((w / sum) * 100).toFixed(4)}%`;
    col.style.removeProperty("min-width");
  });
  table.style.width = "100%";
  table.style.removeProperty("min-width");
}

/** 把列宽(或 null=自适应)写进表格所有单元格的 colwidth 属性;返回是否有变更 */
function writeTableWidths(
  tr: Transaction,
  tablePos: number,
  table: PMNode,
  widths: number[] | null,
): boolean {
  const map = TableMap.get(table);
  const start = tablePos + 1;
  const seen = new Set<number>();
  let changed = false;
  for (let row = 0; row < map.height; row += 1) {
    for (let col = 0; col < map.width; col += 1) {
      const cellPos = map.map[row * map.width + col];
      if (seen.has(cellPos)) continue;
      seen.add(cellPos);
      const cell = table.nodeAt(cellPos);
      if (!cell) continue;
      const startCol = map.colCount(cellPos);
      const colspan = cell.attrs.colspan as number;
      const colwidth = widths
        ? widths.slice(startCol, startCol + colspan).map((w) => Math.round(w))
        : null;
      const prev = cell.attrs.colwidth as number[] | null;
      const same =
        colwidth === null
          ? prev == null
          : prev != null &&
            prev.length === colwidth.length &&
            prev.every((v, i) => v === colwidth[i]);
      if (same) continue;
      tr.setNodeMarkup(start + cellPos, null, { ...cell.attrs, colwidth });
      changed = true;
    }
  }
  return changed;
}

function tableSignature(table: PMNode): string {
  const row = table.firstChild;
  if (!row) return "";
  const cells: string[] = [];
  row.forEach((cell) => {
    cells.push(cell.textContent.replace(/\s+/g, " ").trim());
  });
  return cells.join(" | ").slice(0, 80);
}

/** 表格稳定标识:表头签名 + 同签名出现序号(插入其它表格不会导致错位) */
export function tableKeyAt(doc: PMNode, tablePos: number): string | null {
  const tables: { pos: number; sig: string }[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "table") tables.push({ pos, sig: tableSignature(node) });
  });
  const idx = tables.findIndex((t) => t.pos === tablePos);
  if (idx < 0) return null;
  const sig = tables[idx].sig;
  let occurrence = 0;
  for (let i = 0; i < idx; i += 1) {
    if (tables[i].sig === sig) occurrence += 1;
  }
  return `${occurrence}:${sig}`;
}

function commitColumnWidths(
  view: EditorView,
  tablePos: number,
  table: PMNode,
  widths: number[],
) {
  const tr = view.state.tr;
  if (!writeTableWidths(tr, tablePos, table, widths)) return;
  tr.setMeta("addToHistory", false);
  tr.setMeta("preventUpdate", true);
  const key = tableKeyAt(view.state.doc, tablePos);
  if (key) {
    const rounded = widths.map((w) => Math.round(w));
    tr.setMeta(TABLE_WIDTHS_META, { key, widths: rounded } satisfies TableWidthsChange);
  }
  view.dispatch(tr);
}

/** 表格某行在文档中的节点位置(行是 table 的直接子节点) */
function rowPosAt(table: PMNode, tablePos: number, rowIndex: number): number {
  let pos = tablePos + 1;
  for (let i = 0; i < rowIndex; i += 1) pos += table.child(i).nodeSize;
  return pos;
}

/** 行高数组:数值为自定义 px 行高,null 表示按内容自适应 */
function rowHeightsOf(table: PMNode): (number | null)[] {
  const heights: (number | null)[] = [];
  table.forEach((row) => {
    const h = row.attrs.height;
    heights.push(typeof h === "number" && h > 0 ? Math.round(h) : null);
  });
  return heights;
}

function writeRowHeight(tr: Transaction, rowPos: number, height: number | null): boolean {
  const row = tr.doc.nodeAt(rowPos);
  if (!row || row.type.name !== "tableRow") return false;
  const prev = row.attrs.height;
  if (prev === height) return false;
  tr.setNodeMarkup(rowPos, null, { ...row.attrs, height });
  return true;
}

/** 恢复自适应列宽:清掉单元格 colwidth,并通知上层移除该表格的列宽偏好 */
export function resetTableColumnWidths(editor: Editor, tablePos: number): void {
  const table = editor.state.doc.nodeAt(tablePos);
  if (!table || table.type.name !== "table") return;
  const tr = editor.state.tr;
  writeTableWidths(tr, tablePos, table, null);
  const key = tableKeyAt(editor.state.doc, tablePos);
  if (key) tr.setMeta(TABLE_WIDTHS_META, { key, widths: null } satisfies TableWidthsChange);
  tr.setMeta("addToHistory", false);
  tr.setMeta("preventUpdate", true);
  editor.view.dispatch(tr);
}

/** 打开/切回文档时按 meta 里的偏好恢复表格列宽;结构不匹配(列数变化)则忽略 */
export function applySavedTableWidths(
  editor: Editor,
  saved: Record<string, number[]> | null | undefined,
): void {
  if (!saved) return;
  const doc = editor.state.doc;
  const tables: { pos: number; node: PMNode }[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "table") tables.push({ pos, node });
  });
  const tr = editor.state.tr;
  let changed = false;
  for (const { pos, node } of tables) {
    const key = tableKeyAt(doc, pos);
    if (!key) continue;
    const widths = saved[key];
    if (!widths) continue;
    const map = TableMap.get(node);
    if (!Array.isArray(widths) || widths.length !== map.width) continue;
    if (!widths.every((w) => typeof w === "number" && Number.isFinite(w) && w > 0)) continue;
    if (writeTableWidths(tr, pos, node, widths)) changed = true;
  }
  if (!changed) return;
  tr.setMeta("addToHistory", false);
  tr.setMeta("preventUpdate", true);
  editor.view.dispatch(tr);
}

/** 打开/切回文档时按 meta 里的偏好恢复表格行高;行数不匹配或数据异常则忽略 */
export function applySavedTableHeights(
  editor: Editor,
  saved: Record<string, (number | null)[]> | null | undefined,
): void {
  if (!saved) return;
  const doc = editor.state.doc;
  const tables: { pos: number; node: PMNode }[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "table") tables.push({ pos, node });
  });
  const tr = editor.state.tr;
  let changed = false;
  for (const { pos, node } of tables) {
    const key = tableKeyAt(doc, pos);
    if (!key) continue;
    const heights = saved[key];
    if (!Array.isArray(heights) || heights.length !== node.childCount) continue;
    const valid = heights.every(
      (h) => h === null || (typeof h === "number" && Number.isFinite(h) && h > 0),
    );
    if (!valid) continue;
    for (let i = 0; i < heights.length; i += 1) {
      const rowPos = rowPosAt(node, pos, i);
      const h = heights[i];
      if (writeRowHeight(tr, rowPos, typeof h === "number" ? Math.round(h) : null)) changed = true;
    }
  }
  if (!changed) return;
  tr.setMeta("addToHistory", false);
  tr.setMeta("preventUpdate", true);
  editor.view.dispatch(tr);
}

/** 按列写入单元格垂直对齐;valueAt 返回 undefined 的列跳过 */
function applyCellVAlign(
  tr: Transaction,
  tablePos: number,
  table: PMNode,
  valueAt: (col: number) => StoredVAlign | undefined,
): boolean {
  let changed = false;
  table.forEach((row, rowOffset) => {
    row.forEach((cell, cellOffset, cellIndex) => {
      const next = valueAt(cellIndex);
      if (next === undefined) return;
      const prev = (cell.attrs.vAlign as StoredVAlign) ?? null;
      if (prev === next) return;
      tr.setNodeMarkup(tablePos + 2 + rowOffset + cellOffset, undefined, {
        ...cell.attrs,
        vAlign: next,
      });
      changed = true;
    });
  });
  return changed;
}

/** 整列设置垂直对齐(含表头);top 归一为 null(默认由 CSS 承担),并通知上层持久化 */
export function setColumnVAlignAt(
  editor: Editor,
  tablePos: number,
  colIndexes: number[],
  vAlign: ColumnVAlign,
): void {
  const table = editor.state.doc.nodeAt(tablePos);
  if (!table || table.type.spec.tableRole !== "table") return;
  const stored: StoredVAlign = vAlign === "middle" || vAlign === "bottom" ? vAlign : null;
  const targets = new Set(colIndexes);
  const tr = editor.state.tr;
  if (!applyCellVAlign(tr, tablePos, table, (col) => (targets.has(col) ? stored : undefined))) {
    return;
  }
  const cols = table.firstChild?.childCount ?? 0;
  const vAligns: StoredVAlign[] = [];
  for (let c = 0; c < cols; c += 1) {
    const header = table.firstChild?.child(c);
    const prev = (header?.attrs.vAlign as StoredVAlign) ?? null;
    vAligns.push(targets.has(c) ? stored : prev);
  }
  const key = tableKeyAt(editor.state.doc, tablePos);
  if (key) {
    const hasAny = vAligns.some((v) => v !== null);
    tr.setMeta(TABLE_VALIGNS_META, {
      key,
      vAligns: hasAny ? vAligns : null,
    } satisfies TableVAlignsChange);
  }
  editor.view.dispatch(tr);
}

/** 打开/切回文档时按 meta 里的偏好恢复表格垂直对齐;列数不匹配或数据异常则忽略 */
export function applySavedTableVAligns(
  editor: Editor,
  saved: Record<string, StoredVAlign[]> | null | undefined,
): void {
  if (!saved) return;
  const doc = editor.state.doc;
  const tables: { pos: number; node: PMNode }[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "table") tables.push({ pos, node });
  });
  const tr = editor.state.tr;
  let changed = false;
  for (const { pos, node } of tables) {
    const key = tableKeyAt(doc, pos);
    if (!key) continue;
    const vAligns = saved[key];
    if (!Array.isArray(vAligns)) continue;
    const map = TableMap.get(node);
    if (vAligns.length !== map.width) continue;
    if (!vAligns.every((v) => v === null || v === "middle" || v === "bottom")) continue;
    if (applyCellVAlign(tr, pos, node, (col) => vAligns[col] ?? null)) changed = true;
  }
  if (!changed) return;
  tr.setMeta("addToHistory", false);
  tr.setMeta("preventUpdate", true);
  editor.view.dispatch(tr);
}

function commitRowHeight(
  view: EditorView,
  tablePos: number,
  rowIndex: number,
  rowPos: number,
  height: number,
) {
  const table = view.state.doc.nodeAt(tablePos);
  const row = view.state.doc.nodeAt(rowPos);
  if (!table || table.type.name !== "table" || !row || row.type.name !== "tableRow") return;
  const rounded = Math.round(height);
  const heights = rowHeightsOf(table);
  if (rowIndex >= 0 && rowIndex < heights.length) heights[rowIndex] = rounded;
  const tr = view.state.tr;
  writeRowHeight(tr, rowPos, rounded);
  tr.setMeta("addToHistory", false);
  tr.setMeta("preventUpdate", true);
  const key = tableKeyAt(view.state.doc, tablePos);
  if (key) tr.setMeta(TABLE_HEIGHTS_META, { key, heights } satisfies TableHeightsChange);
  view.dispatch(tr);
}

function domCellAround(target: EventTarget | null): HTMLElement | null {
  let node = target as Node | null;
  while (node) {
    if (node.nodeType === 1) {
      const el = node as HTMLElement;
      if (el.nodeName === "TD" || el.nodeName === "TH") return el;
      if (el.classList.contains("ProseMirror")) return null;
    }
    node = node.parentNode;
  }
  return null;
}

function edgeCell(view: EditorView, event: MouseEvent, side: "left" | "right", handleWidth: number) {
  const offset = side === "right" ? -handleWidth : handleWidth;
  const found = view.posAtCoords({ left: event.clientX + offset, top: event.clientY });
  if (!found) return -1;
  const $cell = cellAround(view.state.doc.resolve(found.pos));
  if (!$cell) return -1;
  if (side === "right") return $cell.pos;
  const map = TableMap.get($cell.node(-1));
  const start = $cell.start(-1);
  const index = map.map.indexOf($cell.pos - start);
  return index % map.width === 0 ? -1 : start + map.map[index - 1];
}

function rowInfoFromCell(
  view: EditorView,
  cellEl: HTMLElement,
): { tablePos: number; rowIndex: number; rowPos: number } | null {
  const pos = view.posAtDOM(cellEl, 0);
  const $cell = cellAround(view.state.doc.resolve(pos));
  if (!$cell) return null;
  const table = $cell.node(-1);
  const map = TableMap.get(table);
  const start = $cell.start(-1);
  const index = map.map.indexOf($cell.pos - start);
  if (index < 0) return null;
  const rowIndex = Math.floor(index / map.width);
  const tablePos = start - 1;
  return { tablePos, rowIndex, rowPos: rowPosAt(table, tablePos, rowIndex) };
}

function updateHandle(view: EditorView, cell: number, row: number) {
  const pluginState = yzTableResizeKey.getState(view.state);
  if (pluginState && pluginState.activeHandle === cell && pluginState.activeRow === row) return;
  view.dispatch(
    view.state.tr.setMeta(yzTableResizeKey, { setHandle: cell, setRowHandle: row }),
  );
}

function handleMouseMove(view: EditorView, event: MouseEvent, handleWidth: number) {
  if (!view.editable) return;
  const pluginState = yzTableResizeKey.getState(view.state);
  if (!pluginState || pluginState.dragging) return;
  const target = domCellAround(event.target);
  let cell = -1;
  let row = -1;
  if (target) {
    const rect = target.getBoundingClientRect();
    if (event.clientX - rect.left <= handleWidth) cell = edgeCell(view, event, "left", handleWidth);
    else if (rect.right - event.clientX <= handleWidth) cell = edgeCell(view, event, "right", handleWidth);
    if (cell === -1 && rect.bottom - event.clientY <= handleWidth) {
      const info = rowInfoFromCell(view, target);
      if (info) row = info.rowPos;
    }
  }
  if (cell !== pluginState.activeHandle || row !== pluginState.activeRow) {
    updateHandle(view, cell, row);
  }
}

function handleMouseLeave(view: EditorView) {
  if (!view.editable) return;
  const pluginState = yzTableResizeKey.getState(view.state);
  if (
    pluginState &&
    (pluginState.activeHandle > -1 || pluginState.activeRow > -1) &&
    !pluginState.dragging
  ) {
    updateHandle(view, -1, -1);
  }
}

function startColumnDrag(
  view: EditorView,
  event: MouseEvent,
  cellMinWidth: number,
  cellPos: number,
): boolean {
  const $cell = view.state.doc.resolve(cellPos);
  const table = $cell.node(-1);
  const map = TableMap.get(table);
  const start = $cell.start(-1);
  const col = map.colCount(cellPos - start) + ($cell.nodeAfter?.attrs.colspan ?? 1) - 1;
  const tablePos = start - 1;
  const targetTable = findTableDom(view, tablePos);
  if (!targetTable) return false;
  const tableEl: HTMLTableElement = targetTable;
  const startWidths = columnWidthsFromDom(tableEl, map.width);
  const totalWidth = startWidths.reduce((a, b) => a + b, 0);
  if (!(totalWidth > 0)) return false;
  const win = view.dom.ownerDocument.defaultView ?? window;
  const dragging: ColumnDragging = {
    kind: "col",
    startX: event.clientX,
    startWidths,
    col,
    tablePos,
    totalWidth,
  };
  view.dispatch(view.state.tr.setMeta(yzTableResizeKey, { setDragging: dragging }));

  const widthsAt = (ev: MouseEvent) =>
    resizeColumnWidths(
      dragging.startWidths,
      dragging.col,
      dragging.startWidths[dragging.col] + (ev.clientX - dragging.startX),
      cellMinWidth,
    );

  function move(ev: MouseEvent) {
    applyPreviewWidths(tableEl, widthsAt(ev), dragging.totalWidth);
  }

  function finish(ev: MouseEvent) {
    win.removeEventListener("mouseup", finish);
    win.removeEventListener("mousemove", move);
    const state = yzTableResizeKey.getState(view.state);
    if (!state?.dragging) return;
    commitColumnWidths(view, dragging.tablePos, table, widthsAt(ev));
    view.dispatch(view.state.tr.setMeta(yzTableResizeKey, { setDragging: null }));
  }

  win.addEventListener("mouseup", finish);
  win.addEventListener("mousemove", move);
  event.preventDefault();
  return true;
}

function startRowDrag(
  view: EditorView,
  event: MouseEvent,
  rowMinHeight: number,
  rowPos: number,
): boolean {
  const row = view.state.doc.nodeAt(rowPos);
  if (!row || row.type.name !== "tableRow") return false;
  const $pos = view.state.doc.resolve(rowPos);
  let depth = $pos.depth;
  while (depth > 0 && $pos.node(depth).type.name !== "table") depth -= 1;
  if (depth === 0) return false;
  const table = $pos.node(depth);
  const tablePos = $pos.before(depth);
  let rowIndex = -1;
  let cursor = tablePos + 1;
  for (let i = 0; i < table.childCount; i += 1) {
    if (cursor === rowPos) {
      rowIndex = i;
      break;
    }
    cursor += table.child(i).nodeSize;
  }
  if (rowIndex < 0) return false;
  const rowEl = view.nodeDOM(rowPos) as HTMLElement | null;
  if (!rowEl) return false;
  const rowElement: HTMLElement = rowEl;
  const measured = rowElement.getBoundingClientRect().height;
  const attrHeight = typeof row.attrs.height === "number" ? row.attrs.height : 0;
  const startHeight = measured > 0 ? measured : attrHeight;
  const win = view.dom.ownerDocument.defaultView ?? window;
  const dragging: RowDragging = {
    kind: "row",
    startY: event.clientY,
    startHeight,
    rowPos,
    rowIndex,
    tablePos,
  };
  view.dispatch(view.state.tr.setMeta(yzTableResizeKey, { setDragging: dragging }));

  const heightAt = (ev: MouseEvent) =>
    Math.max(rowMinHeight, dragging.startHeight + (ev.clientY - dragging.startY));

  function move(ev: MouseEvent) {
    // 行节点 NodeView 忽略自身属性变更,直接改 style 不会被 PM 回滚,
    // 每帧只写一次 style,跟手且不产生事务;松手时再提交 height 属性与 meta。
    rowElement.style.height = `${Math.round(heightAt(ev))}px`;
  }

  function finish(ev: MouseEvent) {
    win.removeEventListener("mouseup", finish);
    win.removeEventListener("mousemove", move);
    const state = yzTableResizeKey.getState(view.state);
    if (!state?.dragging) return;
    commitRowHeight(view, dragging.tablePos, dragging.rowIndex, dragging.rowPos, heightAt(ev));
    view.dispatch(view.state.tr.setMeta(yzTableResizeKey, { setDragging: null }));
  }

  win.addEventListener("mouseup", finish);
  win.addEventListener("mousemove", move);
  event.preventDefault();
  return true;
}

function handleMouseDown(
  view: EditorView,
  event: MouseEvent,
  cellMinWidth: number,
  rowMinHeight: number,
): boolean {
  if (!view.editable) return false;
  const pluginState = yzTableResizeKey.getState(view.state);
  if (!pluginState || pluginState.dragging) return false;
  if (pluginState.activeHandle > -1) {
    return startColumnDrag(view, event, cellMinWidth, pluginState.activeHandle);
  }
  if (pluginState.activeRow > -1) {
    return startRowDrag(view, event, rowMinHeight, pluginState.activeRow);
  }
  return false;
}

function columnDecorations(state: EditorState, cell: number): Decoration[] {
  const decorations: Decoration[] = [];
  const $cell = state.doc.resolve(cell);
  const table = $cell.node(-1);
  if (!table) return decorations;
  const map = TableMap.get(table);
  const start = $cell.start(-1);
  const col = map.colCount($cell.pos - start) + ($cell.nodeAfter?.attrs.colspan ?? 1) - 1;
  const dragging = yzTableResizeKey.getState(state)?.dragging != null;
  for (let row = 0; row < map.height; row += 1) {
    const index = col + row * map.width;
    if (
      (col === map.width - 1 || map.map[index] !== map.map[index + 1]) &&
      (row === 0 || map.map[index] !== map.map[index - map.width])
    ) {
      const cellPos = map.map[index];
      const cellNode = table.nodeAt(cellPos);
      if (!cellNode) continue;
      const pos = start + cellPos + cellNode.nodeSize - 1;
      const dom = document.createElement("div");
      dom.className = "column-resize-handle";
      if (dragging) {
        decorations.push(
          Decoration.node(start + cellPos, start + cellPos + cellNode.nodeSize, {
            class: "column-resize-dragging",
          }),
        );
      }
      decorations.push(Decoration.widget(pos, dom));
    }
  }
  return decorations;
}

function rowDecorations(state: EditorState, rowPos: number): Decoration[] {
  const row = state.doc.nodeAt(rowPos);
  if (!row || row.type.name !== "tableRow") return [];
  return [
    Decoration.node(rowPos, rowPos + row.nodeSize, { class: "row-resize-active" }, { class: "row-resize-active" }),
  ];
}

export function yzColumnResizing({
  handleWidth = 6,
  cellMinWidth = 48,
  rowMinHeight = 32,
}: {
  handleWidth?: number;
  cellMinWidth?: number;
  rowMinHeight?: number;
} = {}) {
  return new Plugin<ResizeState>({
    key: yzTableResizeKey,
    state: {
      init: () => new ResizeState(-1, -1, null),
      apply: (tr, prev) => prev.apply(tr),
    },
    props: {
      attributes: (state): Record<string, string> => {
        const pluginState = yzTableResizeKey.getState(state);
        if (pluginState && pluginState.activeHandle > -1) return { class: "resize-cursor" };
        if (pluginState && pluginState.activeRow > -1) {
          const draggingRow = pluginState.dragging?.kind === "row";
          return {
            class: draggingRow ? "row-resize-cursor row-resize-dragging" : "row-resize-cursor",
          };
        }
        return {};
      },
      handleDOMEvents: {
        mousemove: (view, event) => {
          handleMouseMove(view, event, handleWidth);
          return false;
        },
        mouseleave: (view) => {
          handleMouseLeave(view);
          return false;
        },
        mousedown: (view, event) => handleMouseDown(view, event, cellMinWidth, rowMinHeight),
      },
      decorations: (state) => {
        const pluginState = yzTableResizeKey.getState(state);
        if (!pluginState) return null;
        const decorations: Decoration[] = [];
        if (pluginState.activeHandle > -1) {
          decorations.push(...columnDecorations(state, pluginState.activeHandle));
        }
        if (pluginState.activeRow > -1) {
          decorations.push(...rowDecorations(state, pluginState.activeRow));
        }
        if (!decorations.length) return null;
        decorations.sort((a, b) => a.from - b.from);
        return DecorationSet.create(state.doc, decorations);
      },
    },
  });
}

/** 用自研列宽/行高拖拽插件替换内置 columnResizing(保留 Table 其余能力) */
export const YzTable = Table.extend({
  addProseMirrorPlugins() {
    return [
      yzColumnResizing({
        handleWidth: this.options.handleWidth,
        cellMinWidth: this.options.cellMinWidth,
        rowMinHeight: 32,
      }),
      ...(this.parent?.() ?? []),
    ];
  },
});
