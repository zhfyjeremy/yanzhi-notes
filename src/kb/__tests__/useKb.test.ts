import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { kbBackend } from "../backend";
import { useKb } from "../useKb";
import { DEFAULT_SETTINGS } from "../../settings";

/** 标题 Enter 改名会先于编辑器 300ms 去抖回调到达;useKb 必须先收稿再落盘改名。 */
describe("useKb 标题改名保存", () => {
  let root: Root | null = null;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
  });

  afterEach(() => {
    if (root) act(() => root!.unmount());
    root = null;
    localStorage.clear();
  });

  it("renameEntry 前冲刷编辑器注册的未去抖稿", async () => {
    let kb!: ReturnType<typeof useKb>;
    function Harness() {
      kb = useKb(DEFAULT_SETTINGS);
      return null;
    }
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () => {
      root!.render(createElement(Harness));
      await Promise.resolve();
    });
    await act(async () => {
      await kb.openKbAt("/mock-kb");
    });
    await act(async () => {
      await kb.createDoc("", "未命名文档", "");
    });
    const oldPath = kb.currentPath;
    if (oldPath !== "未命名文档.md") throw new Error(`新建文档路径异常:${oldPath}`);

    act(() => {
      kb.setBeforeSwitch(() => kb.onMarkdownChange("刚输入的正文，还未到 300ms 去抖"));
    });
    await act(async () => {
      await kb.renameEntry(oldPath, "新名字");
    });

    expect(kb.currentPath).toBe("新名字.md");
    await expect(kbBackend.readDoc("/mock-kb", "新名字.md")).resolves.toBe(
      "刚输入的正文，还未到 300ms 去抖",
    );
  });

  it("改名联动后,已打开的引用文档切回时读到磁盘上的新链接", async () => {
    let kb!: ReturnType<typeof useKb>;
    function Harness() {
      kb = useKb(DEFAULT_SETTINGS);
      return null;
    }
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () => {
      root!.render(createElement(Harness));
      await Promise.resolve();
    });
    await act(async () => {
      await kb.openKbAt("/mock-kb");
    });

    await act(async () => {
      await kb.createDoc("", "被引用", "");
    });
    await act(async () => {
      await kb.createDoc("", "引用者", "");
    });
    act(() => {
      kb.onMarkdownChange("看这里:[[被引用]]");
    });
    await act(async () => {
      await kb.flushSave();
    });
    await act(async () => {
      await kb.openDoc("被引用.md");
    });
    await act(async () => {
      await kb.renameEntry("被引用.md", "未命名文档2");
    });
    await expect(kbBackend.readDoc("/mock-kb", "引用者.md")).resolves.toBe(
      "看这里:[[未命名文档2]]",
    );

    // 引用者一直开在另一个 tab:切回去必须重新读盘,不能吃旧缓存。
    await act(async () => {
      await kb.openDoc("引用者.md");
    });
    expect(kb.markdown).toBe("看这里:[[未命名文档2]]");
  });
});

