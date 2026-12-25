import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { EmojiPickerPanel, readRecentEmojis } from "../emoji-picker-panel";
import { EMOJI_ITEMS } from "@/lib/emoji-data";

describe("EmojiPickerPanel", () => {
  let root: Root | null = null;
  let container: HTMLDivElement;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    container = document.createElement("div");
    document.body.append(container);
  });

  afterEach(() => {
    if (root) act(() => root!.unmount());
    root = null;
    container.remove();
  });

  it("内置数据齐全且每条都带中文标签与搜索词", () => {
    expect(EMOJI_ITEMS.length).toBeGreaterThan(1200);
    for (const item of EMOJI_ITEMS) {
      expect(item.char.length).toBeGreaterThan(0);
      expect(item.label.length).toBeGreaterThan(0);
      expect(item.search.includes(item.label.toLowerCase())).toBe(true);
    }
  });

  it("支持中文、拼音全拼、首字母和英文搜索,最近使用写入本地存储", async () => {
    const picked: string[] = [];
    root = createRoot(container);
    await act(async () => {
      root!.render(
        createElement(EmojiPickerPanel, {
          onPick: (item) => picked.push(item.char),
        }),
      );
    });

    const input = container.querySelector('input[aria-label="搜索表情"]') as HTMLInputElement;
    const setQuery = async (value: string) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
      await act(async () => {
        setter.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };

    // 宽泛英文单字母搜索:最多只挂载 120 个结果格子
    await setQuery("e");
    expect(container.querySelectorAll('button[title]:not([aria-selected])').length).toBeLessThanOrEqual(120);

    // 中文「火箭」
    await setQuery("火箭");
    expect(container.querySelector('button[title="火箭"]')).not.toBeNull();

    // 拼音全拼 huojian 与首字母 hj
    await setQuery("huojian");
    expect(container.querySelector('button[title="火箭"]')).not.toBeNull();
    await setQuery("hj");
    expect(container.querySelector('button[title="火箭"]')).not.toBeNull();

    // 英文 rocket
    await setQuery("rocket");
    const rocketBtn = container.querySelector('button[title="火箭"]') as HTMLButtonElement;
    expect(rocketBtn).not.toBeNull();

    act(() => {
      rocketBtn.click();
    });
    expect(picked).toEqual(["🚀"]);
    expect(readRecentEmojis()).toEqual(["🚀"]);
  });

  it("长滚动模式后台一次备齐全量,点击底部 Tab 瞬时定位直达目标组且高亮对应,滚动自动高亮同步", async () => {
    root = createRoot(container);
    act(() => {
      root!.render(createElement(EmojiPickerPanel, { onPick: () => {} }));
    });

    const gridCells = () => container.querySelectorAll('button[title]:not([aria-selected])');
    const tabByName = (name: string) =>
      Array.from(container.querySelectorAll("button")).find((b) => b.textContent === name)!;
    expect(tabByName("推荐").getAttribute("aria-current")).toBe("true");

    // 等待 startTransition 后台一次性备齐剩余全部
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
    expect(gridCells().length).toBeGreaterThan(1300);

    const scroller = container.querySelector("div.overflow-y-auto") as HTMLDivElement;

    // 点击底部「食物」Tab:瞬时定位到非零位置,立即高亮「食物」,模拟 scroll 后高亮不乱跳
    act(() => { tabByName("食物").click(); });
    expect(scroller.scrollTop).toBeGreaterThan(0);
    expect(tabByName("食物").getAttribute("aria-current")).toBe("true");
    const jumpedTop = scroller.scrollTop;
    act(() => {
      scroller.dispatchEvent(new Event("scroll", { bubbles: true }));
    });
    expect(tabByName("食物").getAttribute("aria-current")).toBe("true");
    expect(scroller.scrollTop).toBe(jumpedTop);

    // 模拟手动滚动到最底部:底部 Tab 自动高亮最后一组「符号」,「食物」取消高亮
    scroller.scrollTop = 999999;
    act(() => {
      scroller.dispatchEvent(new Event("scroll", { bubbles: true }));
    });
    expect(tabByName("符号").getAttribute("aria-current")).toBe("true");
    expect(tabByName("食物").getAttribute("aria-current")).toBeNull();
  });
});
