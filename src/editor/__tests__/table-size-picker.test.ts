import { describe, expect, it } from "vitest";
import { TABLE_SIZE_MAX, TABLE_SIZE_MIN, expandGridSize } from "../table-size-picker";

/**
 * 插入表格网格选择器的扩展规则:默认 4 x 4,悬停边界逐格外扩,
 * 最高 10 x 10,网格不因回移而收缩。
 */

describe("expandGridSize", () => {
  it("无悬停时保持原网格", () => {
    expect(expandGridSize({ rows: 4, cols: 4 }, null)).toEqual({ rows: 4, cols: 4 });
    expect(expandGridSize({ rows: 7, cols: 5 }, null)).toEqual({ rows: 7, cols: 5 });
  });

  it("悬停到边界外扩一格", () => {
    // 4 x 4 网格里悬停最后一行/列(下标 3)→ 扩到 5 x 5
    expect(expandGridSize({ rows: 4, cols: 4 }, { row: 3, col: 3 })).toEqual({ rows: 5, cols: 5 });
    // 只到边界行、列在中间 → 只修行扩,列不动
    expect(expandGridSize({ rows: 4, cols: 4 }, { row: 3, col: 1 })).toEqual({ rows: 5, cols: 4 });
  });

  it("回移不收缩", () => {
    expect(expandGridSize({ rows: 6, cols: 6 }, { row: 1, col: 1 })).toEqual({ rows: 6, cols: 6 });
    expect(expandGridSize({ rows: 6, cols: 4 }, { row: 0, col: 0 })).toEqual({ rows: 6, cols: 4 });
  });

  it("最高 10 x 10 封顶", () => {
    expect(expandGridSize({ rows: TABLE_SIZE_MIN, cols: TABLE_SIZE_MIN }, { row: 9, col: 9 })).toEqual({
      rows: TABLE_SIZE_MAX,
      cols: TABLE_SIZE_MAX,
    });
    expect(expandGridSize({ rows: TABLE_SIZE_MAX, cols: TABLE_SIZE_MAX }, { row: 9, col: 9 })).toEqual({
      rows: TABLE_SIZE_MAX,
      cols: TABLE_SIZE_MAX,
    });
  });
});
