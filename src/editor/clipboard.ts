/**
 * 复制到剪贴板(双环境):
 * - tauri:走 clipboard-manager 插件原生写(NSPasteboard/Win32)——
 *   WKWebView 的 navigator.clipboard.write 对 text/html 支持不稳,
 *   失败降级成纯文本会把表格等结构拍平,富文本必须走原生
 * - browser(mock 开发):navigator.clipboard,降级 writeText
 *
 * 富文本复制前注入内联样式(inlineStyles):复制产物离开 app 后没有
 * design tokens 与 .yz-editor-doc 样式,微信/邮件等目标只认 inline style,
 * 无边框表格/无底色代码块观感即"被拍平"。此处色值是复制专用常量
 * (浅色系安全值):目标环境没有 token 体系,dark 值贴到浅色背景不可读。
 */

const isTauri = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/* 近似 index.css light tokens 的固定输出色(仅用于复制产物) */
const COPY_COLORS = {
  fg: "#231f1c",
  border: "#d9d2c5",
  codeBg: "#f0ede6",
  thBg: "#f7f4ee",
  mutedFg: "#7a7267",
  blue: "#0b71c6",
  mark: "#ffe58a",
} as const;

/**
 * 给 getHTML 输出注入内联样式(规则对应 editor.css 的正文排版)。
 * accent:跟随应用当前主色预设(导出 HTML/PDF 用,引用块边框与正文链接不再写死蓝色);
 * 不传 = 复制到剪贴板的固定配色(COPY_COLORS)。
 */
export function inlineStyles(
  html: string,
  options: {
    codeBackground?: string;
    accent?: { primary: string; link: string };
  } = {},
): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const body = doc.body;

  const each = (sel: string, fn: (el: HTMLElement) => void) => {
    body.querySelectorAll<HTMLElement>(sel).forEach(fn);
  };

  each("table", (el) => {
    el.style.borderCollapse = "collapse";
  });
  each("th", (el) => {
    el.style.border = `1px solid ${COPY_COLORS.border}`;
    el.style.padding = "0.4em 0.75em";
    el.style.background = COPY_COLORS.thBg;
    el.style.fontWeight = "600";
    // 默认左对齐:目标环境(邮件/微信)同样吃浏览器 UA 的 th 居中默认值,
    // 显式对齐的单元格已带 inline text-align,不能覆盖。
    if (!el.style.textAlign) el.style.textAlign = "left";
  });
  each("td", (el) => {
    el.style.border = `1px solid ${COPY_COLORS.border}`;
    el.style.padding = "0.4em 0.75em";
    if (!el.style.textAlign) el.style.textAlign = "left";
  });
  each("h1", (el) => {
    el.style.fontSize = "1.75em";
    el.style.fontWeight = "600";
  });
  each("h2", (el) => {
    el.style.fontSize = "1.4em";
    el.style.fontWeight = "600";
  });
  each("h3", (el) => {
    el.style.fontSize = "1.2em";
    el.style.fontWeight = "600";
  });
  each("pre", (el) => {
    el.style.background = options.codeBackground ?? COPY_COLORS.codeBg;
    el.style.borderRadius = "6px";
    el.style.padding = "0.9em 1.1em";
    el.style.fontFamily =
      "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    el.style.fontSize = "0.875em";
    el.style.lineHeight = "1.7";
    el.style.whiteSpace = "pre";
    el.style.overflowX = "auto";
  });
  each(":not(pre) > code", (el) => {
    el.style.background = COPY_COLORS.codeBg;
    el.style.borderRadius = "4px";
    el.style.padding = "0.15em 0.4em";
    el.style.fontFamily =
      "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    el.style.fontSize = "0.875em";
  });
  each("blockquote", (el) => {
    const accent = options.accent;
    el.style.borderLeft = `3px solid ${accent?.primary ?? COPY_COLORS.blue}`;
    el.style.paddingLeft = "1em";
    el.style.color = COPY_COLORS.mutedFg;
    el.style.margin = "0";
    // 导出跟编辑器同观感:主色 4% 底 + 右侧圆角(editor.css .yz-editor-doc blockquote)
    if (accent) {
      el.style.background = `color-mix(in oklab, ${accent.primary} 4%, transparent)`;
      el.style.borderRadius = "0 6px 6px 0";
    }
  });
  each("hr", (el) => {
    el.style.border = "none";
    el.style.borderTop = `1px solid ${COPY_COLORS.border}`;
  });
  each("a", (el) => {
    // 导出 HTML 的附件卡自带卡片配色;普通链接:导出跟随 --link(含双链,与编辑器同口径),复制用固定蓝。
    if (el.classList.contains("yz-attachment-btn")) return;
    el.style.color = options.accent?.link ?? COPY_COLORS.blue;
    el.style.textDecoration = "none";
  });
  each("mark", (el) => {
    el.style.background = COPY_COLORS.mark;
    el.style.padding = "0 0.15em";
  });
  each("img", (el) => {
    el.style.maxWidth = "100%";
  });
  each("ul, ol", (el) => {
    el.style.paddingLeft = "1.5em";
  });

  const wrap = doc.createElement("div");
  wrap.style.color = COPY_COLORS.fg;
  wrap.style.fontSize = "16px";
  wrap.style.lineHeight = "1.6";
  wrap.append(...Array.from(body.childNodes));
  return wrap.outerHTML;
}

export async function copyPlainText(text: string): Promise<void> {
  if (isTauri()) {
    const { writeText } = await import("@tauri-apps/plugin-clipboard-manager");
    await writeText(text);
    return;
  }
  await navigator.clipboard.writeText(text);
}

/** 富文本复制:内联样式后的 html + 纯文本回退(不支持富文本的目标用 altText) */
export async function copyRichText(html: string, plain: string): Promise<void> {
  const styled = inlineStyles(html);
  if (isTauri()) {
    const { writeHtml } = await import("@tauri-apps/plugin-clipboard-manager");
    await writeHtml(styled, plain);
    return;
  }
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": new Blob([styled], { type: "text/html" }),
        "text/plain": new Blob([plain], { type: "text/plain" }),
      }),
    ]);
  } catch {
    await navigator.clipboard.writeText(plain); // 降级纯文本
  }
}
