import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { KbCatalogPage } from "../KbCatalogPage";
import type { TreeNode } from "../types";

/**
 * 首页(= 原目录页):整页目录是树的只读摊开视图,顶部展示知识库信息与欢迎介绍。
 * 锁定:文件夹层级与计数、点击打开回调、按名称/标签筛选、空库空状态。
 */

const tree: TreeNode[] = [
  { path: "开始使用.md", name: "开始使用", isDir: false, children: [] },
  {
    path: "随笔",
    name: "随笔",
    isDir: true,
    children: [
      {
        path: "随笔/第一篇.md",
        name: "第一篇",
        isDir: false,
        children: [],
        createdAt: new Date(2026, 10, 21, 22, 42).getTime(),
        updatedAt: new Date(2026, 10, 21, 22, 42).getTime(),
      },
      { path: "随笔/第二篇.md", name: "第二篇", isDir: false, children: [] },
      {
        path: "随笔/旧稿",
        name: "旧稿",
        isDir: true,
        createdAt: new Date(2026, 10, 20, 9, 5).getTime(),
        children: [{ path: "随笔/旧稿/弃用.md", name: "弃用", isDir: false, children: [] }],
      },
    ],
  },
];

const tagsByDoc = new Map<string, string[]>([
  ["随笔/第一篇.md", ["随笔", "灵感"]],
  ["随笔/第二篇.md", ["随笔"]],
]);
const docsByTag = (tag: string) =>
  new Set([...tagsByDoc.entries()].filter(([, tags]) => tags.includes(tag)).map(([rel]) => rel));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(overrides: Partial<Parameters<typeof KbCatalogPage>[0]> = {}) {
  const props = {
    kbName: "我的知识库",
    tree,
    currentPath: null,
    icons: new Map<string, string>(),
    pinned: new Set<string>(),
    allTags: ["随笔", "灵感"],
    docsByTag,
    onOpenDoc: vi.fn(),
    onCreateDoc: vi.fn(),
    ...overrides,
  };
  act(() => root.render(<KbCatalogPage {...props} />));
  return props;
}

const buttons = () => [...container.querySelectorAll("button")];

