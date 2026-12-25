import { forwardRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { useEditorState } from "@tiptap/react";
import type { Selection } from "@tiptap/pm/state";
import {
  Bold,
  Check,
  ChevronDown,
  ClipboardCopy,
  Code,
  FileCode2,
  Highlighter,
  Italic,
  Link2,
  List,
  ListOrdered,
  ListTodo,
  Minus,
  Palette,
  Redo2,
  Smile,
  Strikethrough,
  Table,
  TextQuote,
  Underline,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { EDITOR_COLUMN_CLASS } from "../layout";
import { Hint } from "@/components/hint";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { FONT_COLORS } from "../extensions/font-color";
import { copyPlainText, copyRichText } from "../clipboard";
import { markdownForRange } from "../copy-markdown";
import { TableSizePicker } from "../table-size-picker";
import { EmojiPickerPanel } from "@/components/emoji-picker-panel";
import { applyLinkAtSelection } from "../apply-link";
import { cn } from "@/lib/utils";

/**
 * M1 顶部格式工具栏(语雀式):标题下拉 + 行内格式 + 链接 + 块类型 + 撤销重做。
 * 操作后必须回焦编辑器并保留选区:
 * - 普通按钮:onMouseDown preventDefault 防抢焦 + chain().focus()
 * - radix 下拉:打开时快照选区;Content onCloseAutoFocus 拦回焦到触发器,改回编辑器
 * - 链接弹层需输入,关闭/确定后再回焦
 */

/** 只用中文层级名;不用 H1/H2 图标(字形与「标题 N」重复) */
const HEADING_ITEMS = [
  { level: 0, label: "正文", className: "text-sm font-normal" },
  { level: 1, label: "标题 1", className: "text-[15px] font-semibold" },
  { level: 2, label: "标题 2", className: "text-sm font-semibold" },
  { level: 3, label: "标题 3", className: "text-[13px] font-semibold" },
  { level: 4, label: "标题 4", className: "text-xs font-semibold" },
  { level: 5, label: "标题 5", className: "text-xs font-medium" },
  { level: 6, label: "标题 6", className: "text-[11px] font-medium" },
] as const;

function Divider() {
  return <div className="bg-border-subtle mx-0.5 h-4 w-px shrink-0" />;
}

type ToolButtonProps = React.ComponentPropsWithoutRef<"button"> & {
  title: string;
  active?: boolean;
  onClick: () => void;
};

/**
 * forwardRef:PopoverTrigger asChild → ToolButton 时 radix 要往 DOM 挂 popper anchor ref。
 * ref 必须经 Hint 合并(Hint 会把收到的 ref 克隆到 children 上,覆盖 Button 上的 ref),
 * 直接写 <Button ref={ref}> 会被 Hint 的 cloneElement 覆盖为 null,弹层定位即失效。
 */
const ToolButton = forwardRef<HTMLButtonElement, ToolButtonProps>(function ToolButton(
  { title, active, disabled, onClick, className, children, ...rest },
  ref,
) {
  return (
    <Hint ref={ref} label={title}>
      <Button
        {...rest}
        variant="ghost"
        size="icon"
        disabled={disabled}
        className={cn(
          "text-muted-foreground hover:text-foreground size-8 rounded-md",
          className,
          active && "bg-selection text-foreground ring-primary/20 hover:text-foreground ring-1",
        )}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onClick}
      >
        {children}
      </Button>
    </Hint>
  );
});
ToolButton.displayName = "ToolButton";

export function EditorToolbar({
  editor,
  sourceMode = false,
  onToggleSource,
}: {
  editor: Editor;
  sourceMode?: boolean;
  onToggleSource: () => void;
}) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  // 下拉打开瞬间的选区快照:radix 会挪走焦点,PM 失焦期间不同步 DOM 选区;
  // 命令前显式恢复,关闭时再拦 onCloseAutoFocus 以免焦点落回触发按钮
  const [menuSelection, setMenuSelection] = useState<Selection | null>(null);

  const state = useEditorState({
    editor,
    selector: ({ editor }) => ({
      heading:
        [1, 2, 3, 4, 5, 6].find((l) => editor.isActive("heading", { level: l }))
        ?? 0,
      bold: editor.isActive("bold"),
      italic: editor.isActive("italic"),
      underline: editor.isActive("underline"),
      strike: editor.isActive("strike"),
      code: editor.isActive("code"),
      highlight: editor.isActive("highlight"),
      fontColor: editor.getAttributes("fontColor").color as string | null,
      link: editor.isActive("link"),
      bulletList: editor.isActive("bulletList"),
      orderedList: editor.isActive("orderedList"),
      taskList: editor.isActive("taskList"),
      blockquote: editor.isActive("blockquote"),
      table: editor.isActive("table"),
      canUndo: editor.can().undo(),
      canRedo: editor.can().redo(),
    }),
  });

  const snapshotMenuSelection = (open: boolean) => {
    if (open) setMenuSelection(editor.state.selection);
  };

  // 表格网格选择弹层;选完行列立即插入并收起
  const [tablePickerOpen, setTablePickerOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);

  const restoreEditorFocus = (e: Event) => {
    e.preventDefault();
    editor.commands.focus();
  };

  const withMenuSelection = () => {
    const chain = editor.chain().focus();
    if (menuSelection) {
      chain.command(({ tr }) => {
        tr.setSelection(menuSelection);
        return true;
      });
    }
    return chain;
  };

  const applyHeading = (level: number) => {
    const chain = withMenuSelection();
    if (level === 0) {
      chain.setParagraph().run();
    } else {
      chain.toggleHeading({ level: level as 1 | 2 | 3 | 4 | 5 | 6 }).run();
    }
  };

  const openLinkPopover = (open: boolean) => {
    if (open) {
      setMenuSelection(editor.state.selection);
      setLinkUrl((editor.getAttributes("link").href as string) ?? "");
    }
    setLinkOpen(open);
  };

  const applyLink = () => {
    applyLinkAtSelection(editor, linkUrl, menuSelection);
    setLinkOpen(false);
  };

  const currentHeading =
    HEADING_ITEMS.find((item) => item.level === state.heading) ?? HEADING_ITEMS[0];

  if (sourceMode) {
    return (
      <div
        role="toolbar"
        aria-label="源码模式工具栏"
        className="yz-toolbar chrome-toolbar-host bg-editor flex h-11 shrink-0 items-center justify-center px-4 py-1"
      >
        <div className={`chrome-toolbar-align mx-auto h-full w-full min-w-0 px-16 ${EDITOR_COLUMN_CLASS}`}>
          <div className="chrome-toolbar border-border-subtle bg-raised flex h-9 items-center gap-2 rounded-lg border px-2 shadow-sm">
            <FileCode2 className="text-primary size-4 shrink-0" />
            <span className="text-foreground/85 text-xs font-medium">Markdown 源码</span>
            <span className="text-muted-foreground text-[10px]">标准 Markdown · 自动保存</span>
            <Divider />
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground hover:text-foreground h-8 gap-1.5 px-2 text-xs"
              onMouseDown={(e) => e.preventDefault()}
              onClick={onToggleSource}
            >
              <Code className="size-3.5" />
              返回排版视图
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div role="toolbar" aria-label="格式工具栏" className="yz-toolbar chrome-toolbar-host bg-editor flex h-11 shrink-0 items-center justify-center px-4 py-1">
      {/* 卡片:display:contents,胶囊仍由 host 居中。平铺:变成正文同宽的列,按钮对齐文字而不是贴面板左缘 */}
      <div className={`chrome-toolbar-align mx-auto h-full w-full min-w-0 px-16 ${EDITOR_COLUMN_CLASS}`}>
      <div className="chrome-toolbar border-border-subtle bg-raised flex h-9 max-h-9 w-fit max-w-full min-w-0 items-center gap-0.5 overflow-x-auto overflow-y-hidden rounded-lg border px-1 shadow-sm [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {/* 标题下拉 */}
      <DropdownMenu onOpenChange={snapshotMenuSelection}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            className="text-muted-foreground hover:text-foreground h-8 min-w-[4.5rem] justify-between gap-1 rounded-md px-2 font-normal"
            onMouseDown={(e) => e.preventDefault()}
          >
            <span className="truncate">{currentHeading.label}</span>
            <ChevronDown className="size-3.5 shrink-0 opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="w-36"
          onCloseAutoFocus={restoreEditorFocus}
        >
          {HEADING_ITEMS.map((item) => (
            <DropdownMenuItem
              key={item.level}
              onClick={() => applyHeading(item.level)}
              className={cn(
                state.heading === item.level &&
                  "bg-selection text-foreground hover:bg-selection focus:bg-selection",
              )}
            >
              <span className={cn("flex-1", item.className)}>{item.label}</span>
              <span className="text-muted-foreground text-[10px]">⌘/Ctrl+{item.level}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <Divider />

      {/* 行内格式 */}
      <ToolButton title="加粗" active={state.bold} onClick={() => editor.chain().focus().toggleBold().run()}>
        <Bold className="size-4" />
      </ToolButton>
      <ToolButton title="斜体" active={state.italic} onClick={() => editor.chain().focus().toggleItalic().run()}>
        <Italic className="size-4" />
      </ToolButton>
      <ToolButton title="下划线" className="yz-toolbar-hide-narrow" active={state.underline} onClick={() => editor.chain().focus().toggleUnderline().run()}>
        <Underline className="size-4" />
      </ToolButton>
      <ToolButton title="删除线" className="yz-toolbar-hide-cozy" active={state.strike} onClick={() => editor.chain().focus().toggleStrike().run()}>
        <Strikethrough className="size-4" />
      </ToolButton>
      <ToolButton title="行内代码" className="yz-toolbar-hide-narrow" active={state.code} onClick={() => editor.chain().focus().toggleCode().run()}>
        <Code className="size-4" />
      </ToolButton>
      <ToolButton title="高亮" className="yz-toolbar-hide-compact" active={state.highlight} onClick={() => editor.chain().focus().toggleHighlight().run()}>
        <Highlighter className="size-4" />
      </ToolButton>

      {/* 文字颜色(色卡下拉,§10 方言预设色) */}
      <DropdownMenu onOpenChange={snapshotMenuSelection}>
        <Hint label="文字颜色">
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className={cn(
                "text-muted-foreground hover:text-foreground size-8 rounded-md yz-toolbar-hide-compact",
                state.fontColor && "bg-selection text-foreground ring-primary/20 hover:text-foreground ring-1",
              )}
              onMouseDown={(e) => e.preventDefault()}
            >
              <Palette className="size-4" />
            </Button>
          </DropdownMenuTrigger>
        </Hint>
        <DropdownMenuContent
          align="start"
          className="w-40 p-2"
          onCloseAutoFocus={restoreEditorFocus}
        >
          <div className="grid grid-cols-4 gap-1">
            {FONT_COLORS.map((c) => (
              <DropdownMenuItem
                key={c.value}
                title={c.label}
                className="justify-center px-1"
                onClick={() =>
                  withMenuSelection()
                    .setMark("fontColor", { color: c.value })
                    .run()
                }
              >
                <span
                  className="flex size-6 items-center justify-center rounded-md"
                  style={{ backgroundColor: c.value }}
                >
                  {state.fontColor === c.value && (
                    <Check className="size-3.5 text-white" />
                  )}
                </span>
              </DropdownMenuItem>
            ))}
          </div>
          <DropdownMenuSeparator className="my-1.5" />
          <DropdownMenuItem
            onClick={() => withMenuSelection().unsetMark("fontColor").run()}
          >
            <span className="flex size-6 items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground">
              A
            </span>
            默认
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Divider />

      {/* 链接(需输入,打开时允许抢焦;关闭回编辑器) */}
      <Popover open={linkOpen} onOpenChange={openLinkPopover}>
        <Hint label="链接">
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className={cn(
                "text-muted-foreground hover:text-foreground size-8 rounded-md",
                state.link && "bg-selection text-foreground ring-primary/20 hover:text-foreground ring-1",
              )}
            >
              <Link2 className="size-4" />
            </Button>
          </PopoverTrigger>
        </Hint>
        <PopoverContent
          align="start"
          className="w-72 p-2.5"
          onCloseAutoFocus={restoreEditorFocus}
        >
          <Input
            autoFocus
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") applyLink();
              if (e.key === "Escape") setLinkOpen(false);
            }}
            placeholder="https:// 或文件路径"
          />
          <div className="mt-2 flex justify-end gap-1.5">
            {editor.isActive("link") && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  applyLinkAtSelection(editor, "", menuSelection);
                  setLinkOpen(false);
                }}
              >
                移除
              </Button>
            )}
            <Button size="sm" disabled={!linkUrl.trim()} onClick={applyLink}>
              确定
            </Button>
          </div>
        </PopoverContent>
      </Popover>

      {/* 表情 Emoji:直接插入 Unicode 文本,不改 Schema 与序列化;打开时快照选区插入后回焦 */}
      <Popover
        open={emojiOpen}
        onOpenChange={(open) => {
          snapshotMenuSelection(open);
          setEmojiOpen(open);
        }}
      >
        <Hint label="表情 Emoji">
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="插入表情"
              className="text-muted-foreground hover:text-foreground size-8 rounded-md"
              onMouseDown={(e) => e.preventDefault()}
            >
              <Smile className="size-4" />
            </Button>
          </PopoverTrigger>
        </Hint>
        <PopoverContent
          align="start"
          className="w-[348px] p-2.5"
          onCloseAutoFocus={restoreEditorFocus}
        >
          <EmojiPickerPanel
            listHeightClassName="h-[280px]"
            onPick={(item) => {
              withMenuSelection().insertContent(item.char).run();
              setEmojiOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>

      <Divider />

      {/* 块类型 */}
      <ToolButton title="无序列表" active={state.bulletList} onClick={() => editor.chain().focus().toggleBulletList().run()}>
        <List className="size-4" />
      </ToolButton>
      <ToolButton title="有序列表" active={state.orderedList} onClick={() => editor.chain().focus().toggleOrderedList().run()}>
        <ListOrdered className="size-4" />
      </ToolButton>
      <ToolButton title="待办列表" className="yz-toolbar-hide-compact" active={state.taskList} onClick={() => editor.chain().focus().toggleTaskList().run()}>
        <ListTodo className="size-4" />
      </ToolButton>
      <ToolButton title="引用" className="yz-toolbar-hide-compact" active={state.blockquote} onClick={() => editor.chain().focus().toggleBlockquote().run()}>
        <TextQuote className="size-4" />
      </ToolButton>
      <ToolButton title="分割线" className="yz-toolbar-hide-cozy" onClick={() => editor.chain().focus().setHorizontalRule().run()}>
        <Minus className="size-4" />
      </ToolButton>
      <Popover open={tablePickerOpen} onOpenChange={setTablePickerOpen}>
        <PopoverTrigger asChild>
          <ToolButton title="表格" className="yz-toolbar-hide-compact" active={state.table} onClick={() => {}}>
            <Table className="size-4" />
          </ToolButton>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-0" onCloseAutoFocus={restoreEditorFocus}>
          <TableSizePicker
            onPick={(rows, cols) => {
              editor.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run();
              setTablePickerOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>

      <Divider />

      {/* 复制为(纯文本 / 富文本 HTML,贴微信邮件等) */}
      <DropdownMenu modal={false} onOpenChange={snapshotMenuSelection}>
        <Hint label="复制为">
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="text-muted-foreground hover:text-foreground size-8 rounded-md yz-toolbar-hide-cozy"
              onMouseDown={(e) => e.preventDefault()}
            >
              <ClipboardCopy className="size-4" />
            </Button>
          </DropdownMenuTrigger>
        </Hint>
        <DropdownMenuContent
          align="start"
          className="w-36"
          onCloseAutoFocus={restoreEditorFocus}
        >
          <DropdownMenuItem
            onClick={() => {
              const selection = menuSelection ?? editor.state.selection;
              void copyPlainText(
                markdownForRange(
                  editor.state.doc,
                  editor.schema,
                  selection.from,
                  selection.to,
                ),
              );
            }}
          >
            复制为 Markdown
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => void copyPlainText(editor.state.doc.textContent)}
          >
            复制为纯文本
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() =>
              void copyRichText(
                editor.getHTML(),
                editor.state.doc.textContent,
              )
            }
          >
            复制为 HTML
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <ToolButton title="撤销" disabled={!state.canUndo} onClick={() => editor.chain().focus().undo().run()}>
        <Undo2 className="size-4" />
      </ToolButton>
      <ToolButton title="重做" disabled={!state.canRedo} onClick={() => editor.chain().focus().redo().run()}>
        <Redo2 className="size-4" />
      </ToolButton>
      </div>
      </div>
    </div>
  );
}
