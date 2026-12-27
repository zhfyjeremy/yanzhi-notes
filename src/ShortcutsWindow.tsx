import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { useSettings } from "./settings";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_SHORTCUTS,
  SHORTCUT_ACTIONS,
  SHORTCUT_LABELS,
  formatShortcut,
  shortcutConflict,
  shortcutFromEvent,
  type ShortcutAction,
} from "./shortcuts";
import { cn } from "@/lib/utils";

/**
 * 快捷键说明独立窗口(hash 路由 #/shortcuts,帮助菜单进入):
 * 全局快捷键可直接录制;固定条目与文本格式/块级(Tiptap 扩展默认键)、
 * 查找条(find-replace)实现一一对应。改键或新增时同步此表。
 * useSettings 只为挂主题(跟随主窗/设置窗的 yz-settings 广播)。
 *
 * 视觉:沿用 macOS 系统设置式无边框分组列表(见 AGENTS.md「UI 设计规范」):
 * 浅灰圆角分组面 + 发丝分隔线 + 无边框键帽;颜色只走 design token(PRD §12)。
 */

const FIXED_GROUPS: { title: string; rows: [string, string][] }[] = [
  {
    title: "文件",
    rows: [
      ["保存 / 立即保存", "⌘S"],
      ["另存为…(单文件)", "⌘⇧S"],
    ],
  },
  {
    title: "文本格式",
    rows: [
      ["加粗 / 斜体 / 下划线", "⌘B · ⌘I · ⌘U"],
      ["删除线 / 行内代码 / 高亮", "⌘⇧X · ⌘E · ⌘⇧H"],
      ["撤销 / 重做", "⌘Z · ⌘⇧Z"],
    ],
  },
  {
    title: "块级",
    rows: [
      ["标题 H1–H6(重复同键回正文)", "⌘1–6"],
      ["引用", "⌘⇧B"],
      ["无序 / 有序列表", "⌘⇧8 · ⌘⇧7"],
      ["任务列表项", "⌘⇧9"],
      ["段落上下移动", "⌘⌥↑ · ⌘⌥↓"],
    ],
  },
  {
    title: "标签页",
    rows: [
      ["关闭当前标签页", "⌘W · Ctrl+W"],
      ["上一个 / 下一个标签页", "⌘⇧[ · ⌘⇧] · Ctrl+Tab"],
      ["切换到第 1–9 个标签页", "⌘⌥1–9 · Ctrl+Alt+1–9"],
    ],
  },
  {
    title: "视图",
    rows: [["排版视图 / Markdown 源码", "⌘/Ctrl+/"]],
  },
  {
    title: "查找条内",
    rows: [["下一处 / 上一处", "↩ · ⇧↩"]],
  },
  {
    title: "输入触发",
    rows: [
      ["斜杠菜单(插入图片/表格/代码块…)", "/"],
      ["双链建议", "[["],
      ["高亮", "==文字=="],
    ],
  },
];

/** 键帽:无边框填充 + 轻投影,像系统偏好设置里的快捷键提示 */
function Kbd({ combo, active }: { combo: string; active?: boolean }) {
  return (
    <kbd
      className={cn(
        "inline-flex h-[26px] min-w-[26px] items-center justify-center rounded-md px-2",
        "font-mono text-[11px] leading-none tracking-tight whitespace-nowrap",
        "bg-editor text-foreground/85 shadow-sm",
        active && "bg-selection text-primary ring-primary/35 ring-2",
      )}
    >
      {combo}
    </kbd>
  );
}

/** 分区小标:与设置页分组标题同口径 */
function GroupLabel({ children }: { children: React.ReactNode }) {
  return <h2 className="text-muted-foreground text-[12px] font-medium">{children}</h2>;
}

