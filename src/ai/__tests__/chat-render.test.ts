import { describe, expect, it } from "vitest";
import { renderChatMarkdown } from "../chat-render";

describe("renderChatMarkdown", () => {
  it("渲染砚知方言:高亮 / Callout / 双链 / 公式 / 任务列表", () => {
    const html = renderChatMarkdown(
      [
        "==重点内容==",
        "",
        "> [!WARNING] 注意事项",
        "> 请先备份",
        "",
        "查看 [[产品概述|概述]]",
        "",
        "公式 $E=mc^2$ 可用",
        "",
        "- [x] 已完成",
      ].join("\n"),
    );
    expect(html).toContain("<mark>重点内容</mark>");
    expect(html).toContain('data-callout="warning"');
    expect(html).toContain("ai-callout-head");
    expect(html).toContain("注意事项");
    expect(html).toContain("请先备份");
    expect(html).toContain('class="ai-wiki-link"');
    expect(html).toContain("概述");
    expect(html).toContain('class="yz-math-inline"');
    expect(html).toContain("katex");
    expect(html).toContain('data-checked="true"');
    expect(html).toContain("ai-task-item");
  });

  it("净化模型输出里的脚本、事件属性与危险链接", () => {
    const html = renderChatMarkdown(
      [
        '<script>alert("x")</script>',
        "",
        '<a href="javascript:alert(1)" onclick="alert(2)">危险链接</a>',
        "",
        '<img src="https://evil.test/x.png" onerror="alert(3)">',
        "",
        '[正常链接](https://example.com)',
      ].join("\n\n"),
    );
    expect(html).not.toContain("<script");
    expect(html).not.toContain("alert(");
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("onclick");
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("Mermaid 流式阶段保留源码,完成后转占位交组件渲染", () => {
    const md = "```mermaid\ngraph TD\nA-->B\n```";
    const streaming = renderChatMarkdown(md, { renderMermaid: false });
    expect(streaming).toContain('class="language-mermaid"');
    expect(streaming).not.toContain("data-ai-mermaid");
    const done = renderChatMarkdown(md, { renderMermaid: true });
    expect(done).toContain("data-ai-mermaid");
    expect(done).not.toContain("<pre>");
  });
});
