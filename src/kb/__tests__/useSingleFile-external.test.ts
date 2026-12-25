import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { kbBackend } from "../backend";
import { useSingleFile } from "../useSingleFile";

const FILES_KEY = "yz-mock-single-files-v1";

/**
 * 外部修改不再静默重载:本地干净时顶部提示条等用户确认(「确定」加载磁盘版本 /
 * 「忽略」保留当前内容);本地有未保存修改时仍走冲突弹窗。
 */
describe("useSingleFile 外部修改提示", () => {
  let root: Root | null = null;
  let listeners: ((path: string) => void)[] = [];

  const setDisk = (content: string) => {
    localStorage.setItem(FILES_KEY, JSON.stringify({ "/mock-single/a.md": content }));
  };

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    setDisk("# 原内容\n");
    listeners = [];
    vi.spyOn(kbBackend, "listenSingleFileEvent").mockImplementation(async (cb) => {
      listeners.push(cb);
      return () => {};
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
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

  async function emitExternal(path: string) {
    await act(async () => {
      for (const cb of listeners) cb(path);
      await Promise.resolve();
    });
  }

  it("本地干净时外部修改只提示,不自动替换内容;确定后才加载磁盘版本", async () => {
    const get = await mount();
    await act(async () => {
      await get().openFile("/mock-single/a.md");
    });
    expect(get().markdown).toBe("# 原内容\n");

    setDisk("# 外部改过\n");
    await emitExternal("/mock-single/a.md");

    expect(get().externalUpdate).toBe(true);
    expect(get().markdown).toBe("# 原内容\n");
    expect(get().dirty).toBe(false);

    await act(async () => {
      await get().confirmExternalReload();
    });
    expect(get().externalUpdate).toBe(false);
    expect(get().markdown).toBe("# 外部改过\n");
    expect(get().dirty).toBe(false);
    expect(get().saveState).toBe("saved");
  });

  it("忽略提示后保留当前内容;内容未变的外部事件不提示", async () => {
    const get = await mount();
    await act(async () => {
      await get().openFile("/mock-single/a.md");
    });

    // 外部事件但磁盘内容没变:不提示
    await emitExternal("/mock-single/a.md");
    expect(get().externalUpdate).toBe(false);

    setDisk("# 外部改过\n");
    await emitExternal("/mock-single/a.md");
    expect(get().externalUpdate).toBe(true);
    await act(async () => {
      get().dismissExternalUpdate();
    });
    expect(get().externalUpdate).toBe(false);
    expect(get().markdown).toBe("# 原内容\n");
  });

  it("提示条期间开始编辑:点确定不丢本地修改,转冲突弹窗", async () => {
    const get = await mount();
    await act(async () => {
      await get().openFile("/mock-single/a.md");
    });
    setDisk("# 外部改过\n");
    await emitExternal("/mock-single/a.md");
    expect(get().externalUpdate).toBe(true);

    await act(async () => {
      get().onMarkdownChange("# 本地修改\n");
    });
    await act(async () => {
      await get().confirmExternalReload();
    });
    expect(get().externalUpdate).toBe(false);
    expect(get().externalChange).toBe(true);
    expect(get().markdown).toBe("# 原内容\n");
    expect(get().dirty).toBe(true);
  });

  it("本地有未保存修改时外部修改直接弹冲突,不出现提示条", async () => {
    const get = await mount();
    await act(async () => {
      await get().openFile("/mock-single/a.md");
    });
    await act(async () => {
      get().onMarkdownChange("# 本地修改\n");
    });
    setDisk("# 外部改过\n");
    await emitExternal("/mock-single/a.md");
    expect(get().externalUpdate).toBe(false);
    expect(get().externalChange).toBe(true);
  });
});