export function ShortcutsWindow() {
  const { settings, update } = useSettings();
  const [capturing, setCapturing] = useState<ShortcutAction | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!capturing) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setCapturing(null);
        setNotice("已取消改键");
        return;
      }
      const combo = shortcutFromEvent(e);
      if (!combo) {
        setNotice("快捷键需包含 ⌘/Ctrl 或 Alt,且不能只按修饰键");
        return;
      }
      const conflict = shortcutConflict(settings.shortcuts, capturing, combo);
      if (conflict) {
        setNotice(`与「${SHORTCUT_LABELS[conflict]}」冲突,请换一个组合`);
        return;
      }
      update({ shortcuts: { ...settings.shortcuts, [capturing]: combo } });
      setNotice(`已将「${SHORTCUT_LABELS[capturing]}」设为 ${formatShortcut(combo)}`);
      setCapturing(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [capturing, settings.shortcuts, update]);

  return (
    <div className="bg-editor text-foreground h-screen overflow-y-auto">
      <div className="mx-auto w-full max-w-[720px] px-8 py-8">
        <header className="space-y-1.5 pb-1">
          <h1 className="text-[22px] leading-7 font-semibold tracking-[-0.02em]">快捷键</h1>
          <p className="text-muted-foreground text-[13px] leading-5">
            手不离键 —— 点击任意键位即可重新录制
          </p>
          <p className="text-muted-foreground/80 text-[11px] leading-4">
            ⌘ / ⌥ 对应 Windows 的 Ctrl / Alt · 文档自动保存,⌘S 可立即保存
          </p>
        </header>

        {/* 全局快捷键:可改键区 */}
        <section className="mt-7 space-y-2">
          <div className="flex min-h-6 items-center justify-between gap-4 px-1">
            <GroupLabel>全局 · 可改键</GroupLabel>
            <Button
              size="xs"
              variant="ghost"
              className="text-muted-foreground hover:text-foreground"
              onClick={() => {
                update({ shortcuts: { ...DEFAULT_SHORTCUTS } });
                setCapturing(null);
                setNotice("已恢复默认快捷键");
              }}
            >
              <RotateCcw className="size-3" />
              恢复默认
            </Button>
          </div>

          <div className="bg-settings-group divide-settings-separator divide-y overflow-hidden rounded-xl">
            {SHORTCUT_ACTIONS.map((action) => (
              <div
                key={action}
                className="hover:bg-settings-group-hover flex min-h-11 items-center justify-between gap-6 px-4 py-2.5 transition-colors"
              >
                <span className="text-[13px]">{SHORTCUT_LABELS[action]}</span>
                <button
                  type="button"
                  aria-label={`修改快捷键:${SHORTCUT_LABELS[action]}`}
                  className="focus-visible:ring-ring/40 -m-1 cursor-pointer rounded-lg p-1 outline-none focus-visible:ring-2"
                  onClick={() => {
                    setNotice("");
                    setCapturing(action);
                  }}
                >
                  <Kbd
                    combo={
                      capturing === action ? "请按键…" : formatShortcut(settings.shortcuts[action])
                    }
                    active={capturing === action}
                  />
                </button>
              </div>
            ))}
            <div className="flex min-h-11 items-center justify-between gap-6 px-4 py-2.5 text-[13px]">
              <span>关闭浮层</span>
              <Kbd combo="Esc" />
            </div>
          </div>

          <p
            className={cn(
              "text-muted-foreground/80 mt-1 min-h-4 px-1 text-[11px] transition-opacity",
              notice ? "opacity-100" : "opacity-0",
            )}
          >
            {notice || "占位"}
          </p>
        </section>

        {/* 固定条目:与设置页同款分组列表,两列排布 */}
        <section className="mt-7 space-y-2">
          <div className="px-1">
            <GroupLabel>固定 · 应用与编辑器</GroupLabel>
          </div>
          <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2 sm:items-start">
            {FIXED_GROUPS.map((g) => (
              <div key={g.title} className="space-y-2">
                <h3 className="text-muted-foreground px-1 text-[12px] font-medium">{g.title}</h3>
                <div className="bg-settings-group divide-settings-separator divide-y overflow-hidden rounded-xl">
                  {g.rows.map(([desc, combos]) => (
                    <div
                      key={desc}
                      className="flex min-h-11 items-center justify-between gap-4 px-4 py-2.5"
                    >
                      <span className="min-w-0 text-[13px]">{desc}</span>
                      <span className="flex shrink-0 items-center gap-1">
                        {combos.split(" · ").map((c) => (
                          <Kbd key={c} combo={c} />
                        ))}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
