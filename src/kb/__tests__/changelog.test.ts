import { describe, expect, it } from "vitest";
import { APP_VERSION } from "../../version";
import { CHANGELOG, filterChangelog } from "../../changelog";

describe("changelog", () => {
  it("keeps the newest release first and marks the installed version", () => {
    expect(CHANGELOG[0]?.version).toBe(APP_VERSION);
    expect(CHANGELOG.filter((release) => release.current)).toHaveLength(1);
  });

  it("only uses known changelog categories", () => {
    const kinds = new Set(CHANGELOG.flatMap((release) => release.items.map((item) => item.kind)));
    expect([...kinds].every((kind) => ["feature", "fix", "improvement"].includes(kind))).toBe(true);
  });

  it("does not render empty entries", () => {
    expect(CHANGELOG.every((release) => release.items.length > 0)).toBe(true);
  });

  it("keeps release identifiers unique for collapse state", () => {
    expect(new Set(CHANGELOG.map((release) => release.version)).size).toBe(CHANGELOG.length);
  });

  it("filters entries while preserving release order", () => {
    const releases = [
      {
        version: "0.2.0",
        date: "2026-12-25",
        current: true,
        items: [{ kind: "feature" as const, text: "新增批量导出" }],
      },
      {
        version: "0.1.0",
        date: "2026-12-01",
        items: [
          { kind: "fix" as const, text: "修复启动崩溃" },
          { kind: "feature" as const, text: "新增导入" },
        ],
      },
    ];

    expect(filterChangelog(releases, "fix", "").map((release) => release.version)).toEqual([
      "0.1.0",
    ]);
    expect(filterChangelog(releases, "feature", "导入")).toEqual([
      {
        version: "0.1.0",
        date: "2026-12-01",
        items: [{ kind: "feature", text: "新增导入" }],
      },
    ]);
    expect(filterChangelog(releases, "all", "0.1.0")).toEqual([releases[1]]);
  });
});
