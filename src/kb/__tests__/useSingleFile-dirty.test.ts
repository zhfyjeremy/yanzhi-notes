import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useSingleFile } from "../useSingleFile";

const FILES_KEY = "yz-mock-single-files-v1";
const DRAFT_KEY = "yz-mock-single-draft-v1";

/**
 * 单文件模式的脏态以「内容是否真的变了」为准,而不是「编辑器有没有回灌」:
 * 打开即脏 / 改回去仍提示未保存,都是误报。显式保存模式下误报会一直挂着,
 * 关闭还会弹确认,所以这条必须在 hook 层兜住(编辑器层的 docChanged 过滤是第一道)。
 */
describe("useSingleFile 脏态判定", () => {
  let root: Root | null = null;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    localStorage.setItem(
      FILES_KEY,
      JSON.stringify({ "/mock-single/a.md": "# 标题\n\n正文。\n\n- 列表项\n" }),
    );
  });

  afterEach(() => {
    if (root) act(() => root!.unmount());
    root = null;
    localStorage.clear();
  });

  async function mount() {
    let single!: ReturnType<typeof useSingleFile>;
    function Harness() {
      single = useSingleFile();
      return null;
    }
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(createElement(Harness));
      await Promise.resolve();
    });
    return () => single;
  }

  it("打开后编辑器回灌与磁盘一致的内容:不算脏", async () => {
    const get = await mount();
    await act(async () => {
      await get().openFile("/mock-single/a.md");
    });
    expect(get().dirty).toBe(false);
    await act(async () => {
      get().onMarkdownChange("# 标题\n\n正文。\n\n- 列表项\n");
    });
    expect(get().dirty).toBe(false);
    expect(get().saveState).toBe("saved");
  });

  it("真实修改算脏;改回原文后恢复干净,且不再落草稿", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const get = await mount();
      await act(async () => {
        await get().openFile("/mock-single/a.md");
      });
      const original = "# 标题\n\n正文。\n\n- 列表项\n";
      await act(async () => {
        get().onMarkdownChange("# 标题\n\n正文改了。\n\n- 列表项\n");
      });
      expect(get().dirty).toBe(true);
      expect(get().saveState).toBe("dirty");

      await act(async () => {
        get().onMarkdownChange(original);
      });
      expect(get().dirty).toBe(false);
      expect(get().saveState).toBe("saved");
      expect(get().getMarkdownNow()).toBe(original);

      // 脏态清掉后,1s 草稿定时器不应再把内容当草稿写出去
      await act(async () => {
        vi.advanceTimersByTime(1500);
      });
      expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
