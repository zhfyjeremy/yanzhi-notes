import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createElement } from "react";
import { AiFab } from "../AiFab";

/**
 * 悬浮球的光标语义与点击/拖动分离:
 * - 常态 pointer(主用途点击),只有真正拖动超过阈值才 grabbing
 * - 轻点触发 onToggle;拖动后不触发 onToggle
 */
describe("AiFab 悬浮球", () => {
  const roots: Root[] = [];

  afterEach(() => {
    while (roots.length) {
      const root = roots.pop()!;
      act(() => root.unmount());
    }
    document.body.innerHTML = "";
    localStorage.clear();
    vi.useRealTimers();
  });

  const mount = (open = false) => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    const onToggle = vi.fn();
    act(() => root.render(createElement(AiFab, { open, onToggle })));
    const btn = container.querySelector<HTMLButtonElement>("button");
    if (!btn) throw new Error("悬浮球未渲染");
    // jsdom 不实现 pointer capture
    btn.setPointerCapture = vi.fn();
    btn.releasePointerCapture = vi.fn();
    return { btn, onToggle };
  };

  const pointer = (el: HTMLElement, type: string, x: number, y: number) => {
    act(() => {
      el.dispatchEvent(
        new MouseEvent(`pointer${type}`, {
          bubbles: true,
          cancelable: true,
          clientX: x,
          clientY: y,
          button: 0,
        }),
      );
    });
  };

  it("常态光标为 pointer,提示以点击为主、拖动为辅", () => {
    const { btn } = mount();
    expect(btn.className).toContain("cursor-pointer");
    expect(btn.className).not.toContain("cursor-grab");
    expect(btn.getAttribute("title")).toContain("点击展开 AI 助手");
    expect(btn.getAttribute("title")).toContain("可拖动");
  });

  it("轻点触发展开/收起,光标不变抓手", () => {
    const { btn, onToggle } = mount();
    pointer(btn, "down", 100, 100);
    pointer(btn, "up", 100, 100);
    act(() => btn.click());
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(btn.className).toContain("cursor-pointer");
  });

  it("拖动超过阈值后切 grabbing,且不触发点击", () => {
    vi.useFakeTimers();
    const { btn, onToggle } = mount();
    pointer(btn, "down", 100, 100);
    pointer(btn, "move", 130, 100);
    expect(btn.className).toContain("cursor-grabbing");
    pointer(btn, "up", 130, 100);
    act(() => btn.click());
    expect(onToggle).not.toHaveBeenCalled();
    act(() => vi.runAllTimers());
    expect(btn.className).toContain("cursor-pointer");
  });
});
