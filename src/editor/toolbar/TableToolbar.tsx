import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { useEditorState } from "@tiptap/react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowUpToLine,
  ChevronDown,
  Columns3,
  Copy,
  FoldVertical,
  Rows3,
  StretchHorizontal,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/hint";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  applyTableStructure,
  getTableContext,
  insertTableAxis,
  setColumnAlign,
  toStructureAnchor,
  type ColumnAlign,
  type ColumnVAlign,
  type TableStructureAnchor,
  type TableStructureOp,
} from "../table-utils";
import { TableCountInsertRow } from "./TableCountInsertRow";
import { resetTableColumnWidths, setColumnVAlignAt } from "../extensions/table-resize";
import { setDeleteAxisHighlight } from "../extensions/delete-axis-highlight";

/**
 * 表格编辑工具条(PRD §5.3.9):光标进入表格时浮在表格上方。
 * 对齐走 table-utils 整列设置;行列增删按打开菜单时冻结的 tablePos/行列下标改结构。
 * 「行/列」菜单里上下(左右)插入带数量框 + 勾选确认(与单元格右键共用)。
 */

const TOOLBAR_HEIGHT = 34;

const ALIGN_ITEMS = [
  { key: "left", label: "左对齐", icon: AlignLeft },
  { key: "center", label: "居中", icon: AlignCenter },
  { key: "right", label: "右对齐", icon: AlignRight },
] as const;

const VALIGN_ITEMS = [
  { key: "top", label: "顶部对齐", icon: ArrowUpToLine },
  { key: "middle", label: "垂直居中", icon: FoldVertical },
  { key: "bottom", label: "底部对齐", icon: ArrowDownToLine },
] as const;

interface TableToolbarProps {
  editor: Editor;
  /** 单元格悬停复制(与设置 tableCellCopy 同源) */
  cellCopy?: boolean;
  onToggleCellCopy?: () => void;
}

