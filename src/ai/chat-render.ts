import katex from "katex";
import { mdToHtml } from "../editor/markdown/md-instance";

/**
 * 右侧 AI 面板回复气泡的 Markdown 渲染:
 * 复用编辑器同一套砚知方言解析(mdToHtml),再做白名单净化,避免模型输出
 * 原始 HTML/脚本进入 WebView。KaTeX 本地同步渲染,Mermaid 交给组件异步渲染。
 */

const ALLOWED_TAGS = new Set([
  "P",
  "BR",
  "HR",
  "STRONG",
  "B",
  "EM",
  "I",
  "S",
  "DEL",
  "MARK",
  "U",
  "CODE",
  "PRE",
  "BLOCKQUOTE",
  "UL",
  "OL",
  "LI",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "TABLE",
  "THEAD",
  "TBODY",
  "TR",
  "TH",
  "TD",
  "A",
  "DIV",
  "SPAN",
  "DETAILS",
  "SUMMARY",
]);

const DROP_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "IFRAME",
  "FRAME",
  "OBJECT",
  "EMBED",
  "LINK",
  "META",
  "BASE",
  "FORM",
  "TEXTAREA",
  "SELECT",
  "BUTTON",
  "INPUT",
  "SVG",
  "MATH",
  "CANVAS",
  "AUDIO",
  "VIDEO",
  "SOURCE",
  "IMG",
]);

const KEEP_DATA_ATTRS = new Set([
  "data-math-inline",
  "data-math-block",
  "data-latex",
  "data-callout",
  "data-title",
  "data-details",
  "data-summary",
  "data-open",
  "data-type",
  "data-target",
  "data-checked",
  "data-raw-html",
]);

const CALLOUT_LABEL: Record<string, string> = {
  info: "信息",
  success: "成功",
  warning: "警告",
  caution: "注意",
};

function isSafeHref(value: string): boolean {
  const v = value.trim().toLowerCase();
  return v.startsWith("http://") || v.startsWith("https://") || v.startsWith("mailto:");
}

function sanitizeNode(node: Node): void {
  const children = Array.from(node.childNodes);
  for (const child of children) {
    if (child.nodeType === Node.TEXT_NODE) continue;
    if (child.nodeType !== Node.ELEMENT_NODE) {
      child.parentNode?.removeChild(child);
      continue;
    }
    const el = child as Element;
    const tag = el.tagName.toUpperCase();
    if (DROP_TAGS.has(tag)) {
      el.remove();
      continue;
    }
    if (!ALLOWED_TAGS.has(tag)) {
      // 未在白名单的标签只保留文字内容
      sanitizeNode(el);
      el.replaceWith(...Array.from(el.childNodes));
      continue;
    }
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      let keep = false;
      if (tag === "A" && name === "href") keep = isSafeHref(attr.value);
      else if (tag === "A" && name === "title") keep = true;
      else if (tag === "CODE" && name === "class") keep = /^language-[\w+-]+$/.test(attr.value);
      else if (KEEP_DATA_ATTRS.has(name)) keep = true;
      else if ((tag === "TD" || tag === "TH") && name === "align") keep = true;
      if (!keep) el.removeAttribute(attr.name);
    }
    if (tag === "A") {
      el.setAttribute("target", "_blank");
      el.setAttribute("rel", "noopener noreferrer");
    }
    sanitizeNode(el);
  }
}

/** 把 mdToHtml 结果净化为可安全放进聊天气泡的 HTML */
export function renderChatMarkdown(
  markdown: string,
  opts?: { renderMermaid?: boolean },
): string {
  if (!markdown.trim()) return "";
  const wrapper = document.createElement("div");
  wrapper.innerHTML = mdToHtml(markdown);
  sanitizeNode(wrapper);

  // 原始 HTML 块:解析后同样走白名单净化,安全标签保留、脚本/危险属性丢弃
  for (const el of Array.from(wrapper.querySelectorAll("[data-raw-html]"))) {
    const raw = (() => {
      try {
        return decodeURIComponent(el.getAttribute("data-raw-html") ?? "");
      } catch {
        return el.getAttribute("data-raw-html") ?? "";
      }
    })();
    const tpl = document.createElement("template");
    tpl.innerHTML = raw;
    sanitizeNode(tpl.content);
    el.replaceWith(...Array.from(tpl.content.childNodes));
  }

  // 公式:本地 KaTeX 渲染
  for (const el of Array.from(wrapper.querySelectorAll("[data-math-inline], [data-math-block]"))) {
    const display = el.hasAttribute("data-math-block");
    const latex = (() => {
      try {
        return decodeURIComponent(el.getAttribute("data-latex") ?? "");
      } catch {
        return el.getAttribute("data-latex") ?? "";
      }
    })();
    const node = document.createElement(display ? "div" : "span");
    node.className = display ? "yz-math-block" : "yz-math-inline";
    try {
      node.innerHTML = katex.renderToString(latex, {
        displayMode: display,
        throwOnError: false,
        strict: false,
      });
    } catch {
      node.textContent = latex;
    }
    el.replaceWith(node);
  }

  // 折叠块转回原生 details
  for (const el of Array.from(wrapper.querySelectorAll("[data-details]"))) {
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = el.getAttribute("data-summary") || "折叠内容";
    details.open = el.hasAttribute("data-open");
    details.append(summary, ...Array.from(el.childNodes));
    el.replaceWith(details);
  }

  // Callout:加类型标题,视觉沿用编辑器色板
  for (const el of Array.from(wrapper.querySelectorAll("[data-callout]"))) {
    const rawKind = (el.getAttribute("data-callout") || "info").toLowerCase();
    const kind = rawKind in CALLOUT_LABEL ? rawKind : "info";
    el.setAttribute("data-callout", kind);
    el.classList.add("ai-callout");
    const head = document.createElement("div");
    head.className = "ai-callout-head";
    head.textContent = el.getAttribute("data-title")?.trim() || CALLOUT_LABEL[kind];
    el.prepend(head);
  }

  // 任务列表打标,供气泡样式显示勾选框
  for (const li of Array.from(wrapper.querySelectorAll('li[data-type="taskItem"]'))) {
    li.classList.add("ai-task-item");
  }

  // 双链在气泡里显示为轻量 chip,不跳转
  for (const a of Array.from(wrapper.querySelectorAll('a[data-type="wiki-link"]'))) {
    const span = document.createElement("span");
    span.className = "ai-wiki-link";
    const target = a.getAttribute("data-target") ?? "";
    span.textContent = a.textContent || target;
    if (target) span.title = `[[${target}]]`;
    a.replaceWith(span);
  }

  // Mermaid:流式阶段先保留源码,结束后交给组件异步渲染为图
  if (opts?.renderMermaid !== false) {
    for (const code of Array.from(wrapper.querySelectorAll("pre > code.language-mermaid"))) {
      const pre = code.parentElement;
      if (!pre) continue;
      const holder = document.createElement("div");
      holder.className = "ai-mermaid";
      holder.setAttribute("data-ai-mermaid", encodeURIComponent(code.textContent ?? ""));
      holder.textContent = "图表渲染中…";
      pre.replaceWith(holder);
    }
  }

  return wrapper.innerHTML;
}
