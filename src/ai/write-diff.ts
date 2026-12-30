import type { Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";

/** AI 回写记录:保存写入前后的文档快照,用于一次性撤销与差异对比(仅内存) */
export interface AiWriteRecord {
  mode: "insert" | "replace";
  /** 写入前该区间的纯文本(插入时为空) */
  beforeText: string;
  /** 写入的 Markdown 原文 */
  afterText: string;
  /** 写入前/后的完整文档快照,撤销时整篇精确还原,避免跨块删除留下空块外壳 */
  beforeDoc: PMNode;
  afterDoc: PMNode;
}

export interface DiffLine {
  type: "same" | "removed" | "added";
  text: string;
}

/** 行级 LCS diff(零依赖);超长文本退化为整段删除+新增,避免 O(n*m) 卡住 */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before ? before.split("\n") : [];
  const b = after ? after.split("\n") : [];
  if (a.length * b.length > 250_000) {
    return [
      ...a.map((text): DiffLine => ({ type: "removed", text })),
      ...b.map((text): DiffLine => ({ type: "added", text })),
    ];
  }
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] =
        a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ type: "same", text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: "removed", text: a[i] });
      i++;
    } else {
      out.push({ type: "added", text: b[j] });
      j++;
    }
  }
  while (i < n) out.push({ type: "removed", text: a[i++] });
  while (j < m) out.push({ type: "added", text: b[j++] });
  return out;
}

/**
 * 一次性撤销某次 AI 写入:整篇精确还原到写入前,不留下跨块空壳。
 * 若写入后文档已被用户改动(任何位置),返回 false,不强行覆盖。
 */
export function revertAiWrite(editor: Editor, rec: AiWriteRecord): boolean {
  if (!editor.state.doc.eq(rec.afterDoc)) return false;
  editor.chain().setContent(rec.beforeDoc).focus().scrollIntoView().run();
  return true;
}
