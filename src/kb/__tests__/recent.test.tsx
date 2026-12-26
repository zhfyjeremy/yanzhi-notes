import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { kbBackend } from "../backend";
import { WelcomePage } from "../WelcomePage";

describe("最近打开记录移除", () => {
  let root: Root | null = null;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
  });

  afterEach(() => {
    if (root) act(() => root!.unmount());
    root = null;
    localStorage.clear();
    document.body.innerHTML = "";
  });

  it("移除最近知识库时清空 last 与所属 lastDoc", async () => {
    localStorage.setItem(
      "yz-mock-recent-v1",
      JSON.stringify({
        last: "/users/a",
        recent: ["/users/a", "/users/b"],
        lastDoc: "old.md",
      }),
    );

    await kbBackend.removeRecent("/users/a");

    expect(await kbBackend.getRecent()).toEqual({
      last: null,
      recent: ["/users/b"],
      lastDoc: null,
    });
  });

  it("移除最近 Markdown 记录不影响其它记录", async () => {
    localStorage.setItem(
      "yz-mock-single-recent-v1",
      JSON.stringify({ recent: ["/tmp/a.md", "/tmp/b.md"] }),
    );

    await kbBackend.removeRecentFile("/tmp/a.md");

    expect(await kbBackend.getRecentFiles()).toEqual({ recent: ["/tmp/b.md"] });
  });

  it("欢迎页卡片删除按钮只触发移除回调，不触发打开", async () => {
    const removedRoots: string[] = [];
    const removedFiles: string[] = [];
    const openedRoots: string[] = [];
    const openedFiles: string[] = [];
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    const props = {
      recent: ["/tmp/知识库"],
      recentFiles: ["/tmp/note.md"],
      bootError: null,
      onPickCreate: () => Promise.resolve(null),
      onForceCreate: () => Promise.resolve(null),
      onPickOpen: () => Promise.resolve(null),
      onOpenRecent: (root: string) => {
        openedRoots.push(root);
        return Promise.resolve(null);
      },
      onRemoveRecent: (root: string) => {
        removedRoots.push(root);
        return Promise.resolve(null);
      },
      onPickSingleFile: () => Promise.resolve(null),
      onOpenRecentFile: (path: string) => {
        openedFiles.push(path);
        return Promise.resolve(null);
      },
      onRemoveRecentFile: (path: string) => {
        removedFiles.push(path);
        return Promise.resolve(null);
      },
    };

    await act(async () => {
      root!.render(createElement(WelcomePage, props));
      await Promise.resolve();
    });

    const [deleteRoot, deleteFile] = [
      ...container.querySelectorAll<HTMLButtonElement>("button[aria-label^='删除最近记录：']"),
    ];
    expect(deleteRoot).toBeTruthy();
    expect(deleteFile).toBeTruthy();

    await act(async () => {
      deleteRoot.click();
      deleteFile.click();
      await Promise.resolve();
    });

    expect(removedRoots).toEqual(["/tmp/知识库"]);
    expect(removedFiles).toEqual(["/tmp/note.md"]);
    expect(openedRoots).toEqual([]);
    expect(openedFiles).toEqual([]);
  });

  it("打开最近文件提示不存在时提供删除记录按钮，点击后移除并清掉错误", async () => {
    const removedFiles: string[] = [];
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(
        createElement(WelcomePage, {
          recent: [],
          recentFiles: ["/tmp/missing.md"],
          bootError: null,
          onPickCreate: () => Promise.resolve(null),
          onForceCreate: () => Promise.resolve(null),
          onPickOpen: () => Promise.resolve(null),
          onOpenRecent: () => Promise.resolve(null),
          onRemoveRecent: () => Promise.resolve(null),
          onPickSingleFile: () => Promise.resolve(null),
          onOpenRecentFile: () =>
            Promise.resolve("无法打开「missing.md」:文件不存在或已被移动"),
          onRemoveRecentFile: (path: string) => {
            removedFiles.push(path);
            return Promise.resolve(null);
          },
        }),
      );
      await Promise.resolve();
    });

    const openBtn = container.querySelector<HTMLButtonElement>("button[title='/tmp/missing.md']");
    expect(openBtn).toBeTruthy();
    await act(async () => {
      openBtn!.click();
      await Promise.resolve();
    });
    expect(container.textContent).toContain("文件不存在或已被移动");

    const deleteBtn = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (btn) => btn.textContent === "删除记录",
    );
    expect(deleteBtn).toBeTruthy();
    await act(async () => {
      deleteBtn!.click();
      await Promise.resolve();
    });

    expect(removedFiles).toEqual(["/tmp/missing.md"]);
    expect(container.textContent).not.toContain("文件不存在或已被移动");
    expect(
      [...container.querySelectorAll<HTMLButtonElement>("button")].some(
        (btn) => btn.textContent === "删除记录",
      ),
    ).toBe(false);
  });

  it("最近打开超过 5 条时全部展示，且滚动容器可独立滚动", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    const recentFiles = Array.from({ length: 8 }, (_, i) => `/tmp/note-${i + 1}.md`);
    await act(async () => {
      root!.render(
        createElement(WelcomePage, {
          recent: ["/tmp/kb-a", "/tmp/kb-b", "/tmp/kb-c", "/tmp/kb-d", "/tmp/kb-e", "/tmp/kb-f"],
          recentFiles,
          bootError: null,
          onPickCreate: () => Promise.resolve(null),
          onForceCreate: () => Promise.resolve(null),
          onPickOpen: () => Promise.resolve(null),
          onOpenRecent: () => Promise.resolve(null),
          onRemoveRecent: () => Promise.resolve(null),
          onPickSingleFile: () => Promise.resolve(null),
        }),
      );
      await Promise.resolve();
    });

    const scroll = container.querySelector<HTMLElement>("[data-recent-scroll]");
    expect(scroll).toBeTruthy();
    expect(scroll!.className).toContain("overflow-y-auto");
    expect(container.querySelectorAll("button[title^='/tmp/note-']")).toHaveLength(8);
    expect(container.querySelectorAll("button[title^='/tmp/kb-']")).toHaveLength(6);
  });

  it("Windows 盘符父路径不显示多余的前导斜杠", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(
        createElement(WelcomePage, {
          recent: ["C:\\Users\\EDY\\Desktop\\mykb"],
          recentFiles: ["D:\\notes\\demo.md"],
          bootError: null,
          onPickCreate: () => Promise.resolve(null),
          onForceCreate: () => Promise.resolve(null),
          onPickOpen: () => Promise.resolve(null),
          onOpenRecent: () => Promise.resolve(null),
          onRemoveRecent: () => Promise.resolve(null),
          onPickSingleFile: () => Promise.resolve(null),
        }),
      );
      await Promise.resolve();
    });
    expect(container.textContent).toContain("C:/Users/EDY/Desktop");
    expect(container.textContent).toContain("D:/notes");
    expect(container.textContent).not.toContain("/C:/");
  });
});
