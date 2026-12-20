import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorState } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

/**
 * 标题层级徽标:光标落在某个标题里时,在该标题左侧显示 H1–H6 小标(语雀/Typora 观感)。
 * 点击徽标弹出层级列表,可选择正文或任意标题层级;Decoration.widget 只存在于视图层,
 * 不进 PM doc,md 序列化与往返不受影响。
 *
 * 只给「光标所在的那个标题」加徽标(不是整篇常显):长文里满屏标签反而吵。
 */

/** 从光标位置向上找所属 heading;没有则返回 null。 */
function headingAtSelection($head: EditorState["selection"]["$head"]) {
  for (let depth = $head.depth; depth > 0; depth--) {
    const node = $head.node(depth);
    if (node.type.name === "heading") {
      return {
        depth,
        level: Number(node.attrs.level ?? 1) || 1,
        pos: $head.before(depth),
      };
    }
  }
  return null;
}

type OpenHeading = {
  pos: number;
  level: number;
};

type HeadingMenuHandle = {
  close: () => void;
};

/** 全局只保留一个徽标菜单;再次点击其它徽标时先关旧再开新。 */
let openHeadingMenu: HeadingMenuHandle | null = null;

function closeHeadingMenu(): void {
  openHeadingMenu?.close();
}

function showHeadingMenu(
  view: EditorView,
  heading: OpenHeading,
  anchor: Element,
): void {
  closeHeadingMenu();

  const root = document.createElement("div");
  root.className = "yz-heading-menu";
  root.setAttribute("role", "menu");
  root.setAttribute("contenteditable", "false");

  const applyLevel = (level: number) => {
    if (level === heading.level) return;
    const tr = view.state.tr.setNodeMarkup(
      heading.pos,
      level === 0 ? view.state.schema.nodes.paragraph : null,
      level === 0 ? undefined : { level },
    );
    view.dispatch(tr);
  };

  const close = () => {
    document.removeEventListener("mousedown", onOutside, true);
    document.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("scroll", close, true);
    root.remove();
    anchor.setAttribute("aria-expanded", "false");
    if (openHeadingMenu?.close === close) {
      openHeadingMenu = null;
    }
  };

  const onOutside = (event: MouseEvent) => {
    if (event.target instanceof Node && !root.contains(event.target) && !anchor.contains(event.target)) {
      close();
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" || event.key === "Tab") {
      close();
    }
  };

  const items = [
    { level: 0, label: "正文", tag: "" },
    ...[1, 2, 3, 4, 5, 6].map((level) => ({
      level,
      label: `标题 ${level}`,
      tag: `H${level}`,
    })),
  ];

  for (const item of items) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "yz-heading-menu-item";
    button.setAttribute("role", "menuitem");
    button.dataset.active = item.level === heading.level ? "true" : "false";
    button.innerHTML = `
      <span>${item.label}</span>
      <span class="yz-heading-menu-tag">${item.tag}</span>
    `;
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", (event) => {
      event.preventDefault();
      close();
      applyLevel(item.level);
    });
    root.append(button);
  }

  document.body.append(root);

  // 贴着徽标弹出;靠近屏幕边缘时夹回可视区,必要时翻到徽标上方。
  const anchorRect = anchor.getBoundingClientRect();
  const menuRect = root.getBoundingClientRect();
  const margin = 8;
  const left = Math.max(
    margin,
    Math.min(anchorRect.left, window.innerWidth - menuRect.width - margin),
  );
  const below = anchorRect.bottom + 6;
  const top = below + menuRect.height + margin > window.innerHeight
    ? Math.max(margin, anchorRect.top - menuRect.height - 6)
    : below;
  root.style.left = `${left}px`;
  root.style.top = `${top}px`;

  anchor.setAttribute("aria-expanded", "true");
  document.addEventListener("mousedown", onOutside, true);
  document.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("scroll", close, true);
  openHeadingMenu = { close };
}

const badgePlugin = new Plugin({
  key: new PluginKey("yzHeadingBadge"),
  props: {
    decorations(state) {
      const { $head } = state.selection;
      const heading = headingAtSelection($head);
      const level = heading?.level ?? 0;
      const pos = heading ? heading.pos + 1 : -1; // 标题内容起点
      // 空标题不在内容起点插 widget:不可编辑节点贴着空 caret 会干扰首字符/IME,
      // 输入一旦落到标题块外就表现为「插入标题后又变回正文」。
      if (!level || pos < 0 || $head.node($head.depth).content.size === 0) {
        return DecorationSet.empty;
      }
      return DecorationSet.create(state.doc, [
        Decoration.widget(pos, () => {
          const el = document.createElement("span");
          el.className = "yz-heading-badge";
          el.setAttribute("contenteditable", "false");
          el.setAttribute("aria-haspopup", "menu");
          el.setAttribute("aria-expanded", "false");
          el.textContent = `H${level}`;
          el.title = "点击选择标题层级";
          return el;
        }),
      ]);
    },
    handleDOMEvents: {
      mousedown(view, event) {
        if (event.button !== 0) return false;
        const target = event.target instanceof Element ? event.target.closest(".yz-heading-badge") : null;
        if (!target) return false;

        const heading = headingAtSelection(view.state.selection.$head);
        if (!heading) return false;

        // mousedown 阶段拦截:保留原光标,不让点击徽标触发编辑区失焦/选区重排。
        event.preventDefault();
        showHeadingMenu(view, heading, event.target as Element);
        return true;
      },
    },
  },
  // 选区/文档变化后徽标会重建,旧菜单的锚点也随之失效;直接收起,避免漂移。
  view() {
    return {
      update: closeHeadingMenu,
      destroy: closeHeadingMenu,
    };
  },
});

export const HeadingBadge = Extension.create({
  name: "headingBadge",

  addProseMirrorPlugins() {
    return [badgePlugin];
  },
});
