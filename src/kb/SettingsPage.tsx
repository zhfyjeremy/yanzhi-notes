import { useEffect, useRef, useState } from "react";
import {
  Check,
  Database,
  FileOutput,
  Image as ImageIcon,
  LayoutTemplate,
  Monitor,
  Moon,
  Palette,
  PenLine,
  Plus,
  Search,
  Settings,
  Sparkles,
  Sun,
  Trash2,
} from "lucide-react";
import { ChevronDown, Minus, RotateCcw } from "lucide-react";
import { kbBackend } from "./backend";
import { TemplateWorkbench } from "./TemplateManager";
import { AssetCleanupDialog } from "./AssetCleanupDialog";
import { AiSettingsPanel } from "../ai/AiSettingsPanel";
import type {
  AppSettings,
  CodeThemeId,
  DocxCodeThemeMode,
  DocxRemoteImageMode,
  EditorWidthMode,
  LaunchMode,
  ReaderFont,
  ThemeMode,
  UiStyle,
} from "../settings";
import type { PandocStatus } from "./types";
import { ACCENT_PRESETS, CODE_THEME_OPTIONS, DEFAULT_ACCENT, DEFAULT_DESK, DESK_PRESETS, resolvedIsDark } from "../settings";
import { Hint as IconHint } from "@/components/hint";
import { APP_VERSION } from "../version";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/**
 * 设置页(§8,Typora 式左右结构):左分类导航 + 右内容。
 * 同一组件两处容器:Tauri 独立窗口(SettingsWindow)/ 浏览器 dev 的 Dialog
 * (SettingsDialog 包壳)。只渲染已交付项,V2/V3 项解锁前不出现。
 */

export type SettingsTab =
  | "general"
  | "templates"
  | "appearance"
  | "editor"
  | "storage"
  | "export"
  | "image"
  | "search"
  | "ai";

const TABS: { id: SettingsTab; label: string; icon: typeof Palette }[] = [
  { id: "general", label: "通用", icon: Settings },
  { id: "templates", label: "模板", icon: LayoutTemplate },
  { id: "appearance", label: "外观", icon: Palette },
  { id: "editor", label: "编辑器", icon: PenLine },
  { id: "storage", label: "存储", icon: Database },
  { id: "export", label: "导出", icon: FileOutput },
  { id: "image", label: "图片", icon: ImageIcon },
  { id: "search", label: "搜索", icon: Search },
  { id: "ai", label: "AI 助手", icon: Sparkles },
];

const NAV_GROUPS: { title: string; tabs: SettingsTab[] }[] = [
  { title: "偏好", tabs: ["general", "appearance", "editor"] },
  { title: "内容", tabs: ["templates", "storage", "export", "image", "search"] },
  { title: "智能", tabs: ["ai"] },
];

const PAGE_META: Record<SettingsTab, { title: string; description: string }> = {
  general: { title: "通用", description: "控制启动与关闭窗口的行为,并查看应用数据的存放边界。" },
  templates: { title: "模板", description: "管理当前知识库的文档模板,模板仍是标准 Markdown 文件。" },
  appearance: { title: "外观", description: "调整主题、界面风格、主色、台面背景与正文排版,所有变化即时预览。" },

  editor: { title: "编辑器", description: "控制代码主题、卡片视觉与专注写作相关偏好。" },
  storage: { title: "存储", description: "管理历史快照与冗余资源,保持知识库可备份、可迁移。" },
  image: { title: "图片", description: "控制图片进入知识库时的处理方式。" },
  export: {
    title: "导出",
    description: "配置 Pandoc 与 Word 模板;DOCX 导出保持编辑器语义并明确降级项。",
  },
  search: { title: "搜索", description: "查看索引策略,并在异常时手动恢复搜索能力。" },
  ai: {
    title: "AI 助手",
    description:
      "自备钥匙(BYOK)。默认关闭;开启后在选区浮动条、右键、⌘/Ctrl+Shift+A 与 /ai 中使用。",
  },
};
/** 外观页左侧竖导航(滚动跟随高亮,点击滚动到对应分区) */
const APPEARANCE_SECTIONS = [
  { id: "theme", label: "主题" },
  { id: "ui-style", label: "界面风格" },
  { id: "accent", label: "主色" },
  { id: "desk", label: "台面背景" },
  { id: "typography", label: "正文排版" },
] as const;

const THEME_OPTIONS: {
  value: ThemeMode;
  label: string;
  description: string;
  icon: typeof Sun;
}[] = [
  { value: "system", label: "跟随系统", description: "随 OS 外观即时切换", icon: Monitor },
  { value: "light", label: "浅色", description: "暖白纸面,适合日间", icon: Sun },
  { value: "dark", label: "深色", description: "墨色外壳,适合夜间", icon: Moon },
];

const LAUNCH_OPTIONS: { value: LaunchMode; label: string; description: string }[] = [
  { value: "last", label: "打开上次的知识库", description: "路径失效时回到欢迎页" },
  { value: "welcome", label: "显示欢迎页", description: "手动选择要进入的知识库" },
];

const UI_STYLE_OPTIONS: {
  value: UiStyle;
  label: string;
  description: string;
}[] = [
  {
    value: "flat",
    label: "平铺",
    description: "贴边线框 · 通栏工具栏 · 轻底选中",
  },
  {
    value: "card",
    label: "卡片",
    description: "浮起面板 · 胶囊工具栏 · 圆角选中",
  },
];

/** 无边框控件底(设置窗内输入框/下拉统一用它,不再叠边框) */
const SOFT_INPUT =
  "bg-settings-control border-transparent focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-ring/35 dark:bg-settings-control dark:focus-visible:border-transparent";

