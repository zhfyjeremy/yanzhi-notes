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
    <div className="bg-background text-foreground flex h-screen flex-col overflow-hidden">
      <header className="border-border-subtle bg-sidebar/80 shrink-0 border-b px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="bg-primary/10 text-primary flex size-9 shrink-0 items-center justify-center rounded-xl">
            <History className="size-4.5" />
          </span>
          <div className="min-w-0">
            <h1 className="text-base font-semibold">更新日志</h1>
            <p className="text-muted-foreground mt-0.5 text-xs">
              查看每个版本的新功能、体验优化与问题修复
            </p>
          </div>
        </div>
      </header>

      <main className="bg-editor min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl px-6 py-4">
          <div className="space-y-4">
            <div className="bg-editor/95 border-border-subtle/60 sticky top-0 z-10 -mx-1 space-y-2.5 border-b px-1 pt-1 pb-3 backdrop-blur-sm">
              <label className="relative block">
                <Search className="text-muted-foreground/70 pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" />
                <Input
                  aria-label="搜索更新日志"
                  className="bg-raised/60 border-border-subtle/80 focus-visible:bg-raised pl-8"
                  placeholder="搜索版本或更新内容"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="按更新类型筛选">
                {filters.map((filter) => {
                  const Icon = filter.icon;
                  const active = category === filter.id;
                  return (
                    <button
                      key={filter.id}
                      type="button"
                      aria-pressed={active}
                      className={cn(
                        "flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-xs transition-colors",
                        active
                          ? "bg-primary/10 text-primary font-medium"
                          : "text-muted-foreground hover:bg-hover hover:text-foreground",
                      )}
                      onClick={() => setCategory(filter.id)}
                    >
                      <Icon className="size-3" />
                      <span>{filter.label}</span>
                      <span
                        className={cn(
                          "rounded-full px-1.5 py-px text-[10px] leading-4 tabular-nums",
                          active ? "bg-primary/10" : "bg-hover",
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
              <div className="bg-raised/40 text-muted-foreground flex flex-col items-center gap-2 rounded-xl py-10 text-xs">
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
                          "ring-editor absolute top-[15px] left-[3px] z-10 size-[7px] rounded-full ring-[3px]",
                          release.current ? "bg-primary" : "bg-border",
                        )}
                      />
                      {!isLast && (
                        <span
                          aria-hidden="true"
                          className="bg-border-subtle/80 absolute top-[26px] bottom-0 left-[6px] w-px"
                        />
                      )}
                      <section className="pb-3">
                        <button
                          type="button"
                          className="group hover:bg-hover/60 -mx-2 flex w-[calc(100%+1rem)] cursor-pointer items-start gap-3 rounded-lg px-2 py-2 text-left transition-colors"
                          aria-expanded={expanded}
                          onClick={() => toggleRelease(release.version)}
                        >
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-2">
                              <span className="text-foreground text-sm font-semibold tracking-[-0.01em] tabular-nums">
                                v{release.version}
                              </span>
                              {release.current && (
                                <span className="bg-primary/10 text-primary rounded-full px-2 py-0.5 text-[10px] font-medium">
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
                              "text-muted-foreground/70 group-hover:text-muted-foreground mt-0.5 size-4 shrink-0 transition-transform duration-200",
                              expanded && "rotate-180",
                            )}
                          />
                        </button>

                        {expanded && (
                          <div className="space-y-4 pt-2 pb-1 pl-2">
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
                                        kind === "improvement" && "bg-hover text-muted-foreground",
                                        kind === "fix" && "bg-destructive/10 text-destructive",
                                      )}
                                    >
                                      <Icon className="size-3" />
                                    </span>
                                    <span className="text-foreground/80 text-xs font-medium">
                                      {meta.label}
                                    </span>
                                    <span className="bg-border-subtle/80 h-px flex-1" />
                                    <span className="text-muted-foreground/70 text-[10px] tabular-nums">
                                      {items.length}
                                    </span>
                                  </div>
                                  <ul className="space-y-0.5">
                                    {items.map((item) => (
                                      <li
                                        key={item.text}
                                        className="text-foreground/85 hover:bg-hover/50 -mx-2 flex gap-2.5 rounded-md px-2 py-1.5 text-[13px] leading-6 transition-colors"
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
