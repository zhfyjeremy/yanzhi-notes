import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { baseExtensions } from "../extensions";
import { HeadingBadge } from "../extensions/heading-badge";
import { mdToHtml } from "../markdown/md-instance";

/**
 * 标题层级徽标:光标在标题里时,标题左侧留白显示 H1–H6 小签。
 * 点击徽标后可在弹出菜单里切换正文/标题层级;Decoration.widget 只在视图层,
 * 不进 doc,md 序列化不受影响。
 */

function makeEditor(md: string): Editor {
  return new Editor({ extensions: [...baseExtensions, HeadingBadge], content: mdToHtml(md) });
}

/** 文本所在位置(把光标放进某段文字里) */
function posOf(editor: Editor, text: string): number {
  let pos = -1;
  editor.state.doc.descendants((node, p) => {
    if (pos < 0 && node.isText && node.text?.includes(text)) pos = p;
    return true;
  });
  return pos;
}

/** 首块标题层级(测试用例都用首块标题) */
function headingLevel(editor: Editor): number | null {
  const node = editor.state.doc.firstChild;
  return node?.type.name === "heading" ? Number(node.attrs.level) : null;
}

describe("标题层级徽标", () => {
  it("光标在 H2 里 → 显示 H2", () => {
    const editor = makeEditor("## 二级标题\n\n正文");
    editor.commands.setTextSelection(posOf(editor, "二级标题"));
    const badge = editor.view.dom.querySelector(".yz-heading-badge");
    expect(badge?.textContent).toBe("H2");
    editor.destroy();
  });

  it("光标在正文里 → 不显示", () => {
    const editor = makeEditor("## 二级标题\n\n正文段落");
    editor.commands.setTextSelection(posOf(editor, "正文段落"));
    expect(editor.view.dom.querySelector(".yz-heading-badge")).toBeNull();
    editor.destroy();
  });

  it("徽标不进 doc(序列化不受影响)", () => {
    const editor = makeEditor("## 二级标题\n\n正文");
    editor.commands.setTextSelection(posOf(editor, "二级标题"));
    expect(editor.state.doc.textContent).not.toContain("H2");
    editor.destroy();
  });

  it("点击 H2 徽标 → 打开层级菜单且不立即改层级", () => {
    const editor = makeEditor("## 二级标题\n\n正文段落");
    editor.commands.setTextSelection(posOf(editor, "二级标题"));
    const badge = editor.view.dom.querySelector<HTMLElement>(".yz-heading-badge");
    expect(badge).not.toBeNull();
    badge!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));

    const menu = document.querySelector(".yz-heading-menu");
    expect(menu).not.toBeNull();
    expect(badge?.getAttribute("aria-expanded")).toBe("true");
    expect(headingLevel(editor)).toBe(2);
    const activeItem = menu!.querySelector<HTMLElement>('[data-active="true"]');
    expect(activeItem?.textContent).toContain("H2");

    const h4Item = [...menu!.querySelectorAll<HTMLElement>(".yz-heading-menu-item")]
      .find((item) => item.textContent?.includes("H4"));
    expect(h4Item).not.toBeNull();
    h4Item!.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(headingLevel(editor)).toBe(4);
    expect(editor.state.doc.firstChild?.textContent).toBe("二级标题");
    expect(document.querySelector(".yz-heading-menu")).toBeNull();
    editor.destroy();
  });

  it("层级菜单选正文 → H6 变回段落", () => {
    const editor = makeEditor("###### 六级标题\n\n正文段落");
    editor.commands.setTextSelection(posOf(editor, "六级标题"));
    const badge = editor.view.dom.querySelector<HTMLElement>(".yz-heading-badge");
    badge!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    const menu = document.querySelector(".yz-heading-menu")!;
    const paragraphItem = [...menu.querySelectorAll<HTMLElement>(".yz-heading-menu-item")]
      .find((item) => item.textContent?.trim() === "正文");
    expect(paragraphItem).not.toBeNull();
    paragraphItem!.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(editor.state.doc.firstChild?.type.name).toBe("paragraph");
    editor.destroy();
  });

  it("点击菜单外部 → 菜单关闭且层级不变", () => {
    const editor = makeEditor("## 二级标题\n\n正文段落");
    editor.commands.setTextSelection(posOf(editor, "二级标题"));
    const badge = editor.view.dom.querySelector<HTMLElement>(".yz-heading-badge");
    badge!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    expect(document.querySelector(".yz-heading-menu")).not.toBeNull();

    document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    expect(document.querySelector(".yz-heading-menu")).toBeNull();
    expect(headingLevel(editor)).toBe(2);
    editor.destroy();
  });
});