/** 代码主题选择:缩略预览直接消费 index.css 的 --code-* tokens,不另设色源。 */
function CodeThemePicker({
  value,
  onChange,
}: {
  value: CodeThemeId;
  onChange: (value: CodeThemeId) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="代码块主题">
      {CODE_THEME_OPTIONS.map((option) => {
        const active = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            className={cn(
              "bg-settings-group hover:bg-settings-group-hover flex cursor-pointer items-center gap-3 rounded-xl p-2.5 text-left transition-all",
              active && "bg-selection hover:bg-selection ring-primary/35 ring-2",
            )}
            onClick={() => onChange(option.value)}
          >
            <span
              aria-hidden="true"
              data-code-theme={option.value}
              className="flex h-11 min-w-0 flex-1 items-center overflow-hidden rounded-lg px-2.5 font-mono text-[10px]"
              style={{
                background: "var(--code-bg, var(--muted))",
                color: "var(--code-fg, var(--foreground))",
              }}
            >
              <span style={{ color: "var(--code-kw)" }}>const</span>
              <span className="opacity-70"> </span>
              <span style={{ color: "var(--code-fn)" }}>fn</span>
              <span className="opacity-70">=(</span>
              <span style={{ color: "var(--code-str)" }}>"a"</span>
              <span className="opacity-70">)</span>
            </span>
            <span className="w-24 shrink-0">
              <span className="block text-xs font-medium">{option.label}</span>
              <span className="text-muted-foreground mt-0.5 block text-xs leading-[1.45]">
                {option.description}
              </span>
            </span>
            {active && <Check className="text-primary size-3.5 shrink-0" strokeWidth={2.5} />}
          </button>
        );
      })}
    </div>
  );
}

/** 界面风格预览:壳层三栏 + 搜索/选中行/工具栏差异,方便一眼区分。 */
function UiStylePreview({ style }: { style: UiStyle }) {
  if (style === "flat") {
    return (
      <div
        aria-hidden
        className="bg-workspace flex h-[4.5rem] w-full overflow-hidden rounded-lg shadow-sm"
      >
        <div className="bg-sidebar flex w-[26%] flex-col gap-1 p-1.5">
          <div className="bg-foreground/5 h-2 w-full rounded-[1px]" />
          <div className="bg-primary/15 h-2 w-full rounded-[2px]" />
          <div className="bg-foreground/5 mt-auto h-2 w-full rounded-[1px]" />
        </div>
        <div className="bg-editor flex flex-1 flex-col">
          <div className="flex h-3 items-center gap-0.5 px-1.5">
            <span className="bg-foreground/15 h-1 w-2 rounded-[1px]" />
            <span className="bg-foreground/15 h-1 w-2 rounded-[1px]" />
            <span className="bg-foreground/15 h-1 w-2 rounded-[1px]" />
          </div>
          <div className="flex-1 px-2 pt-1.5">
            <div className="bg-foreground/10 h-1 w-1/2" />
          </div>
        </div>
      </div>
    );
  }
  return (
    <div
      aria-hidden
      className="bg-workspace flex h-[4.5rem] w-full items-stretch gap-1 rounded-lg p-1.5 shadow-sm"
    >
      <div className="bg-sidebar flex w-[26%] flex-col gap-1 rounded-md p-1 shadow-sm">
        <div className="bg-raised h-2 w-full rounded-[3px] shadow-sm" />
        <div className="bg-raised ring-primary/30 h-2 w-full rounded-[3px] shadow-sm ring-1" />
        <div className="bg-raised/70 mt-auto h-2 w-full rounded-[3px] shadow-sm" />
      </div>
      <div className="bg-editor flex flex-1 flex-col rounded-md shadow-sm">
        <div className="flex justify-center px-1 pt-1">
          <div className="bg-raised flex h-2.5 w-[70%] items-center justify-center gap-0.5 rounded-[4px] shadow-sm">
            <span className="bg-foreground/20 size-1 rounded-[1px]" />
            <span className="bg-foreground/20 size-1 rounded-[1px]" />
            <span className="bg-foreground/20 size-1 rounded-[1px]" />
          </div>
        </div>
        <div className="flex-1 px-2 pt-1.5">
          <div className="bg-foreground/10 h-1 w-1/2 rounded-sm" />
        </div>
      </div>
    </div>
  );
}