function setQuery(value: string) {
  const input = container.querySelector<HTMLInputElement>('input[aria-label="筛选目录文档"]')!;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("知识库首页", () => {
  it("按文件夹层级摊开目录并显示统计与时间", () => {
    render();
    expect(container.textContent).toContain("我的知识库");
    expect(container.textContent).toContain("从这里开始");
    expect(container.textContent).toContain("共 4 篇文档 · 2 个文件夹");
    expect(container.textContent).toContain("随笔");
    // 第一级默认展开 → 可见子文件夹与子文档;嵌套文件夹默认折叠 → 「弃用」先不显示
    expect(container.textContent).toContain("旧稿");
    expect(container.textContent).toContain("第一篇");
    expect(container.textContent).not.toContain("弃用");
    // 标签展示在文档行内
    expect(container.textContent).toContain("#灵感");
    // 文档右侧展示更新时间,文件夹展示创建时间
    expect(container.textContent).toContain("11-21 22:42");
    expect(container.textContent).toContain("11-20 09:05");
  });

  it("根级文件夹默认展开、嵌套文件夹默认折叠,均可点击切换", () => {
    render();
    const folderRow = (name: string) =>
      buttons().find(
        (b) => b.getAttribute("aria-expanded") !== null && b.textContent?.includes(name),
      );
    // 根级默认展开
    expect(folderRow("随笔")!.getAttribute("aria-expanded")).toBe("true");
    // 嵌套默认折叠
    expect(folderRow("旧稿")!.getAttribute("aria-expanded")).toBe("false");
    act(() => folderRow("旧稿")!.click());
    expect(container.textContent).toContain("弃用");
    expect(folderRow("旧稿")!.getAttribute("aria-expanded")).toBe("true");
    // 根级点击可折叠
    act(() => folderRow("随笔")!.click());
    expect(folderRow("随笔")!.getAttribute("aria-expanded")).toBe("false");
    expect(container.textContent).not.toContain("第一篇");
    // 搜索命中折叠文件夹里的文档时仍要显示
    setQuery("弃用");
    expect(container.textContent).toContain("弃用");
  });

  it("点击文档行打开对应文档", () => {
    const props = render();
    const row = buttons().find((b) => b.textContent?.includes("第一篇"));
    expect(row).toBeTruthy();
    act(() => row!.click());
    expect(props.onOpenDoc).toHaveBeenCalledWith("随笔/第一篇.md");
  });

  it("按名称筛选并支持按标签筛选,无结果时给出空态", () => {
    render();
    setQuery("第二");
    expect(container.textContent).toContain("匹配 1 篇文档");
    expect(container.textContent).not.toContain("第一篇");

    setQuery("灵感");
    expect(container.textContent).toContain("匹配 1 篇文档");
    expect(container.textContent).toContain("第一篇");

    setQuery("不存在的词");
    expect(container.textContent).toContain("没有匹配「不存在的词」的文档");
    const clear = buttons().find((b) => b.textContent?.includes("清除筛选"));
    expect(clear).toBeTruthy();
    act(() => clear!.click());
    expect(container.textContent).toContain("共 4 篇文档 · 2 个文件夹");
  });

  it("空知识库给出空状态并可新建文档", () => {
    const props = render({ tree: [] });
    expect(container.textContent).toContain("知识库还没有文档");
    const create = buttons().find((b) => b.textContent?.includes("新建文档"));
    expect(create).toBeTruthy();
    act(() => create!.click());
    expect(props.onCreateDoc).toHaveBeenCalled();
  });

  it("首页欢迎卡片支持自定义内容与就地编辑", () => {
    const onSaveCatalogIntro = vi.fn();
    render({
      catalogIntro: { title: "欢迎使用", body: "第一段\n\n第二段" },
      onSaveCatalogIntro,
    });
    expect(container.textContent).toContain("欢迎使用");
    expect(container.textContent).toContain("第一段");
    expect(container.textContent).toContain("第二段");

    const edit = container.querySelector<HTMLButtonElement>(
      'button[aria-label="编辑从这里开始内容"]',
    )!;
    act(() => edit.click());
    const titleInput = container.querySelector<HTMLInputElement>(
      'input[aria-label="从这里开始标题"]',
    )!;
    const bodyInput = container.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="从这里开始正文"]',
    )!;
    expect(titleInput.value).toBe("欢迎使用");
    expect(bodyInput.value).toBe("第一段\n\n第二段");

    const setValue = (
      el: HTMLInputElement | HTMLTextAreaElement,
      value: string,
    ) => {
      const proto =
        el instanceof HTMLTextAreaElement
          ? window.HTMLTextAreaElement.prototype
          : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
      act(() => {
        setter.call(el, value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    setValue(titleInput, "自定义标题");
    setValue(bodyInput, "自定义正文");
    const save = buttons().find((b) => b.textContent === "保存")!;
    act(() => save.click());
    expect(onSaveCatalogIntro).toHaveBeenCalledWith({
      title: "自定义标题",
      body: "自定义正文",
    });
  });

  it("欢迎卡片编辑时可恢复默认内容", () => {
    const onSaveCatalogIntro = vi.fn();
    const props = render({
      catalogIntro: { title: "欢迎使用", body: "第一段" },
      onSaveCatalogIntro,
    });
    act(() =>
      container
        .querySelector<HTMLButtonElement>('button[aria-label="编辑从这里开始内容"]')!
        .click(),
    );
    const reset = buttons().find((b) => b.textContent === "恢复默认")!;
    act(() => reset.click());
    expect(onSaveCatalogIntro).toHaveBeenCalledWith(null);
    expect(container.querySelector('textarea[aria-label="从这里开始正文"]')).toBeNull();
    // 父层将 catalogIntro 置空后回到内置文案
    act(() => root.render(<KbCatalogPage {...props} catalogIntro={null} />));
    expect(container.textContent).toContain("从这里开始");
  });
});
