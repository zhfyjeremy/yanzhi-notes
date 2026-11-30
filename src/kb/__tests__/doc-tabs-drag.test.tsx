import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DocTabs } from "../DocTabs";
import type { DocTab } from "../doc-tabs";

/** 标签页拖拽排序是 pointer 事件驱动(原生文件拖放开启后页内 HTML5 拖放失效,见 DocTree 同款说明) */
const tabs: DocTab[] = ["a.md", "b.md", "c.md"].map((path, i) => ({
  id: `t${i}`,
  path,
  back: [],
  front: [],
}));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

/** 三个 tab 各 120px 宽横向排开;其余元素给个足够宽的条带 */
function mockLayout() {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this.getAttribute("role") === "tab") {
      const i = Number(this.getAttribute("data-tab-index"));
      const left = i * 120;
      return { left, right: left + 120, top: 0, bottom: 32, width: 120, height: 32, x: left, y: 0 } as DOMRect;
    }
    return { left: 0, right: 400, top: 0, bottom: 40, width: 400, height: 40, x: 0, y: 0 } as DOMRect;
  });
}

function firePointer(target: EventTarget, type: string, x: number, y: number) {
  const init = { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 };
  const event =
    typeof PointerEvent === "function" ? new PointerEvent(type, init) : new MouseEvent(type, init);
  act(() => {
    target.dispatchEvent(event);
  });
}

/** 命中 / 滚屏按帧合并,断言前要等一帧 */
function nextFrame() {
  return act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 24));
  });
}

function render(reorders: [number, number][], activated: string[]) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root.render(
      <DocTabs
        tabs={tabs}
        activeId="t0"
        names={new Map<string, string>()}
        icons={new Map<string, string>()}
        saveState="saved"
        onActivate={(id) => activated.push(id)}
        onClose={() => undefined}
        onCloseOthers={() => undefined}
        onCloseLeft={() => undefined}
        onCloseRight={() => undefined}
        onReorder={(from, to) => reorders.push([from, to])}
        onReveal={() => undefined}
      />,
    );
  });
}

describe("标签页指针拖拽排序", () => {
  it("拖到另一个 tab 上松手 → onReorder;松手后的 click 被拦下,不切换 tab", async () => {
    mockLayout();
    const reorders: [number, number][] = [];
    const activated: string[] = [];
    render(reorders, activated);
    const tab0 = container.querySelector('[data-tab-index="0"]')!;
    firePointer(tab0, "pointerdown", 10, 10);
    firePointer(window, "pointermove", 250, 12); // 越过阈值,落在 tab 2 上
    await nextFrame();
    expect(container.querySelector('[data-tab-index="0"]')!.className).toContain("opacity-55");
    expect(container.querySelector('[data-tab-index="2"]')!.className).toContain("border-primary/40");
    firePointer(window, "pointerup", 250, 12);
    expect(reorders).toEqual([[0, 2]]);
    // 浏览器在 pointerup 后派发的 click:捕获阶段拦掉,不得到达 tab 的 onClick
    act(() => {
      container
        .querySelector('[role="tablist"]')!
        .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    expect(activated).toEqual([]);
  });

  it("Esc 取消:不提交,拖拽态样式复原", async () => {
    mockLayout();
    const reorders: [number, number][] = [];
    render(reorders, []);
    const tab0 = container.querySelector('[data-tab-index="0"]')!;
    firePointer(tab0, "pointerdown", 10, 10);
    firePointer(window, "pointermove", 250, 12);
    await nextFrame();
    expect(container.querySelector('[data-tab-index="0"]')!.className).toContain("opacity-55");
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    expect(container.querySelector('[data-tab-index="0"]')!.className).not.toContain("opacity-55");
    firePointer(window, "pointerup", 250, 12);
    expect(reorders).toEqual([]);
  });

  it("没越过阈值 = 普通点击:不进入拖拽,click 照常激活 tab", () => {
    mockLayout();
    const reorders: [number, number][] = [];
    const activated: string[] = [];
    render(reorders, activated);
    const tab0 = container.querySelector('[data-tab-index="0"]')!;
    firePointer(tab0, "pointerdown", 10, 10);
    firePointer(window, "pointermove", 11, 11);
    firePointer(window, "pointerup", 11, 11);
    expect(container.querySelector('[data-tab-index="0"]')!.className).not.toContain("opacity-55");
    act(() => {
      tab0.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    expect(activated).toEqual(["t0"]);
    expect(reorders).toEqual([]);
  });
});
