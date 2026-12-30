import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createElement } from "react";
import { AiThought } from "../AiThought";

/**
 * 深度思考块:思考过程流式输出时展开跟随,正文一开始输出即自动收起,
 * 收起后仍可手动点开回看,且后续正文流式不会把它再次强制折叠。
 */
describe("AiThought 思考折叠块", () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const roots: Root[] = [];

  afterEach(() => {
    while (roots.length) {
      const root = roots.pop()!;
      act(() => root.unmount());
    }
    document.body.innerHTML = "";
  });

  const mount = (streaming: boolean, ms?: number) => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    const render = (nextStreaming: boolean, nextMs?: number) =>
      act(() =>
        root.render(
          createElement(AiThought, {
            text: "用户要求总结整篇。注意不要用代码块包裹。",
            streaming: nextStreaming,
            ms: nextMs,
          }),
        ),
      );
    render(streaming, ms);
    const details = container.querySelector<HTMLDetailsElement>("details.ai-thought");
    const summary = details?.querySelector<HTMLElement>("summary");
    if (!details || !summary) throw new Error("思考块未渲染");
    return { details, summary, render };
  };

  it("思考流式期间展开,正文开始输出时自动收起并显示用时", () => {
    const { details, summary, render } = mount(true);
    expect(details.hasAttribute("open")).toBe(true);
    expect(summary.textContent).toBe("深度思考中…");

    render(false, 2100);
    expect(details.hasAttribute("open")).toBe(false);
    expect(summary.textContent).toBe("已深度思考（用时 2 秒）");
  });

  it("收起后可手动点开回看,后续正文继续输出不会再次强制折叠", () => {
    const { details, summary, render } = mount(false, 2100);
    expect(details.hasAttribute("open")).toBe(false);

    act(() => {
      summary.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    expect(details.hasAttribute("open")).toBe(true);

    render(false, 2100);
    expect(details.hasAttribute("open")).toBe(true);
  });
});
