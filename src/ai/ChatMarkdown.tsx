import { useEffect, useMemo, useRef } from "react";
import { renderMermaid } from "../editor/extensions/mermaid";
import { renderChatMarkdown } from "./chat-render";

/**
 * AI 面板回复气泡:按砚知方言渲染高亮 / Callout / 公式 / 双链 / Mermaid。
 * 流式生成阶段不渲染 Mermaid(避免半截代码反复触发),完成后异步出图。
 */
export function ChatMarkdown({ text, streaming }: { text: string; streaming?: boolean }) {
  const html = useMemo(
    () => renderChatMarkdown(text, { renderMermaid: !streaming }),
    [text, streaming],
  );
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (streaming) return;
    const root = ref.current;
    if (!root) return;
    let cancelled = false;
    const holders = Array.from(root.querySelectorAll<HTMLElement>("[data-ai-mermaid]"));
    for (const holder of holders) {
      const code = (() => {
        try {
          return decodeURIComponent(holder.getAttribute("data-ai-mermaid") ?? "");
        } catch {
          return holder.getAttribute("data-ai-mermaid") ?? "";
        }
      })();
      void renderMermaid(code)
        .then((svg) => {
          if (!cancelled && holder.isConnected) holder.innerHTML = svg;
        })
        .catch(() => {
          if (cancelled) return;
          holder.textContent = "Mermaid 图表语法有误，可插入正文后修正";
          holder.classList.add("ai-mermaid-error");
        });
    }
    return () => {
      cancelled = true;
    };
  }, [html, streaming]);

  return <div ref={ref} className="ai-chat-md" dangerouslySetInnerHTML={{ __html: html }} />;
}