export function TableToolbar({ editor, cellCopy = false, onToggleCellCopy }: TableToolbarProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [layoutTick, setLayoutTick] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const structureAnchorRef = useRef<TableStructureAnchor | null>(null);
  /** 打开垂直对齐菜单时冻结选中列,避免菜单抢焦点后选区漂移改错列 */
  const vAlignAnchorRef = useRef<{ tablePos: number; colIndexes: number[] } | null>(null);

  const state = useEditorState({
    editor,
    selector: ({ editor }) => {
      const ctx = getTableContext(editor.state);
      return {
        inTable: !!ctx,
        tablePos: ctx?.tablePos ?? -1,
        rows: ctx?.rows ?? 0,
        cols: ctx?.cols ?? 0,
        colKey: ctx?.colIndexes.join(",") ?? "",
        align: ctx?.align ?? null,
        vAlign: ctx?.vAlign ?? null,
        anchor: ctx ? toStructureAnchor(ctx) : null,
      };
    },
  });

  useLayoutEffect(() => {
    if ((!state.inTable && !menuOpen) || (state.tablePos < 0 && !menuOpen)) {
      if (!menuOpen) setPos(null);
      return;
    }
    const host = ref.current?.parentElement;
    const tablePos =
      menuOpen && structureAnchorRef.current
        ? structureAnchorRef.current.tablePos
        : state.tablePos;
    if (tablePos < 0) {
      if (!menuOpen) setPos(null);
      return;
    }
    const dom = editor.view.nodeDOM(tablePos) as HTMLElement | null;
    const tableEl =
      dom?.tagName === "TABLE"
        ? dom
        : ((dom?.querySelector("table") as HTMLElement | null) ?? dom);
    if (!host || !tableEl) {
      if (!menuOpen) setPos(null);
      return;
    }
    const t = tableEl.getBoundingClientRect();
    const h = host.getBoundingClientRect();
    setPos({
      top: Math.max(0, t.top - h.top - TOOLBAR_HEIGHT - 6),
      left: t.left - h.left,
    });
  }, [editor, state.inTable, state.tablePos, state.rows, state.cols, layoutTick, menuOpen]);

  useEffect(() => {
    const host = ref.current?.parentElement;
    if (!host || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setLayoutTick((t) => t + 1));
    ro.observe(host);
    return () => ro.disconnect();
  }, []);

  const visible = (state.inTable || menuOpen) && pos;
  if (!visible) {
    return <div ref={ref} className="hidden" aria-hidden="true" />;
  }

  const rows = (menuOpen && structureAnchorRef.current?.rows) || state.rows;
  const cols = (menuOpen && structureAnchorRef.current?.cols) || state.cols;

  const snapshotStructureAnchor = () => {
    const ctx = getTableContext(editor.state);
    if (ctx) structureAnchorRef.current = toStructureAnchor(ctx);
  };

  const resolveAnchor = () => structureAnchorRef.current ?? state.anchor;

  const runStructure = (op: TableStructureOp) => {
    const anchor = resolveAnchor();
    if (!anchor) return;
    setDeleteAxisHighlight(editor, null);
    applyTableStructure(editor, anchor, op);
    editor.commands.focus();
  };

  const runBatch = (
    axis: "row" | "column",
    where: "before" | "after",
    count: number,
  ) => {
    const anchor = resolveAnchor();
    if (!anchor) return;
    if (insertTableAxis(editor, anchor, count, axis, where)) editor.commands.focus();
  };

  const onStructureMenuOpenChange = (open: boolean) => {
    setMenuOpen(open);
    if (open) snapshotStructureAnchor();
    else {
      structureAnchorRef.current = null;
      setDeleteAxisHighlight(editor, null);
    }
  };

  /** 悬停「删除表格」时高亮整张表 */
  const previewDeleteTable = (hover: boolean) => {
    const tablePos = state.tablePos;
    setDeleteAxisHighlight(
      editor,
      hover && tablePos >= 0 ? { tablePos, axis: "table", index: 0 } : null,
    );
  };

  /** 悬停「删除行/删除列」时按打开菜单时冻结的锚点预览目标行/列 */
  const previewDeleteAxis = (axis: "row" | "column", hover: boolean) => {
    if (!hover) {
      setDeleteAxisHighlight(editor, null);
      return;
    }
    const anchor = structureAnchorRef.current;
    if (!anchor) return;
    setDeleteAxisHighlight(editor, {
      tablePos: anchor.tablePos,
      axis,
      index: axis === "row" ? anchor.rowIndex : anchor.colIndex,
    });
  };

  return (
    <div
      ref={ref}
      className="chrome-float bg-background/95 border-border-subtle absolute z-20 flex items-center gap-0.5 rounded-lg border p-0.5 shadow-md backdrop-blur"
      style={{ top: pos.top, left: pos.left, height: TOOLBAR_HEIGHT }}
    >
      <span className="text-muted-foreground px-1.5 text-[10px] font-semibold tracking-wide">表格</span>
      <div className="bg-border-subtle mx-0.5 h-4 w-px shrink-0" />
      <AxisMenu
        icon={Rows3}
        label="行"
        deleteLabel="删除行"
        deleteDisabled={rows <= 1}
        beforeLabel="在上方插入行"
        afterLabel="在下方插入行"
        onPrepare={snapshotStructureAnchor}
        onOpenChange={onStructureMenuOpenChange}
        onDelete={() => runStructure("deleteRow")}
        onDeleteHover={(hover) => previewDeleteAxis("row", hover)}
        onInsert={(where, count) => runBatch("row", where, count)}
      />
      <AxisMenu
        icon={Columns3}
        label="列"
        deleteLabel="删除列"
        deleteDisabled={cols <= 1}
        beforeLabel="在左侧插入列"
        afterLabel="在右侧插入列"
        onPrepare={snapshotStructureAnchor}
        onOpenChange={onStructureMenuOpenChange}
        onDelete={() => runStructure("deleteColumn")}
        onDeleteHover={(hover) => previewDeleteAxis("column", hover)}
        onInsert={(where, count) => runBatch("column", where, count)}
      />

      <div className="bg-border-subtle mx-1 h-4 w-px shrink-0" />

      {ALIGN_ITEMS.map(({ key, label, icon: Icon }) => (
        <Hint key={key} label={label}>
          <Button
            variant="ghost"
            size="icon-xs"
            className={cn(
              "text-muted-foreground hover:text-foreground",
              state.align === key && "bg-selection text-foreground hover:text-foreground",
            )}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setColumnAlign(editor, state.align === key ? null : (key as ColumnAlign));
              editor.view.focus();
            }}
          >
            <Icon className="size-3.5" />
          </Button>
        </Hint>
      ))}
      <VAlignMenu
        value={state.vAlign}
        onOpenChange={(open) => {
          if (open) {
            const ctx = getTableContext(editor.state);
            vAlignAnchorRef.current = ctx
              ? { tablePos: ctx.tablePos, colIndexes: ctx.colIndexes }
              : null;
          }
          onStructureMenuOpenChange(open);
        }}
        onSelect={(vAlign) => {
          const frozen = vAlignAnchorRef.current;
          const ctx = frozen ? null : getTableContext(editor.state);
          const target = frozen ?? (ctx ? { tablePos: ctx.tablePos, colIndexes: ctx.colIndexes } : null);
          if (target) setColumnVAlignAt(editor, target.tablePos, target.colIndexes, vAlign);
        }}
        onCloseAutoFocus={(e) => {
          // 菜单抢走焦点后 PM 失焦期间不同步 DOM 选区;关闭时拦回焦到触发器,下一帧再回焦编辑器
          e.preventDefault();
          requestAnimationFrame(() => {
            if (!editor.isDestroyed) editor.view.focus();
          });
        }}
      />

      <div className="bg-border-subtle mx-1 h-4 w-px shrink-0" />
      <Hint label="自适应列宽">
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="自适应列宽"
          className="text-muted-foreground hover:text-foreground"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => resetTableColumnWidths(editor, state.tablePos)}
        >
          <StretchHorizontal className="size-3.5" />
        </Button>
      </Hint>

      {onToggleCellCopy && (
        <>
          <div className="bg-border-subtle mx-1 h-4 w-px shrink-0" />
          <Hint label={cellCopy ? "关闭单元格复制" : "开启单元格复制"}>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-pressed={cellCopy}
              className={cn(
                "text-muted-foreground hover:text-foreground",
                cellCopy && "bg-selection text-foreground hover:text-foreground",
              )}
              onMouseDown={(e) => e.preventDefault()}
              onClick={onToggleCellCopy}
            >
              <Copy className="size-3.5" />
            </Button>
          </Hint>
        </>
      )}

      <div className="bg-border-subtle mx-1 h-4 w-px shrink-0" />

      <Hint label="删除表格">
        <Button
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground hover:text-foreground"
          onMouseDown={(e) => e.preventDefault()}
          onMouseEnter={() => previewDeleteTable(true)}
          onMouseLeave={() => previewDeleteTable(false)}
          onFocus={() => previewDeleteTable(true)}
          onBlur={() => previewDeleteTable(false)}
          onClick={() => {
            setDeleteAxisHighlight(editor, null);
            editor.chain().focus().deleteTable().run();
          }}
        >
          <Trash2 className="size-3.5" />
        </Button>
      </Hint>
    </div>
  );
}

