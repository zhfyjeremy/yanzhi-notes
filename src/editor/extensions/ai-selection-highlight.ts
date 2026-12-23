import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export interface AiSelectionRange {
  from: number;
  to: number;
}

interface AiSelectionPluginState {
  range: AiSelectionRange | null;
  decorations: DecorationSet;
}

export const aiSelectionPluginKey =
  new PluginKey<AiSelectionPluginState>("yzAiSelectionHighlight");

/**
 * AI 请求期间保留选区的视觉状态。
 * 原生 selection 会随焦点转移到菜单/浮层而消失，但 session.range 仍锁定
 * 生成目标；这里用 decoration 补一层与选区同色的视觉高亮。
 */
export const AiSelectionHighlight = Extension.create({
  name: "yzAiSelectionHighlight",

  addProseMirrorPlugins() {
    return [
      new Plugin<AiSelectionPluginState>({
        key: aiSelectionPluginKey,
        state: {
          init: () => ({ range: null, decorations: DecorationSet.empty }),
          apply(tr, prev) {
            const meta = tr.getMeta(aiSelectionPluginKey) as
              | { range: AiSelectionRange | null }
              | undefined;
            if (meta) {
              const { range } = meta;
              if (!range || range.from >= range.to) {
                return { range: null, decorations: DecorationSet.empty };
              }
              const decoration = Decoration.inline(range.from, range.to, {
                class: "yz-ai-selection",
              });
              return {
                range,
                decorations: DecorationSet.create(tr.doc, [decoration]),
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
            return aiSelectionPluginKey.getState(state)?.decorations ?? DecorationSet.empty;
          },
        },
      }),
    ];
  },
});

/** 更新 AI 选区高亮；相同区间时不要再次派发事务。 */
export function setAiSelectionHighlight(
  editor: import("@tiptap/core").Editor,
  range: AiSelectionRange | null,
): void {
  const state = aiSelectionPluginKey.getState(editor.state);
  if (!state) return;
  const same =
    (state.range === null && range === null) ||
    (state.range?.from === range?.from && state.range?.to === range?.to);
  if (same) return;
  editor.view.dispatch(editor.state.tr.setMeta(aiSelectionPluginKey, { range }));
}