function UiStylePicker({
  value,
  onChange,
}: {
  value: UiStyle;
  onChange: (v: UiStyle) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="界面风格">
      {UI_STYLE_OPTIONS.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            className={cn(
              "bg-settings-group hover:bg-settings-group-hover flex cursor-pointer flex-col gap-2.5 rounded-xl p-3 text-left transition-all",
              active && "bg-selection hover:bg-selection ring-primary/35 ring-2",
            )}
            onClick={() => onChange(opt.value)}
          >
            <UiStylePreview style={opt.value} />
            <span className="flex items-start justify-between gap-2">
              <span className="min-w-0">
                <span className="block text-xs font-medium">{opt.label}</span>
                <span className="text-muted-foreground mt-0.5 block text-xs leading-[1.45]">
                  {opt.description}
                </span>
              </span>
              {active && <Check className="text-primary mt-0.5 size-3.5 shrink-0" strokeWidth={2.5} />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function PageHeader({ title, description }: { title: string; description: string }) {
  return (
    <header className="space-y-1.5 pb-1">
      <h2 className="text-[22px] leading-7 font-semibold tracking-[-0.02em]">{title}</h2>
      <p className="text-muted-foreground text-[13px] leading-[1.55]">{description}</p>
    </header>
  );
}

function SettingsSection({
  title,
  hint,
  action,
  children,
  spyId,
}: {
  title: string;
  hint?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  /** 滚动定位锚点:外观页左侧竖导航用,渲染为 data-spy 属性 */
  spyId?: string;
}) {
  return (
    <section className="space-y-2" data-spy={spyId}>
      <div className="flex min-h-6 items-center justify-between gap-3 px-1">
        <h3 className="text-muted-foreground text-[12px] font-medium tracking-[0.01em]">{title}</h3>
        {action}
      </div>
      {children}
      {hint && <Hint>{hint}</Hint>}
    </section>
  );
}

/** 无边框下拉:Apple 式填充底 + 自绘 chevron,替代原生带边框 select。 */
function SelectControl({
  ariaLabel,
  value,
  onChange,
  disabled,
  children,
}: {
  ariaLabel: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <span className="relative inline-flex shrink-0 items-center">
      <select
        aria-label={ariaLabel}
        disabled={disabled}
        className="bg-settings-control hover:bg-settings-control-hover focus-visible:ring-ring/40 h-8 cursor-pointer appearance-none rounded-md pr-7 pl-2.5 text-[13px] outline-none transition-colors focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-45"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {children}
      </select>
      <ChevronDown className="text-muted-foreground pointer-events-none absolute right-2 size-3.5" />
    </span>
  );
}

/** 卡片式单选:启动方式用分组列表,主题用 Apple 分段控件。 */
function OptionCards<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  columns = 1,
  embedded = false,
}: {
  options: { value: T; label: string; description?: string; icon?: typeof Sun }[];
  value: T;
  onChange: (v: T) => void;
  ariaLabel: string;
  columns?: 1 | 3;
  /** 嵌入已有 Group 时不再重复铺填充面,仅保留行间发丝线 */
  embedded?: boolean;
}) {
  if (columns === 3) {
    return (
      <div
        className="bg-settings-group grid grid-cols-3 gap-1 rounded-xl p-1"
        role="radiogroup"
        aria-label={ariaLabel}
      >
        {options.map(({ value: optionValue, label, description, icon: Icon }) => {
          const active = value === optionValue;
          return (
            <button
              key={optionValue}
              type="button"
              role="radio"
              aria-checked={active}
              className={cn(
                "flex cursor-pointer flex-col items-center gap-1.5 rounded-lg px-3 py-3 text-center transition-all",
                active
                  ? "bg-editor text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
              onClick={() => onChange(optionValue)}
            >
              {Icon && (
                <Icon className={cn("size-4", active ? "text-primary" : "opacity-70")} />
              )}
              <span className="text-xs font-medium">{label}</span>
              {description && (
                <span className="text-muted-foreground text-[11px] leading-4">{description}</span>
              )}
            </button>
          );
        })}
      </div>
    );
  }
  return (
    <div
      className={cn(
        !embedded && "bg-settings-group overflow-hidden rounded-xl",
        "divide-settings-separator divide-y",
      )}
      role="radiogroup"
      aria-label={ariaLabel}
    >
      {options.map(({ value: optionValue, label, description, icon: Icon }) => {
        const active = value === optionValue;
        return (
          <button
            key={optionValue}
            type="button"
            role="radio"
            aria-checked={active}
            className={cn(
              "hover:bg-settings-group-hover flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors",
              active && "bg-selection/70 hover:bg-selection/70",
            )}
            onClick={() => onChange(optionValue)}
          >
            {Icon && (
              <span
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-md",
                  active
                    ? "bg-primary/15 text-primary"
                    : "bg-settings-control text-muted-foreground",
                )}
              >
                <Icon className="size-4" />
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className={cn("block text-[13px]", active && "font-medium")}>{label}</span>
              {description && (
                <span className="text-muted-foreground mt-0.5 block text-xs leading-[1.45]">
                  {description}
                </span>
              )}
            </span>
            {active && <Check className="text-primary size-4 shrink-0" strokeWidth={2.5} />}
          </button>
        );
      })}
    </div>
  );
}

/** 行组:无边框圆角分组面 + 发丝行分隔(macOS 系统设置式) */
function Group({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-settings-group divide-settings-separator divide-y overflow-hidden rounded-xl">
      {children}
    </div>
  );
}

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-4 px-4 py-2.5 text-[13px]">
      <span className="min-w-0">
        <span className="block">{label}</span>
        {hint && (
          <span className="text-muted-foreground mt-0.5 block text-xs leading-[1.45]">{hint}</span>
        )}
      </span>
      {children}
    </div>
  );
}

function SwitchRow({
  label,
  hint,
  checked,
  onCheckedChange,
}: {
  label: string;
  /** 可选的行内补充说明(渲染在标签下方) */
  hint?: string;
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
}) {
  return (
    <Row label={label} hint={hint}>
      <Switch checked={checked} onCheckedChange={onCheckedChange} aria-label={label} />
    </Row>
  );
}

function ValueRow({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <Row label={label}>
      <span className="text-muted-foreground max-w-[62%] truncate text-xs" title={title ?? value}>
        {value}
      </span>
    </Row>
  );
}

const Hint = ({ children }: { children: React.ReactNode }) => (
  <p className="text-muted-foreground/80 px-1 text-xs leading-[1.5]">{children}</p>
);

/** 独立模板分类:模板属于当前知识库,不再混入“通用”的应用级设置。 */
function TemplatesPane({
  onCreateFromCurrent,
  onDirtyChange,
}: {
  onCreateFromCurrent?: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [root, setRoot] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void kbBackend
      .getRecent()
      .then((r) => {
        if (alive) setRoot(r.last);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return (
    <TemplateWorkbench
      root={root}
      onCreateFromCurrent={onCreateFromCurrent}
      onDirtyChange={onDirtyChange}
    />
  );
}

function AssetCleanupRow() {
  const [root, setRoot] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    void kbBackend
      .getRecent()
      .then((r) => {
        if (alive) setRoot(r.last);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return (
    <Row label="未引用资源">
      <Button
        variant="secondary"
        size="sm"
        className="h-7 px-2.5 text-xs"
        disabled={!root}
        onClick={() => setOpen(true)}
      >
        <Trash2 className="size-3.5" />
        扫描并清理…
      </Button>
      <AssetCleanupDialog open={open} onOpenChange={setOpen} root={root} />
    </Row>
  );
}

/** 数字输入(快照上限/间隔):失焦与输入都即时钳制,parseSettings 同口径兜底 */
function NumberInput({
  value,
  min,
  max,
  onChange,
  ariaLabel,
  unit,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  ariaLabel: string;
  unit?: string;
}) {
  const set = (next: number) => onChange(Math.min(max, Math.max(min, Math.round(next))));
  return (
    <span className="bg-settings-control flex h-7 items-center rounded-md">
      <button
        type="button"
        aria-label={`减少${ariaLabel}`}
        className="text-muted-foreground hover:text-foreground hover:bg-foreground/[0.05] flex size-7 cursor-pointer items-center justify-center rounded-l-md transition-colors"
        disabled={value <= min}
        onClick={() => set(value - 1)}
      >
        <Minus className="size-3.5" />
      </button>
      <input
        type="number"
        aria-label={ariaLabel}
        className="h-full w-12 bg-transparent text-center text-[13px] tabular-nums outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        value={value}
        min={min}
        max={max}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n)) set(n);
        }}
      />
      {unit && (
        <span className="text-muted-foreground pr-1.5 text-[10px] tabular-nums">{unit}</span>
      )}
      <button
        type="button"
        aria-label={`增加${ariaLabel}`}
        className="text-muted-foreground hover:text-foreground hover:bg-foreground/[0.05] flex size-7 cursor-pointer items-center justify-center rounded-r-md transition-colors"
        disabled={value >= max}
        onClick={() => set(value + 1)}
      >
        <Plus className="size-3.5" />
      </button>
    </span>
  );
}

/** 主色色板:一行方块,悬停显示名称,点击即选中 */
function AccentPicker({
  value,
  customAccent,
  onChange,
}: {
  value: string;
  customAccent: string | null;
  onChange: (id: string) => void;
}) {
  const activeId = customAccent ? null : value;
  const activePreset = activeId ? ACCENT_PRESETS.find((p) => p.id === activeId) : undefined;
  return (
    <div className="bg-settings-group rounded-xl p-4">
      <div className="grid grid-cols-6 gap-2.5" role="group" aria-label="主色预设">
        {ACCENT_PRESETS.map((p) => {
          const active = activeId === p.id;
          return (
            <IconHint
              key={p.id}
              label={p.name}
              side="top"
              ariaLabel={`主色:${p.name}${p.id === DEFAULT_ACCENT ? "(默认)" : ""}`}
            >
              <button
                type="button"
                aria-pressed={active}
                className={cn(
                  "relative h-8 w-full cursor-pointer rounded-lg transition-all",
                  active
                    ? "ring-primary ring-offset-settings-group scale-105 ring-2 ring-offset-2"
                    : "hover:scale-110",
                )}
                style={{ backgroundColor: p.swatch }}
                onClick={() => onChange(p.id)}
              >
                {active && (
                  <Check className="absolute top-1/2 left-1/2 size-4 -translate-x-1/2 -translate-y-1/2 text-white" strokeWidth={3} />
                )}
              </button>
            </IconHint>
          );
        })}
      </div>
      <p className="text-muted-foreground mt-3 text-xs">
        {customAccent
          ? "使用自定义主色,点击色块可回到预设"
          : `当前:${activePreset?.name ?? "—"}${activeId === DEFAULT_ACCENT ? " · 默认" : ""}`}
      </p>
    </div>
  );
}

/** 跟随 settings.theme(+ OS)解析当前是否深色,供台面缩略图与真实 applyTheme 同口径 */
function useResolvedDark(theme: ThemeMode): boolean {
  const [systemDark, setSystemDark] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setSystemDark(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return resolvedIsDark(theme, systemDark);
}

/** 台面背景:色块内嵌一小条「纸面」,示意台面 vs 编辑纸层次;深浅随当前主题 */
function DeskPicker({
  value,
  onChange,
  dark,
}: {
  value: string;
  onChange: (id: string) => void;
  dark: boolean;
}) {
  return (
    <div className="grid grid-cols-3 gap-2.5" role="radiogroup" aria-label="台面背景">
      {DESK_PRESETS.map((p) => {
        const active = value === p.id;
        const tone = dark ? p.dark : p.light;
        return (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-label={`台面:${p.name}`}
            aria-checked={active}
            className={cn(
              "bg-settings-group hover:bg-settings-group-hover cursor-pointer rounded-xl p-2 text-left transition-all",
              active && "bg-selection hover:bg-selection ring-primary/35 ring-2",
            )}
            onClick={() => onChange(p.id)}
          >
            <span
              className="relative flex h-10 w-full items-stretch gap-1 overflow-hidden rounded-lg p-1"
              style={{ backgroundColor: dark ? tone.workspace : p.swatch }}
            >
              <span
                className="w-[22%] rounded-[3px] opacity-90"
                style={{ backgroundColor: tone.sidebar }}
              />
              <span
                className="flex-1 rounded-[3px] shadow-sm"
                style={{ backgroundColor: tone.editor }}
              />
              {active && (
                <Check
                  className="text-foreground absolute top-1/2 left-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 drop-shadow"
                  strokeWidth={3}
                />
              )}
            </span>
            <span className="mt-2 flex items-center justify-between px-0.5 text-xs">
              <span className={cn(active && "font-medium")}>{p.name}</span>
              {p.id === DEFAULT_DESK && (
                <span className="text-muted-foreground text-[10px]">默认</span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function RangeRow({
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (v: number) => void;
}) {
  return (
    <Row label={label}>
      <span className="flex items-center gap-2">
        <input
          type="range"
          aria-label={label}
          className="accent-primary w-28 cursor-pointer"
          value={value}
          min={min}
          max={max}
          step={step}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <span className="text-muted-foreground w-12 text-right text-xs tabular-nums">{display}</span>
      </span>
    </Row>
  );
}

export interface SettingsPageProps {
  settings: AppSettings;
  /** 局部更新(合并 + 落盘由 useSettings 负责) */
  onChange: (patch: Partial<AppSettings>) => void;
  onRebuildIndex: () => void;
  onCreateTemplateFromCurrent?: () => void;
  tab: SettingsTab;
  onTabChange: (tab: SettingsTab) => void;
}

export function SettingsPage({
  settings,
  onChange,
  onRebuildIndex,
  onCreateTemplateFromCurrent,
  tab,
  onTabChange,
}: SettingsPageProps) {
  const [templateDirty, setTemplateDirty] = useState(false);
  const [pendingTab, setPendingTab] = useState<SettingsTab | null>(null);
  const [pandocPathInput, setPandocPathInput] = useState(settings.pandocPath ?? "");
  const [pandocStatus, setPandocStatus] = useState<PandocStatus | null>(null);
  const [pandocChecking, setPandocChecking] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [sampleNotice, setSampleNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(
    null,
  );
  const deskPreviewDark = useResolvedDark(settings.theme);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [appearanceActive, setAppearanceActive] = useState<string>(APPEARANCE_SECTIONS[0].id);

  // 外观页滚动跟随:取视口顶部 96px 内最后一个分区为当前项
  useEffect(() => {
    if (tab !== "appearance") return;
    const container = scrollRef.current;
    if (!container) return;
    const onScroll = () => {
      const cTop = container.getBoundingClientRect().top;
      let current: string = APPEARANCE_SECTIONS[0].id;
      for (const { id } of APPEARANCE_SECTIONS) {
        const el = container.querySelector<HTMLElement>(`[data-spy="${id}"]`);
        if (el && el.getBoundingClientRect().top - cTop <= 96) current = id;
      }
      // 滚到底部时末分区可能到不了顶部阈值,直接高亮末项
      if (container.scrollTop + container.clientHeight >= container.scrollHeight - 2) {
        current = APPEARANCE_SECTIONS[APPEARANCE_SECTIONS.length - 1].id;
      }
      setAppearanceActive(current);
    };
    onScroll();
    container.addEventListener("scroll", onScroll, { passive: true });
    return () => container.removeEventListener("scroll", onScroll);
  }, [tab]);

  const jumpToAppearanceSection = (id: string) => {
    const container = scrollRef.current;
    const el = container?.querySelector<HTMLElement>(`[data-spy="${id}"]`);
    if (!container || !el) return;
    const top = container.scrollTop + el.getBoundingClientRect().top - container.getBoundingClientRect().top - 16;
    container.scrollTo({ top, behavior: "smooth" });
  };

  useEffect(() => {
    setPandocPathInput(settings.pandocPath ?? "");
  }, [settings.pandocPath]);

  useEffect(() => {
    if (tab !== "export" || pandocStatus || pandocChecking) return;
    setPandocChecking(true);
    kbBackend
      .detectPandoc(pandocPathInput || null)
      .then(setPandocStatus)
      .catch((e: unknown) =>
        setPandocStatus({
          installed: false,
          path: null,
          version: null,
          error: e instanceof Error ? e.message : "Pandoc 检测失败",
        }),
      )
      .finally(() => setPandocChecking(false));
  }, [pandocChecking, pandocPathInput, pandocStatus, tab]);

  const checkPandoc = async () => {
    setPandocChecking(true);
    try {
      setPandocStatus(await kbBackend.detectPandoc(pandocPathInput || null));
    } catch (e) {
      setPandocStatus({
        installed: false,
        path: null,
        version: null,
        error: e instanceof Error ? e.message : "Pandoc 检测失败",
      });
    } finally {
      setPandocChecking(false);
    }
  };

  const isWindowsPandocGuide = navigator.userAgent.includes("Windows");

  const pickPandoc = async () => {
    const path = await kbBackend.pickExportPath("pandoc");
    if (!path) return;
    setPandocPathInput(path);
    onChange({ pandocPath: path });
    setPandocChecking(true);
    try {
      setPandocStatus(await kbBackend.detectPandoc(path));
    } finally {
      setPandocChecking(false);
    }
  };

  const pickReferenceDoc = async () => {
    const path = await kbBackend.pickExportPath("reference-docx");
    if (path) onChange({ docxReferencePath: path });
  };

  const exportTemplateSample = async () => {
    if (sampleBusy) return;
    setSampleBusy(true);
    setSampleNotice(null);
    try {
      const path = await kbBackend.exportTemplateSample(
        settings.docxCodeThemeMode,
        settings.codeTheme,
      );
      if (path) {
        const name = path.split(/[\\/]/).filter(Boolean).pop() ?? path;
        setSampleNotice({ kind: "ok", text: `已导出:${name}` });
      }
    } catch (e) {
      setSampleNotice({
        kind: "error",
        text: e instanceof Error ? e.message : "导出模板示例失败",
      });
    } finally {
      setSampleBusy(false);
    }
  };
  const changeTab = (next: SettingsTab) => {
    if (tab === "templates" && templateDirty && next !== "templates") {
      setPendingTab(next);
      return;
    }
    onTabChange(next);
  };
  const typographyDefault =
    settings.readerFont === "default" &&
    settings.readerFontSize === 16 &&
    settings.readerLineHeight === 1.6 &&
    settings.readerParagraphSpacing === 0.75 &&
    settings.editorWidthMode === "adaptive" &&
    settings.editorWidth === 800;
  const snapshotDefault = settings.snapshotKeep === 30 && settings.snapshotIntervalMin === 5;
  return (
    <div className="bg-editor text-foreground flex h-full min-h-0 text-[13px]">
      <nav data-settings-scroll className="bg-sidebar flex w-52 shrink-0 flex-col gap-4 overflow-y-auto p-3">
        {NAV_GROUPS.map((group) => (
          <div key={group.title} className="space-y-0.5">
            <p className="text-muted-foreground/85 px-2.5 pt-1 pb-1.5 text-[11px] font-medium tracking-[0.02em]">
              {group.title}
            </p>
            {group.tabs
              .map((id) => TABS.find((item) => item.id === id)!)
              .map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  aria-current={tab === id}
                  className={cn(
                    "flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] transition-colors",
                    tab === id
                      ? "bg-foreground/[0.07] text-foreground font-medium"
                      : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground",
                  )}
                  onClick={() => changeTab(id)}
                >
                  <Icon className={cn("size-4 shrink-0", tab === id ? "text-primary" : "opacity-80")} />
                  {label}
                </button>
              ))}
          </div>
        ))}
        <span className="text-muted-foreground/70 mt-auto px-2.5 pt-2 text-[11px]">砚知 v{APP_VERSION}</span>
      </nav>

      <div ref={scrollRef} data-settings-scroll className="min-w-0 flex-1 overflow-y-auto">
        <div
          className={cn(
            "mx-auto space-y-7 px-8 py-8",
            ["templates", "appearance"].includes(tab) ? "max-w-[760px]" : "max-w-[620px]",
          )}
        >
          <PageHeader title={PAGE_META[tab].title} description={PAGE_META[tab].description} />

          {tab === "general" && (
            <>
              <SettingsSection
                title="启动与退出"
                hint="决定打开与关闭砚知时的行为;关闭前自动保存知识库,单文件有未保存修改时会询问"
              >
                <Group>
                  <OptionCards
                    embedded
                    ariaLabel="启动时"
                    options={LAUNCH_OPTIONS}
                    value={settings.launch}
                    onChange={(v) => onChange({ launch: v })}
                  />
                  <SwitchRow
                    label="关闭窗口时保持后台"
                    hint="点关闭会进入系统托盘(Windows)或菜单栏(macOS),菜单「退出」才真正退出"
                    checked={settings.closeToTray}
                    onCheckedChange={(v) => onChange({ closeToTray: v })}
                  />
                </Group>
              </SettingsSection>
              <SettingsSection
                title="数据边界"
                hint="应用设置不进入知识库;复制或备份知识库文件夹不会带走这里的偏好"
              >
                <Group>
                  <ValueRow label="应用设置" value="本机应用目录" />
                  <ValueRow label="知识库数据" value="用户选择的知识库文件夹" />
                </Group>
              </SettingsSection>
            </>
          )}

          {tab === "templates" && (
            <>
              {pendingTab && (
                <div className="bg-settings-group mb-3 rounded-xl p-3.5 text-xs">
                  <p className="font-medium">模板修改尚未保存,切换分类会丢弃这些修改。</p>
                  <div className="mt-2 flex justify-end gap-2">
                    <Button size="sm" variant="ghost" onClick={() => setPendingTab(null)}>
                      继续编辑
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => {
                        setTemplateDirty(false);
                        setPendingTab(null);
                        onTabChange(pendingTab);
                      }}
                    >
                      丢弃修改
                    </Button>
                  </div>
                </div>
              )}
              <TemplatesPane
                onCreateFromCurrent={onCreateTemplateFromCurrent}
                onDirtyChange={setTemplateDirty}
              />
            </>
          )}

          {tab === "appearance" && (
            <div className="flex gap-6">
              <nav aria-label="外观分区" className="w-[4.5rem] shrink-0">
                <div className="sticky top-8 flex flex-col gap-0.5">
                  {APPEARANCE_SECTIONS.map(({ id, label }) => (
                    <button
                      key={id}
                      type="button"
                      aria-current={appearanceActive === id}
                      className={cn(
                        "flex h-7 cursor-pointer items-center rounded-md px-2 text-left text-xs whitespace-nowrap transition-colors",
                        appearanceActive === id
                          ? "bg-foreground/[0.06] text-foreground font-medium"
                          : "text-muted-foreground hover:text-foreground hover:bg-foreground/[0.04]",
                      )}
                      onClick={() => jumpToAppearanceSection(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </nav>
              <div className="min-w-0 flex-1 space-y-7">
              <SettingsSection spyId="theme" title="主题" hint="选择砚知的整体明暗关系;跟随系统会实时响应 OS 切换">
                <OptionCards
                  ariaLabel="主题"
                  options={THEME_OPTIONS}
                  value={settings.theme}
                  onChange={(v) => onChange({ theme: v })}
                  columns={3}
                />
              </SettingsSection>
              <SettingsSection
                spyId="ui-style"
                title="界面风格"
                hint="只改工作区面板怎么摆,不写入 Markdown;可随时切换"
              >
                <UiStylePicker
                  value={settings.uiStyle}
                  onChange={(v) => onChange({ uiStyle: v })}
                />
              </SettingsSection>
              <SettingsSection spyId="accent" title="主色" hint="自定义颜色会生成匹配的浅色、深色主色与选中底色">
                <AccentPicker
                  value={settings.accent}
                  customAccent={settings.customAccent}
                  onChange={(id) => onChange({ accent: id, customAccent: null })}
                />
                <Group>
                  <Row label="自定义主色">
                    <span className="flex items-center gap-2">
                      <input
                        type="color"
                        aria-label="自定义主色"
                        className="bg-settings-control h-7 w-10 cursor-pointer appearance-none rounded-md p-0.5 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-[5px] [&::-webkit-color-swatch]:border-0"
                        value={settings.customAccent ?? "#2f80c1"}
                        onChange={(e) => onChange({ customAccent: e.target.value })}
                      />
                      {settings.customAccent && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-muted-foreground h-7 px-2 text-xs"
                          onClick={() => onChange({ customAccent: null })}
                        >
                          恢复预设
                        </Button>
                      )}
                    </span>
                  </Row>
                </Group>
              </SettingsSection>
              <SettingsSection
                spyId="desk"
                title="台面背景"
                hint="配合主题决定工作区与侧栏的底色色温,不影响强调主色;不写入 Markdown"
              >
                <DeskPicker
                  value={settings.desk}
                  dark={deskPreviewDark}
                  onChange={(id) => onChange({ desk: id })}
                />
              </SettingsSection>
              <SettingsSection
                spyId="typography"
                title="正文排版"
                hint="只影响阅读观感,不写入 Markdown"
                action={
                  <Button
                    size="xs"
                    variant="ghost"
                    className="text-muted-foreground"
                    disabled={typographyDefault}
                    onClick={() =>
                      onChange({
                        readerFont: "default",
                        readerFontSize: 16,
                        readerLineHeight: 1.6,
                        readerParagraphSpacing: 0.75,
                        editorWidthMode: "adaptive",
                        editorWidth: 800,
                      })
                    }
                  >
                    <RotateCcw className="size-3" />
                    恢复默认
                  </Button>
                }
              >
                <Group>
                  <Row label="宽度">
                    <SelectControl
                      ariaLabel="正文宽度"
                      value={settings.editorWidthMode}
                      onChange={(v) => onChange({ editorWidthMode: v as EditorWidthMode })}
                    >
                      <option value="adaptive">自适应</option>
                      <option value="fixed">固定宽度</option>
                    </SelectControl>
                  </Row>
                  {settings.editorWidthMode === "fixed" && (
                    <RangeRow
                      label="固定宽度"
                      value={settings.editorWidth}
                      min={600}
                      max={1200}
                      step={20}
                      display={`${settings.editorWidth}px`}
                      onChange={(v) => onChange({ editorWidth: v })}
                    />
                  )}
                  <Row label="字体">
                    <SelectControl
                      ariaLabel="正文字体"
                      value={settings.readerFont}
                      onChange={(v) => onChange({ readerFont: v as ReaderFont })}
                    >
                      <option value="default">系统默认</option>
                      <option value="serif">宋体</option>
                      <option value="kai">楷体</option>
                    </SelectControl>
                  </Row>
                  <RangeRow
                    label="字号"
                    value={settings.readerFontSize}
                    min={13}
                    max={22}
                    step={1}
                    display={`${settings.readerFontSize}px`}
                    onChange={(v) => onChange({ readerFontSize: v })}
                  />
                  <RangeRow
                    label="行高"
                    value={settings.readerLineHeight}
                    min={1.3}
                    max={2.2}
                    step={0.05}
                    display={settings.readerLineHeight.toFixed(2)}
                    onChange={(v) => onChange({ readerLineHeight: v })}
                  />
                  <RangeRow
                    label="段间距"
                    value={settings.readerParagraphSpacing}
                    min={0.2}
                    max={1.6}
                    step={0.05}
                    display={`${settings.readerParagraphSpacing.toFixed(2)}em`}
                    onChange={(v) => onChange({ readerParagraphSpacing: v })}
                  />
                </Group>
              </SettingsSection>
              </div>
            </div>
          )}

          {tab === "editor" && (
            <>
              <SettingsSection
                title="代码块主题"
                hint="内置离线主题,切换不联网;只影响 fenced 代码块、Raw HTML 源码态与 HTML/PDF 导出;行内 code 与 `` 标记仍跟随应用主题,不写入 Markdown"
              >
                <CodeThemePicker
                  value={settings.codeTheme}
                  onChange={(codeTheme) => onChange({ codeTheme })}
                />
              </SettingsSection>

              <SettingsSection
                title="编辑偏好"
                hint="Tab 缩进影响排版正文、代码块与 Markdown 源码;列表/表格仍保留 Tab 的结构语义"
              >
                <Group>
                  <RangeRow
                    label="Tab 缩进"
                    value={settings.tabIndentSize}
                    min={1}
                    max={8}
                    step={1}
                    display={`${settings.tabIndentSize} 字符`}
                    onChange={(v) => onChange({ tabIndentSize: v })}
                  />
                  <SwitchRow
                    label="特殊卡片显示边框"
                    hint="关闭后保留占位与底色,避免内容布局跳动"
                    checked={settings.cardBorder}
                    onCheckedChange={(v) => onChange({ cardBorder: v })}
                  />
                  <SwitchRow
                    label="单元格悬停显示复制"
                    hint="也可在表格浮条点复制图标即时开关;默认关,免普通表视觉嘈杂"
                    checked={settings.tableCellCopy}
                    onCheckedChange={(v) => onChange({ tableCellCopy: v })}
                  />
                  <SwitchRow
                    label="打字机滚动"
                    hint="仅在专注模式生效;输入时将光标保持在视口中线附近"
                    checked={settings.typewriterMode}
                    onCheckedChange={(v) => onChange({ typewriterMode: v })}
                  />
                </Group>
              </SettingsSection>
            </>
          )}

          {tab === "storage" && (
            <>
              <SettingsSection
                title="历史快照"
                hint="快照存在知识库的 .yanzhi/history;自动快照要求内容有变化,超出上限清理最旧"
                action={
                  <Button
                    size="xs"
                    variant="ghost"
                    className="text-muted-foreground"
                    disabled={snapshotDefault}
                    onClick={() => onChange({ snapshotKeep: 30, snapshotIntervalMin: 5 })}
                  >
                    <RotateCcw className="size-3" />
                    恢复默认
                  </Button>
                }
              >
                <Group>
                  <Row label="每篇保留上限">
                    <NumberInput
                      ariaLabel="保留快照上限"
                      unit="份"
                      value={settings.snapshotKeep}
                      min={1}
                      max={200}
                      onChange={(v) => onChange({ snapshotKeep: v })}
                    />
                  </Row>
                  <Row label="自动快照间隔">
                    <NumberInput
                      ariaLabel="自动快照最小间隔分钟"
                      unit="分钟"
                      value={settings.snapshotIntervalMin}
                      min={0}
                      max={120}
                      onChange={(v) => onChange({ snapshotIntervalMin: v })}
                    />
                  </Row>
                </Group>
              </SettingsSection>
              <SettingsSection
                title="资源维护"
                hint="删除后不可恢复;Markdown 仍会引用到的图片和附件不会出现在候选列表"
              >
                <Group>
                  <AssetCleanupRow />
                </Group>
              </SettingsSection>
            </>
          )}

          {tab === "export" && (
            <>
              <SettingsSection
                title="HTML / PDF 排版"
                hint="控制文档标题横幅与导出后的阅读大纲;正文自带同名 H1 时不重复加"
              >
                <Group>
                  <SwitchRow
                    label="附带文件名标题"
                    hint="关闭后 HTML / PDF 不在顶部补文档名"
                    checked={settings.exportDocTitle}
                    onCheckedChange={(v) => onChange({ exportDocTitle: v })}
                  />
                  <SwitchRow
                    label="保留左侧大纲"
                    hint="HTML 显示左侧阅读大纲;PDF 保留阅读器大纲书签"
                    checked={settings.exportOutline}
                    onCheckedChange={(v) => onChange({ exportOutline: v })}
                  />
                  <Row label="标题对齐">
                    <SelectControl
                      ariaLabel="导出文档标题对齐"
                      disabled={!settings.exportDocTitle}
                      value={settings.exportTitleAlign}
                      onChange={(v) =>
                        onChange({ exportTitleAlign: v as "left" | "center" })
                      }
                    >
                      <option value="left">居左</option>
                      <option value="center">居中</option>
                    </SelectControl>
                  </Row>
                </Group>
              </SettingsSection>

              <SettingsSection
                title="Pandoc"
                hint="DOCX 导出使用用户本机 Pandoc;砚知不内置、不自动下载"
                action={
                  <Button size="xs" variant="ghost" className="text-muted-foreground" disabled={pandocChecking} onClick={() => void checkPandoc()}>
                    {pandocChecking ? "检测中…" : "重新检测"}
                  </Button>
                }
              >
                <Group>
                  {!pandocChecking && pandocStatus && !pandocStatus.installed && (
                    <div className="grid gap-2 px-4 py-3.5 text-xs">
                      <div className="text-foreground text-[13px] font-medium">Pandoc 未就绪</div>
                      <p className="text-muted-foreground leading-5">
                        Word 导出需要 Pandoc 3+。砚知保持本地离线，不会内置或自动下载外部转换器。
                      </p>
                      <code className="bg-settings-control overflow-x-auto rounded-md px-2.5 py-1.5 font-mono whitespace-nowrap">
                        {isWindowsPandocGuide
                          ? "winget install --id JohnMacFarlane.Pandoc"
                          : "brew install pandoc"}
                      </code>
                      <p className="text-muted-foreground leading-5">
                        安装后重启砚知，再点击上方「重新检测」。若仍检测不到，请确认 PATH
                        已生效，或直接点击「选择」指定 pandoc / pandoc.exe。
                      </p>
                    </div>
                  )}
                  <Row label="Pandoc 路径">
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      <Input
                        aria-label="Pandoc 路径"
                        className={cn("h-7 flex-1 font-mono text-xs", SOFT_INPUT)}
                        placeholder="自动检测 PATH / 常见安装位置"
                        value={pandocPathInput}
                        onChange={(e) => setPandocPathInput(e.target.value)}
                        onBlur={() => {
                          onChange({
                            pandocPath: pandocPathInput.trim() ? pandocPathInput.trim() : null,
                          });
                          void checkPandoc();
                        }}
                      />
                      <Button size="sm" variant="secondary" className="h-7 shrink-0 px-2.5 text-xs" onClick={() => void pickPandoc()}>
                        选择
                      </Button>
                    </span>
                  </Row>
                  <ValueRow
                    label="检测状态"
                    value={
                      pandocChecking
                        ? "检测中…"
                        : pandocStatus?.installed
                          ? `${pandocStatus.version ?? "已安装"}${pandocStatus.path ? ` · ${pandocStatus.path}` : ""}`
                          : pandocStatus?.error ?? "未检测到 Pandoc 3+"
                    }
                  />
                  <Row label="安装说明">
                    <a
                      className="text-primary text-xs underline-offset-2 hover:underline"
                      href="https://pandoc.org/installing.html"
                      target="_blank"
                      rel="noreferrer"
                    >
                      打开 Pandoc 官方安装页
                    </a>
                  </Row>
                </Group>
              </SettingsSection>

              <SettingsSection
                title="Word 导出"
                hint="默认使用砚知内置模板;代码块配色与正文、标题、表格样式均可自定义"
              >
                <Group>
                  <Row label="代码块配色">
                    <SelectControl
                      ariaLabel="Word 代码块配色"
                      value={settings.docxCodeThemeMode}
                      onChange={(v) => {
                        onChange({ docxCodeThemeMode: v as DocxCodeThemeMode });
                        setSampleNotice(null);
                      }}
                    >
                      <option value="none">无主题（默认）</option>
                      <option value="current">跟随当前主题</option>
                      <option value="yanzhi">砚知默认</option>
                    </SelectControl>
                  </Row>
                  <ValueRow
                    label="当前模板"
                    title={settings.docxReferencePath ?? undefined}
                    value={
                      settings.docxReferencePath
                        ? settings.docxReferencePath.split(/[\\/]/).filter(Boolean).pop() ?? settings.docxReferencePath
                        : "砚知内置模板"
                    }
                  />
                  <Row
                    label="Word 模板示例"
                    hint={
                      sampleNotice ? (
                        <span className={sampleNotice.kind === "error" ? "text-destructive" : undefined}>
                          {sampleNotice.text}
                        </span>
                      ) : (
                        "按当前代码块配色导出示例,在 Word 里改好样式后,选为下方自定义模板"
                      )
                    }
                  >
                    <Button
                      size="sm"
                      variant="secondary"
                      className="h-7 shrink-0 px-2.5 text-xs"
                      disabled={sampleBusy}
                      onClick={() => void exportTemplateSample()}
                    >
                      {sampleBusy ? "导出中…" : "导出示例"}
                    </Button>
                  </Row>
                  <Row
                    label="自定义 Word 模板"
                    hint="选择改过样式的 .docx,仅套用其样式与页面设置,正文不参与导出"
                  >
                    <span className="flex items-center gap-2">
                      <Button size="sm" variant="secondary" className="h-7 px-2.5 text-xs" onClick={() => void pickReferenceDoc()}>
                        选择
                      </Button>
                      {settings.docxReferencePath && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-muted-foreground"
                          onClick={() => onChange({ docxReferencePath: null })}
                        >
                          恢复默认
                        </Button>
                      )}
                    </span>
                  </Row>
                </Group>
              </SettingsSection>

              <SettingsSection
                title="外链图片"
                hint="导出 DOCX 时才访问图片 URL;不发送遥测、不带 Cookie,失败会降级为普通链接"
              >
                <Group>
                  <Row label="嵌入策略">
                    <SelectControl
                      ariaLabel="外链图片嵌入策略"
                      value={settings.docxRemoteImageMode}
                      onChange={(v) => onChange({ docxRemoteImageMode: v as DocxRemoteImageMode })}
                    >
                      <option value="ask">每次询问（推荐）</option>
                      <option value="always">总是下载并嵌入</option>
                      <option value="never">不请求，导出为链接</option>
                    </SelectControl>
                  </Row>
                  <ValueRow label="安全限制" value="仅 http/https 图片 · 禁内网地址 · 单图 25MB · 总量 100MB" />
                </Group>
              </SettingsSection>
            </>
          )}

          {tab === "image" && (
            <SettingsSection
              title="图片处理"
              hint="无透明转 JPG 质量 85,有透明转 PNG;SVG/GIF 保留原格式,不输出 WebP"
            >
              <Group>
                <SwitchRow
                  label="粘贴图片自动压缩"
                  checked={settings.imageCompress}
                  onCheckedChange={(v) => onChange({ imageCompress: v })}
                />
              </Group>
            </SettingsSection>
          )}

          {tab === "search" && (
            <SettingsSection title="全文索引" hint="索引只在本机构建,不会上传任何文档内容">
              <Group>
                <ValueRow label="索引时机" value="保存时自动更新" />
                <Row label="索引异常或内容缺失">
                  <Button size="sm" variant="secondary" className="h-7 px-2.5 text-xs" onClick={onRebuildIndex}>
                    重建索引
                  </Button>
                </Row>
              </Group>
            </SettingsSection>
          )}

          {tab === "ai" && <AiSettingsPanel settings={settings} onChange={onChange} />}
        </div>
      </div>
    </div>
  );
}
