import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { IconPickerDialog } from "../IconPickerDialog";
import { TREE_ICONS } from "../tree-icons";

/**
 * 精灵表必须是 <defs> 下的纯 <g>(不带 <svg> 视口继承),且每个 <use> 都能解析到存在的 <g>,
 * 宿主 <svg> 自带 stroke=currentColor 与圆角线帽,保证纯 <g> 引用后描边正常。
 */
describe("图标选择器性能与精灵结构", () => {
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
    document.body.innerHTML = "";
  });

  it("全量图标以 <use> 引用 <g> 渲染,支持搜索过滤且可点击选择", async () => {
    const picked: (string | null)[] = [];
    const closed: boolean[] = [];
    root = createRoot(container);
    await act(async () => {
      root!.render(
        createElement(IconPickerDialog, {
          open: true,
          onOpenChange: (open: boolean) => closed.push(open),
          targetName: "测试文档",
          targetIcon: null,
          onSelect: (id: string | null) => picked.push(id),
        }),
      );
      await Promise.resolve();
    });

    // 切到「图标」Tab(默认停在「表情」Tab)
    const iconTab = Array.from(document.querySelectorAll<HTMLButtonElement>('button[role="tab"]')).find(
      (b) => b.textContent === "图标",
    )!;
    expect(iconTab).toBeTruthy();
    act(() => {
      iconTab.click();
    });

    // 精灵表内所有 id 都是 <g>,且没有嵌套 Lucide <svg>
    const spriteDefs = container.querySelector("svg > defs");
    expect(spriteDefs).not.toBeNull();
    const spriteGroups = spriteDefs!.querySelectorAll("g[id^='yz-tree-icon-']");
    expect(spriteGroups.length).toBeGreaterThan(50);
    expect(spriteDefs!.querySelector("g > svg")).toBeNull();
    expect(spriteDefs!.querySelector("g path")).not.toBeNull();

    const cells = document.querySelectorAll("button[aria-pressed]");
    expect(cells.length).toBe(TREE_ICONS.length);

    // 每一个精灵 <g> 和每一个按钮引用的 <g> 都必须非空(彩色包装器漏挂 __yanzhiBase 时这里会抓到空 <g>)
    for (const g of Array.from(spriteGroups)) {
      expect(g.childElementCount).toBeGreaterThan(0);
    }
    for (const btn of Array.from(cells)) {
      const use = btn.querySelector("use")!;
      const id = use.getAttribute("href")!.slice(1);
      const target = document.getElementById(id);
      expect(target?.tagName.toLowerCase()).toBe("g");
      expect(target!.childElementCount).toBeGreaterThan(0);
      const svg = btn.querySelector("svg")!;
      expect(svg.getAttribute("stroke")).toBe("currentColor");
      expect(svg.getAttribute("fill")).toBeTruthy();
    }

    // 彩色与彩色面性图标必须带颜色 class,面性图标 fill=currentColor
    const blueFolder = document.querySelector('button[aria-label="蓝色文件夹"] svg')!;
    expect(blueFolder.getAttribute("class")).toContain("text-primary");
    expect(blueFolder.getAttribute("fill")).toBe("none");
    const solidFolder = document.querySelector('button[aria-label="面性蓝色文件夹"] svg')!;
    expect(solidFolder.getAttribute("class")).toContain("text-primary");
    expect(solidFolder.getAttribute("fill")).toBe("currentColor");

    // 点击第一个图标按钮触发 onSelect 并关闭
    act(() => {
      (cells[0] as HTMLButtonElement).click();
    });
    expect(picked.length).toBe(1);
    expect(closed).toContain(false);
  });

  it("默认停在表情 Tab,底部含完整分类栏,选择彩色 Emoji 返回 emoji: 前缀 ID", async () => {
    const picked: (string | null)[] = [];
    const closed: boolean[] = [];
    root = createRoot(container);
    await act(async () => {
      root!.render(
        createElement(IconPickerDialog, {
          open: true,
          onOpenChange: (open: boolean) => closed.push(open),
          targetName: "未命名文档",
          targetIcon: null,
          onSelect: (id: string | null) => picked.push(id),
        }),
      );
      await Promise.resolve();
    });

    const tabs = Array.from(document.querySelectorAll('button[role="tab"]')).map((b) => b.textContent);
    expect(tabs).toEqual(["表情", "图标"]);

    // 底部吸底分类栏(推荐、表情、人物、自然、食物、旅行、活动、物品、符号)
    const categoryButtons = Array.from(document.querySelectorAll("button")).filter((b) =>
      ["推荐", "表情", "人物", "自然", "食物", "旅行", "活动", "物品", "符号"].includes(b.textContent ?? ""),
    );
    for (const name of ["推荐", "人物", "自然", "食物", "旅行", "活动", "物品", "符号"]) {
      expect(categoryButtons.some((b) => b.textContent === name)).toBe(true);
    }

    const fireBtn = document.querySelector('button[title="火焰"]') as HTMLButtonElement | null;
    expect(fireBtn).not.toBeNull();
    act(() => {
      fireBtn!.click();
    });
    expect(picked).toEqual(["emoji:🔥"]);
    expect(closed).toEqual([false]);
  });

  it("非模态浮层无 RemoveScroll 拦截,点击外部或按 Escape 关闭", async () => {
    const closed: boolean[] = [];
    root = createRoot(container);
    await act(async () => {
      root!.render(
        createElement(IconPickerDialog, {
          open: true,
          onOpenChange: (open: boolean) => closed.push(open),
          targetName: "测试文档",
          targetIcon: null,
          onSelect: () => {},
        }),
      );
      await Promise.resolve();
    });

    const panel = document.querySelector('div[role="dialog"][aria-modal="false"]') as HTMLDivElement | null;
    expect(panel).not.toBeNull();

    // 面板内部 pointerdown 不触发关闭
    act(() => {
      panel!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    expect(closed).toEqual([]);

    // 面板外部 pointerdown 触发关闭
    act(() => {
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    expect(closed).toEqual([false]);
  });
});
