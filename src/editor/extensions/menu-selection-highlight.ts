import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export interface MenuSelectionRange {
  from: number;
  to: number;
}

interface MenuSelectionPluginState {
  range: MenuSelectionRange | null;
  decorations: DecorationSet;
}

export const menuSelectionPluginKey = new PluginKey<MenuSelectionPluginState>(
  "yzMenuSelectionHighlight",
);

/**
 * 右键菜单打开期间保留文本选区的高亮视觉。
 * Radix 菜单会抢走焦点,失焦后原生 ::selection 不绘制;这里用与选区同色的
 * decoration 补一层高亮,菜单关闭时清掉即恢复原生选区。
 */
export const MenuSelectionHighlight = Extension.create({
  name: "yzMenuSelectionHighlight",

  addProseMirrorPlugins() {
    return [
      new Plugin<MenuSelectionPluginState>({
        key: menuSelectionPluginKey,
        state: {
          init: () => ({ range: null, decorations: DecorationSet.empty }),
          apply(tr, prev) {
            const meta = tr.getMeta(menuSelectionPluginKey) as
              | { range: MenuSelectionRange | null }
              | undefined;
            if (meta) {
              const { range } = meta;
              if (!range || range.from >= range.to) {
                return { range: null, decorations: DecorationSet.empty };
              }
              return {
                range,
                decorations: DecorationSet.create(tr.doc, [
                  Decoration.inline(range.from, range.to, { class: "yz-menu-selection" }),
                ]),
              };
            }
            return {
              range: prev.range,
              decorations: prev.decorations.map(tr.mapping, tr.doc),
            };
          },
        },
        props: {
          decorations(state) {
            return (
              menuSelectionPluginKey.getState(state)?.decorations ?? DecorationSet.empty
            );
          },
        },
      }),
    ];
  },
});

/** 更新右键菜单期间的选区高亮;相同区间不重复派发事务 */
export function setMenuSelectionHighlight(
  editor: import("@tiptap/core").Editor,
  range: MenuSelectionRange | null,
): void {
  const state = menuSelectionPluginKey.getState(editor.state);
  if (!state) return;
  const same =
    (state.range === null && range === null) ||
    (state.range?.from === range?.from && state.range?.to === range?.to);
  if (same) return;
  editor.view.dispatch(editor.state.tr.setMeta(menuSelectionPluginKey, { range }));
}
