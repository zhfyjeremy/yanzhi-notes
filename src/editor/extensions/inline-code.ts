import { Extension, type Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";

/**
 * 行内代码：在 Tiptap 默认 Code mark 基础上补一个 Enter 兜底。
 * 用户常先敲两个反引号、回退光标填内容，再把光标移到闭合反引号右侧按回车；
 * 此时输入规则不会再触发（它只在敲字符时生效）。按下 Enter 时补做一次
 * `…` → <code> 的归一，再按普通回车逻辑拆行。
 */
function commitTypedCodeSpan(editor: Editor): boolean {
  const { state } = editor;
  const { selection, schema } = state;
  if (!selection.empty) return false;

  const { $from } = selection;
  if ($from.parent.type.spec.code) return false;
  if ($from.parentOffset === 0) return false;

  const textBefore = $from.parent.textBetween(0, $from.parentOffset, "\uFFFC", "\uFFFC");
  const match = /`([^`\uFFFC]+)`$/.exec(textBefore);
  if (!match) return false;
  // 与 Tiptap 内置输入规则同口径：前一个字符也是反引号时视为多反引号围栏，不处理
  if (match.index > 0 && textBefore[match.index - 1] === "`") return false;

  const codeType = schema.marks.code;
  if (!codeType) return false;

  const start = $from.start() + match.index;
  const end = start + match[0].length;
  if (state.doc.rangeHasMark(start, end, codeType)) return false;

  const inner = match[1];
  const tr = state.tr.replaceWith(start, end, schema.text(inner, [codeType.create()]));
  tr.setSelection(TextSelection.create(tr.doc, start + inner.length));
  tr.setStoredMarks([]);
  editor.view.dispatch(tr);

  // 与 Tiptap 核心 Enter 顺序一致，保证列表/引用/标题等容器内行为不变
  return editor.commands.first(({ commands }) => [
    () => commands.newlineInCode(),
    () => commands.createParagraphNear(),
    () => commands.liftEmptyBlock(),
    () => commands.splitBlock(),
  ]);
}

export const InlineCodeEnter = Extension.create({
  name: "inlineCodeEnter",
  // 优先于 HeadingShortcuts 等 Enter 绑定;未命中时返回 false 继续冒泡
  priority: 200,

  addKeyboardShortcuts() {
    return {
      Enter: () => commitTypedCodeSpan(this.editor),
    };
  },
});
