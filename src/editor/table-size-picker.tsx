import { useState } from "react";

/** 网格选择器最多可选到的行/列数 */
export const TABLE_SIZE_MAX = 10;
/** 打开时默认展示 4 x 4 */
export const TABLE_SIZE_MIN = 4;

/**
 * 悬停到当前网格边界时向外扩一格(最高 10,不回缩),4–10 夹取。
 * 抽成纯函数便于单测;row/col 为 0 起下标。
 */
export function expandGridSize(
  prev: { rows: number; cols: number },
  hover: { row: number; col: number } | null,
): { rows: number; cols: number } {
  if (!hover) return prev;
  const grow = (prevAxis: number, hoverAxis: number) =>
    Math.min(TABLE_SIZE_MAX, Math.max(prevAxis, hoverAxis + 2));
  return {
    rows: Math.max(TABLE_SIZE_MIN, grow(prev.rows, hover.row)),
    cols: Math.max(TABLE_SIZE_MIN, grow(prev.cols, hover.col)),
  };
}

/**
 * 语雀式「插入表格」网格选择器:默认展示 4 x 4,鼠标滑到边界逐格扩出
 * 更多行/列(最多 10 x 10),高亮左上角矩形,底部提示当前行列数,
 * 点击即按高亮范围回调。工具条弹层 / 右键菜单 / 斜杠菜单共用。
 * 插入语义与 insertTable 一致,首行为表头由调用方传 withHeaderRow。
 */
export function TableSizePicker({
  onPick,
}: {
  onPick: (rows: number, cols: number) => void;
}) {
  const [grid, setGrid] = useState({ rows: TABLE_SIZE_MIN, cols: TABLE_SIZE_MIN });
  const [hover, setHover] = useState<{ row: number; col: number } | null>(null);

  const enterCell = (row: number, col: number) => {
    setHover({ row, col });
    setGrid((prev) => expandGridSize(prev, { row, col }));
  };

  return (
    <div className="flex flex-col gap-2 p-3" onPointerLeave={() => setHover(null)}>
      <div
        aria-label="表格行列选择"
        className="grid gap-0.5"
        style={{ gridTemplateColumns: `repeat(${grid.cols}, 1.25rem)` }}
      >
        {Array.from({ length: grid.rows * grid.cols }, (_, i) => {
          const row = Math.floor(i / grid.cols);
          const col = i % grid.cols;
          const inRange = hover !== null && row <= hover.row && col <= hover.col;
          return (
            <button
              key={`${row}-${col}`}
              type="button"
              tabIndex={-1}
              aria-label={`插入 ${row + 1} 行 ${col + 1} 列表格`}
              className={
                inRange
                  ? "border-primary/30 bg-selection size-5 rounded-[3px] border"
                  : "border-border-subtle bg-background size-5 rounded-[3px] border"
              }
              onPointerEnter={() => enterCell(row, col)}
              onClick={() => onPick(row + 1, col + 1)}
            />
          );
        })}
      </div>
      <div
        aria-live="polite"
        className="text-foreground h-4 text-[12px] font-medium tabular-nums"
      >
        {hover ? `${hover.row + 1} x ${hover.col + 1}` : ""}
      </div>
    </div>
  );
}