function VAlignMenu({
  value,
  onSelect,
  onOpenChange,
  onCloseAutoFocus,
}: {
  value: ColumnVAlign | null;
  onSelect: (vAlign: ColumnVAlign) => void;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const [open, setOpen] = useState(false);
  const active = value ?? "top";
  const CurrentIcon =
    (VALIGN_ITEMS.find((item) => item.key === active) ?? VALIGN_ITEMS[0]).icon;

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        onOpenChange(next);
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label="垂直对齐"
          className="text-muted-foreground hover:text-foreground gap-0.5 px-1.5"
          onMouseDown={(e) => e.preventDefault()}
        >
          <CurrentIcon className="size-3.5" />
          <ChevronDown className="size-3 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="min-w-40 p-1"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DropdownMenuRadioGroup
          value={value ?? ""}
          onValueChange={(next) => {
            onSelect(next as ColumnVAlign);
            setOpen(false);
            onOpenChange(false);
          }}
        >
          {VALIGN_ITEMS.map(({ key, label, icon: Icon }) => (
            <DropdownMenuRadioItem key={key} value={key}>
              <Icon className="size-3.5 text-muted-foreground" />
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AxisMenu({
  icon: Icon,
  label,
  beforeLabel,
  afterLabel,
  deleteLabel,
  deleteDisabled,
  onPrepare,
  onOpenChange,
  onDelete,
  onDeleteHover,
  onInsert,
}: {
  icon: typeof Rows3;
  label: string;
  beforeLabel: string;
  afterLabel: string;
  deleteLabel: string;
  deleteDisabled: boolean;
  onPrepare: () => void;
  onOpenChange: (open: boolean) => void;
  onDelete: () => void;
  onDeleteHover?: (hover: boolean) => void;
  onInsert: (where: "before" | "after", count: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [openSeq, setOpenSeq] = useState(0);

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        if (next) setOpenSeq((s) => s + 1);
        setOpen(next);
        onOpenChange(next);
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground hover:text-foreground px-2"
          onMouseDown={(e) => {
            e.preventDefault();
            onPrepare();
          }}
        >
          <Icon className="size-3.5" />
          {label}
          <ChevronDown className="size-3 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="min-w-52 p-1"
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        {/* openSeq 每次打开递增,数量框回到默认 1 */}
        <TableCountInsertRow
          key={`before-${openSeq}`}
          label={beforeLabel}
          onCommit={(n) => {
            onInsert("before", n);
            setOpen(false);
            onOpenChange(false);
          }}
        />
        <TableCountInsertRow
          key={`after-${openSeq}`}
          label={afterLabel}
          onCommit={(n) => {
            onInsert("after", n);
            setOpen(false);
            onOpenChange(false);
          }}
        />
        <DropdownMenuSeparator className="my-1" />
        <DropdownMenuItem
          disabled={deleteDisabled}
          onMouseDown={(e) => e.preventDefault()}
          onPointerEnter={() => {
            if (!deleteDisabled) onDeleteHover?.(true);
          }}
          onPointerLeave={() => onDeleteHover?.(false)}
          onFocus={() => {
            if (!deleteDisabled) onDeleteHover?.(true);
          }}
          onBlur={() => onDeleteHover?.(false)}
          onSelect={(e) => {
            e.preventDefault();
            onDelete();
          }}
        >
          {deleteLabel}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
