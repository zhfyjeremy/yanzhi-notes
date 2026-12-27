import { useMemo, useState } from "react";
import { Bug, ChevronDown, Gauge, History, Search, Sparkles } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useSettings } from "../settings";
import { CHANGELOG, filterChangelog, type ChangelogCategoryFilter, type ChangelogKind } from "../changelog";

/** 更新日志独立窗口(hash 路由 #/changelog):入口在菜单栏「帮助」 */
export function ChangelogWindow() {
  useSettings();
  const [category, setCategory] = useState<ChangelogCategoryFilter>("all");
  const [query, setQuery] = useState("");
  const [expandedReleases, setExpandedReleases] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(CHANGELOG.map((release, index) => [release.version, index === 0])),
  );

  const categoryMeta: Record<ChangelogKind, { label: string; icon: typeof Sparkles }> = {
    feature: { label: "新功能", icon: Sparkles },
    improvement: { label: "优化", icon: Gauge },
    fix: { label: "问题修复", icon: Bug },
  };
  const filters: { id: ChangelogCategoryFilter; label: string; icon: typeof History }[] = [
    { id: "all", label: "全部", icon: History },
    { id: "feature", label: "新功能", icon: Sparkles },
    { id: "improvement", label: "优化", icon: Gauge },
    { id: "fix", label: "问题修复", icon: Bug },
  ];

  const categoryCounts = useMemo(
    () =>
      CHANGELOG.reduce(
        (counts, release) => {
          counts.all += release.items.length;
          for (const item of release.items) counts[item.kind] += 1;
          return counts;
        },
        { all: 0, feature: 0, improvement: 0, fix: 0 },
      ),
    [],
  );
  const filteredReleases = useMemo(
    () => filterChangelog(CHANGELOG, category, query),
    [category, query],
  );
  const hasActiveFilter = category !== "all" || query.trim().length > 0;
  const toggleRelease = (version: string) =>
    setExpandedReleases((current) => ({ ...current, [version]: !current[version] }));

  return (
    <div className="bg-editor text-foreground flex h-screen flex-col overflow-hidden">
      <header className="shrink-0 px-8 pt-8 pb-4">
        <div className="mx-auto flex max-w-[720px] items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-[22px] leading-7 font-semibold tracking-[-0.02em]">更新日志</h1>
            <p className="text-muted-foreground mt-1 text-[13px]">
              查看每个版本的新功能、体验优化与问题修复
            </p>
          </div>
          <span className="bg-settings-group text-primary flex size-10 shrink-0 items-center justify-center rounded-full">
            <History className="size-4.5" />
          </span>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto px-8">
        <div className="mx-auto max-w-[720px] pb-10">
          <div className="space-y-3">
            <div className="bg-editor/90 sticky top-0 z-10 space-y-3 pt-1 pb-4 backdrop-blur-xl">
              <label className="relative block">
                <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2" />
                <Input
                  aria-label="搜索更新日志"
                  className="bg-settings-group h-9 rounded-xl border-transparent pl-9 text-[13px] focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-ring/35 dark:bg-settings-group dark:focus-visible:border-transparent"
                  placeholder="搜索版本或更新内容"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <div
                className="bg-settings-group inline-flex flex-wrap items-center gap-1 rounded-xl p-1"
                role="group"
                aria-label="按更新类型筛选"
              >
                {filters.map((filter) => {
                  const Icon = filter.icon;
                  const active = category === filter.id;
                  return (
                    <button
                      key={filter.id}
                      type="button"
                      aria-pressed={active}
                      className={cn(
                        "flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs transition-all",
                        active
                          ? "bg-editor text-foreground font-medium shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                      onClick={() => setCategory(filter.id)}
                    >
                      <Icon className={cn("size-3.5", active && "text-primary")} />
                      <span>{filter.label}</span>
                      <span
                        className={cn(
                          "rounded-md px-1.5 py-px text-[10px] leading-4 tabular-nums",
                          active ? "bg-settings-group text-muted-foreground" : "text-muted-foreground/70",
                        )}
                      >
                        {categoryCounts[filter.id]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {filteredReleases.length === 0 ? (
              <div className="bg-settings-group text-muted-foreground flex flex-col items-center gap-2 rounded-xl py-12 text-xs">
                <Search className="size-5 opacity-40" />
                没有匹配的更新记录
              </div>
            ) : (
              <div>
                {filteredReleases.map((release, index) => {
                  const groups = (["feature", "improvement", "fix"] as const)
                    .map((kind) => ({
                      kind,
                      items: release.items.filter((item) => item.kind === kind),
                    }))
                    .filter((group) => group.items.length > 0);
                  const expanded = hasActiveFilter || Boolean(expandedReleases[release.version]);
                  const isLast = index === filteredReleases.length - 1;

                  return (
                    <div key={`${release.version}-${release.date}`} className="relative pl-5">
                      <span
                        aria-hidden="true"
                        className={cn(
                          "ring-editor absolute top-[17px] left-[3px] z-10 size-[7px] rounded-full ring-[3px]",
                          release.current ? "bg-primary" : "bg-foreground/20",
                        )}
                      />
                      {!isLast && (
                        <span
                          aria-hidden="true"
                          className="bg-settings-separator absolute top-[28px] bottom-0 left-[6px] w-px"
                        />
                      )}
                      <section className="pb-2">
                        <button
                          type="button"
                          className="group hover:bg-settings-group/70 -mx-2 flex w-[calc(100%+1rem)] cursor-pointer items-start gap-3 rounded-xl px-2 py-2 text-left transition-colors"
                          aria-expanded={expanded}
                          onClick={() => toggleRelease(release.version)}
                        >
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-2">
                              <span className="text-foreground text-[15px] font-semibold tracking-[-0.01em] tabular-nums">
                                v{release.version}
                              </span>
                              {release.current && (
                                <span className="bg-selection text-primary rounded-full px-2 py-0.5 text-[10px] font-medium">
                                  当前
                                </span>
                              )}
                            </span>
                            <span className="text-muted-foreground mt-1 flex items-center gap-1.5 text-[11px]">
                              <span className="tabular-nums">{release.date}</span>
                              <span className="bg-muted-foreground/35 size-0.5 rounded-full" />
                              <span>{release.items.length} 条更新</span>
                            </span>
                          </span>
                          <ChevronDown
                            className={cn(
                              "text-muted-foreground/70 group-hover:text-muted-foreground mt-1 size-4 shrink-0 transition-transform duration-200",
                              expanded && "rotate-180",
                            )}
                          />
                        </button>

                        {expanded && (
                          <div className="space-y-4 pt-2 pb-2 pl-1">
                            {groups.map(({ kind, items }) => {
                              const meta = categoryMeta[kind];
                              const Icon = meta.icon;
                              return (
                                <div key={kind} className="space-y-1.5">
                                  <div className="flex items-center gap-2">
                                    <span
                                      className={cn(
                                        "flex size-5 items-center justify-center rounded-md",
                                        kind === "feature" && "bg-primary/10 text-primary",
                                        kind === "improvement" &&
                                          "bg-settings-group text-muted-foreground",
                                        kind === "fix" && "bg-destructive/10 text-destructive",
                                      )}
                                    >
                                      <Icon className="size-3" />
                                    </span>
                                    <span className="text-foreground/75 text-xs font-medium">
                                      {meta.label}
                                    </span>
                                    <span className="bg-settings-separator h-px flex-1" />
                                    <span className="text-muted-foreground/70 text-[10px] tabular-nums">
                                      {items.length}
                                    </span>
                                  </div>
                                  <ul className="space-y-0.5">
                                    {items.map((item) => (
                                      <li
                                        key={item.text}
                                        className="text-foreground/85 hover:bg-settings-group/70 -mx-2 flex gap-2.5 rounded-lg px-2 py-1.5 text-[13px] leading-6 transition-colors"
                                      >
                                        <span
                                          aria-hidden="true"
                                          className={cn(
                                            "mt-[9px] size-1 shrink-0 rounded-full",
                                            kind === "feature" && "bg-primary/70",
                                            kind === "improvement" && "bg-foreground/25",
                                            kind === "fix" && "bg-destructive/70",
                                          )}
                                        />
                                        <span className="min-w-0">{item.text}</span>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </section>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
