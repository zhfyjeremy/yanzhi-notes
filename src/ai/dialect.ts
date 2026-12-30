/**
 * 砚知 Markdown 方言提示(PRD §10)。
 *
 * 只写模型默认不知道的「非标准语法 + 不支持项」,GFM 基线(标题/列表/表格/任务列表/
 * 代码块)不重复罗列,避免每请求多付无谓 token。放在 system 最前,保持稳定前缀利于
 * 服务商前缀缓存。仅用于「输出会回写 Markdown 正文」的请求;代码/Mermaid/LaTeX/
 * 起标题/双链建议等有专用格式约束的请求不拼接。
 */
export const YANZHI_DIALECT_BRIEF =
  "输出使用砚知 Markdown 方言(GFM 基线)。在 GFM 之外仅额外支持:" +
  "==高亮==、<u>下划线</u>、[[笔记名]](双链只写用户给出的笔记名,不要编造)、" +
  "> [!INFO|SUCCESS|WARNING|CAUTION] 提示块、$行内公式$、$$块级公式$$、" +
  "```mermaid 代码块、<details><summary>摘要</summary>…</details> 折叠块;" +
  "表格不支持单元格合并。不要使用其它扩展语法。";

/** 把方言提示拼在角色规则之前(稳定前缀),不改变原规则文本 */
export function withDialectBrief(rule: string): string {
  return `${YANZHI_DIALECT_BRIEF}\n${rule}`;
}
