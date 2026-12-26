import { Extension } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { TableMap } from "@tiptap/pm/tables";

export interface DeleteAxisTarget {
  tablePos: number;
  axis: "row" | "column" | "table";
  index: number;
}

interface DeleteAxisHighlightState {
  target: DeleteAxisTarget | null;
  decorations: DecorationSet;
}

export const deleteAxisHighlightKey = new PluginKey<DeleteAxisHighlightState>(
  "yzDeleteAxisHighlight",
);

function sameTarget(a: DeleteAxisTarget | null, b: DeleteAxisTarget | null): boolean {
  if (a === null || b === null) return a === b;
  return a.tablePos === b.tablePos && a.axis === b.axis && a.index === b.index;
}

function buildDecorations(doc: PMNode, target: DeleteAxisTarget | null): DecorationSet {
  if (!target) return DecorationSet.empty;
  if (target.tablePos < 0 || target.tablePos >= doc.content.size) return DecorationSet.empty;
  const table = doc.nodeAt(target.tablePos);
  if (!table || table.type.spec.tableRole !== "table") return DecorationSet.empty;

  let map: TableMap;
  try {
    map = TableMap.get(table);
  } catch {
    return DecorationSet.empty;
  }
  const offsets = new Set<number>();
  if (target.axis === "table") {
    for (const offset of map.map) offsets.add(offset);
  } else {
    const lineLength = target.axis === "row" ? map.height : map.width;
    if (target.index < 0 || target.index >= lineLength) return DecorationSet.empty;
    if (target.axis === "row") {
      for (let col = 0; col < map.width; col += 1) {
        offsets.add(map.map[target.index * map.width + col]);
      }
    } else {
      for (let row = 0; row < map.height; row += 1) {
        offsets.add(map.map[row * map.width + target.index]);
      }
    }
  }

  const tableStart = target.tablePos + 1;
  const decorations: Decoration[] = [];
  for (const offset of offsets) {
    const cellPos = tableStart + offset;
    const cell = doc.nodeAt(cellPos);
    if (!cell) continue;
    const role = cell.type.spec.tableRole;
    if (role !== "cell" && role !== "header_cell") continue;
    decorations.push(
      Decoration.node(cellPos, cellPos + cell.nodeSize, { class: "yz-delete-target" }),
    );
  }
  return DecorationSet.create(doc, decorations);
}

/**
 * 悬停「删除行 / 删除列 / 删除表格」时给目标行、列或整张表铺一层浅红高亮。
 * 用 node decoration 挂在单元格上,菜单关闭或移开时清掉。
 */
export const DeleteAxisHighlight = Extension.create({
  name: "yzDeleteAxisHighlight",

  addProseMirrorPlugins() {
    return [
      new Plugin<DeleteAxisHighlightState>({
        key: deleteAxisHighlightKey,
        state: {
          init: () => ({ target: null, decorations: DecorationSet.empty }),
          apply(tr, prev) {
            const meta = tr.getMeta(deleteAxisHighlightKey) as
              | { target: DeleteAxisTarget | null }
              | undefined;
            if (meta) {
              return {
                target: meta.target,
                decorations: buildDecorations(tr.doc, meta.target),
              };
            }
            if (!tr.docChanged) return prev;
            return {
              target: prev.target,
              decorations: prev.decorations.map(tr.mapping, tr.doc),
            };
          },
        },
        props: {
          decorations(state) {
            return (
              deleteAxisHighlightKey.getState(state)?.decorations ?? DecorationSet.empty
            );
          },
        },
      }),
    ];
  },
});

/** 设置删除行/列悬停高亮;相同目标不重复派发事务 */
export function setDeleteAxisHighlight(
  editor: import("@tiptap/core").Editor,
  target: DeleteAxisTarget | null,
): void {
  const state = deleteAxisHighlightKey.getState(editor.state);
  if (!state || sameTarget(state.target, target)) return;
  editor.view.dispatch(editor.state.tr.setMeta(deleteAxisHighlightKey, { target }));
}