/** 目录树右键「创建副本」:同目录落「<标题> 副本」,正文必须是用户眼前的那份。 */
describe("useKb 创建副本", () => {
  let root: Root | null = null;
  let kb!: ReturnType<typeof useKb>;
  function Harness() {
    kb = useKb(DEFAULT_SETTINGS);
    return null;
  }

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    if (root) act(() => root!.unmount());
    root = null;
    localStorage.clear();
  });

  async function boot() {
    await act(async () => {
      root!.render(createElement(Harness));
      await Promise.resolve();
    });
    await act(async () => {
      await kb.openKbAt("/mock-kb");
    });
  }

  it("复制当前文档:先收编辑器去抖稿,正文取当前内容(含未保存修改),副本落在同目录并打开", async () => {
    await boot();
    await act(async () => {
      await kb.createDoc("", "原始文档", "磁盘上的正文");
    });
    act(() => {
      kb.setTreeIcon("原始文档.md", false, "file-code");
    });
    act(() => {
      kb.setBeforeSwitch(() => kb.onMarkdownChange("刚输入,尚未落盘"));
    });
    let created: string | null = null;
    await act(async () => {
      created = await kb.duplicateDoc("原始文档.md");
    });
    expect(created).toBe("原始文档 副本.md");
    expect(kb.currentPath).toBe("原始文档 副本.md");
    await expect(kbBackend.readDoc("/mock-kb", "原始文档 副本.md")).resolves.toBe("刚输入,尚未落盘");
    // 图标继承原文
    expect(kb.entryIcons.get("原始文档 副本.md")).toBe("file-code");
  });

  it("复制非当前文档:从磁盘读正文;重名按 dedupe 追加 (2);子文件夹内副本留在同一文件夹", async () => {
    await boot();
    await act(async () => {
      await kb.createDoc("", "A", "A 的正文");
    });
    let folder = "";
    await act(async () => {
      folder = (await kb.createFolder("", "子夹")) ?? "";
    });
    await act(async () => {
      await kb.createDoc(folder, "C", "C 的正文"); // 当前文档变为 C,A 不是当前文档
    });
    let copy: string | null = null;
    await act(async () => {
      copy = await kb.duplicateDoc("A.md");
    });
    expect(copy).toBe("A 副本.md");
    // 原文没设图标:副本也不写图标偏好
    expect(kb.entryIcons.has("A 副本.md")).toBe(false);
    await expect(kbBackend.readDoc("/mock-kb", "A 副本.md")).resolves.toBe("A 的正文");

    let second: string | null = null;
    await act(async () => {
      second = await kb.duplicateDoc("A.md");
    });
    expect(second).toBe("A 副本 (2).md");

    let inFolder: string | null = null;
    await act(async () => {
      inFolder = await kb.duplicateDoc(folder + "/C.md");
    });
    expect(inFolder).toBe(folder + "/C 副本.md");
  });

  it("非文档(文件夹)不复制,返回 null", async () => {
    await boot();
    let folder = "";
    await act(async () => {
      folder = (await kb.createFolder("", "夹")) ?? "";
    });
    let created: string | null = "x";
    await act(async () => {
      created = await kb.duplicateDoc(folder);
    });
    expect(created).toBeNull();
  });
});

/** 知识库打开未缓存文档要亮 loading;命中缓存切回不亮,避免每次切 tab 都闪一下。 */
describe("useKb 未缓存文档 loading", () => {
  let root: Root | null = null;
  let kb!: ReturnType<typeof useKb>;
  const loadingStates: boolean[] = [];
  function Harness() {
    kb = useKb(DEFAULT_SETTINGS);
    loadingStates.push(kb.docLoading);
    return null;
  }

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    loadingStates.length = 0;
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    if (root) act(() => root!.unmount());
    root = null;
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("首次打开未缓存文档期间 docLoading 为 true;命中缓存切回不置位也不读盘", async () => {
    await act(async () => {
      root!.render(createElement(Harness));
      await Promise.resolve();
    });
    await act(async () => {
      await kb.openKbAt("/mock-kb");
    });
    // 直接落盘两篇文档:不走 createDoc 的 openDoc,保证都还没进缓存
    await kbBackend.createDoc("/mock-kb", "", "甲", "甲正文");
    await kbBackend.createDoc("/mock-kb", "", "乙", "乙正文");

    let resolveRead!: (content: string) => void;
    const readSpy = vi.spyOn(kbBackend, "readDoc").mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveRead = resolve;
        }),
    );

    loadingStates.length = 0;
    let opening!: Promise<void>;
    await act(async () => {
      opening = kb.openDoc("甲.md");
      await Promise.resolve();
    });
    expect(kb.docLoading).toBe(true);
    expect(loadingStates).toContain(true);

    await act(async () => {
      resolveRead("甲正文");
      await opening;
    });
    expect(kb.docLoading).toBe(false);
    expect(kb.markdown).toBe("甲正文");

    // 乙:未缓存,走真实读盘(顺便让乙进缓存、甲留在缓存里)
    readSpy.mockRestore();
    await act(async () => {
      await kb.openDoc("乙.md");
    });
    expect(kb.currentPath).toBe("乙.md");

    // 切回甲:命中缓存,不亮 loading、不再读盘
    const readAgain = vi.spyOn(kbBackend, "readDoc");
    loadingStates.length = 0;
    await act(async () => {
      await kb.openDoc("甲.md");
    });
    expect(kb.currentPath).toBe("甲.md");
    expect(kb.markdown).toBe("甲正文");
    expect(readAgain).not.toHaveBeenCalled();
    expect(loadingStates.every((state) => !state)).toBe(true);
  });
});
