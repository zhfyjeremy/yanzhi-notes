import type { Editor } from "@tiptap/core";

/**
 * 右侧 AI 面板的上下文锚定(PRD §7.8 辅助项)。
 * 设计约束:
 * - 上下文始终来自「用户确认过的选区 / 当前段落 / 当前文档」,不自动扫全库
 * - 全文需二次确认(由 UI 层控制),默认偏选区,无选区回落当前段落
 * - 会话只在内存,不落盘、不写入 .md / .yanzhi/
 */

export type AiChatScope = "selection" | "block" | "doc";

export interface AiChatAnchor {
  scope: AiChatScope;
  text: string;
  /** 可回写区间;全文模式为 null(只复制/插入,不默认整篇替换) */
  range: { from: number; to: number } | null;
}

export interface AiChatTurn {
  role: "user" | "assistant";
  text: string;
}

/** 明确围绕正文的写作/内容问答意图,避免把正常追问误判为闲聊 */
const WRITING_INTENT =
  /(润色|改写|扩写|缩写|精简|续写|翻译|纠错|总结|提炼|要点|大纲|语气|标题|表格|待办|列表|解释|分析|说明|排版|格式|错别字|语法|补充|替换|插入|删除|优化|改成|写成|改为|这段|本段|全文|原文|上面|当前段|当前文|更短|更长|更正式|更口语|简洁一点|再短|再长|对吗|合理吗|为什么|建议|含义)/;

/** 寒暄、纯闲聊或与笔记无关的外部信息查询 */
const OFF_TOPIC_PATTERNS = [
  /^(你好|您好|嗨|哈喽|在吗|早上好|晚上好|谢谢|感谢|再见|bye|hi|hello|hey|thanks)[!！。.?？~～\s]*$/i,
  /(讲个?笑话|说个?笑话|讲段子|聊聊天|随便聊聊|陪我聊|聊会儿|讲个故事|猜个谜|脑筋急转弯|来点幽默|写首?诗)/,
  /(今天天气|天气怎么样|明天.*天气|现在几点|今天是几号|新闻|股价|股票|汇率|彩票|世界杯|推荐电影|推荐餐厅|科普一下)/,
  /(你是谁|你叫什么|你是哪个模型|你能做什么|你有哪些功能)/,
];

/** 模型按角色边界拒答时的典型文案 */
const BOUNDARY_REPLY =
  /(只协助处理当前笔记|只处理当前笔记|仅协助处理.*笔记|无法回答与笔记无关|与当前笔记内容无关|不属于笔记写作|请提供需要处理的笔记内容|我只能帮你处理|围绕当前笔记)/;

/** 判定问题是否明显超出笔记写作范围(保守:只拦明确闲聊,不误伤正常追问) */
export function isOffTopicQuestion(question: string): boolean {
  const q = question.trim();
  if (!q || WRITING_INTENT.test(q)) return false;
  return OFF_TOPIC_PATTERNS.some((p) => p.test(q));
}

/** 判定回复是否为角色边界说明,此类回复不应提供插入/替换正文按钮 */
export function isBoundaryReply(text: string): boolean {
  const t = text.trim();
  return t.length > 0 && t.length < 300 && BOUNDARY_REPLY.test(t);
}

/** 聊天消息本地时间(HH:mm) */
export function formatChatTime(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/**
 * 按当前锚定内容本地推荐 3 条快捷提问(纯规则、零联网、零额外请求)。
 * 不调模型生成建议,以遵守 PRD §7.8「仅在用户点击生成时发送确认过的上下文」。
 */
const DEFAULT_QUICK_PROMPTS = ["润色这段", "提炼要点", "换个更正式的语气"];

export function suggestQuickPrompts(anchor: AiChatAnchor): string[] {
  // 当前选区为空时暂不展示动作,避免与引导文案抢注意力
  if (anchor.scope === "selection" && !anchor.text) return [];
  // 全文模式给文档级动作,避免按钮文案仍像「润色这段」而让人误以为只处理段落
  if (anchor.scope === "doc") {
    return ["总结整篇", "提炼全文要点", "生成大纲"];
  }
  const text = anchor.text.trim();
  if (!text) return DEFAULT_QUICK_PROMPTS;

  if (/```|`[^`]+`|(?:^|\n)\s*(?:function|const|let|def|class|import|from|public|private|SELECT|CREATE TABLE)\b|=>/m.test(text)) {
    return ["解释这段代码", "为代码添加注释", "优化代码可读性"];
  }
  const tableLines = text.split("\n").filter((l) => /\|/.test(l));
  if (tableLines.length >= 2 && /^\s*\|?[\s:|-]+\|/m.test(text)) {
    return ["提炼表格要点", "改成列表", "总结数据结论"];
  }
  if (/^\s*[-*+]\s*\[[ xX]\]/m.test(text)) {
    return ["提取待办", "整理未完成项", "按优先级排序"];
  }
  if (/^\s*(?:[-*+]\s+\S|\d+[.)]\s+\S)/m.test(text)) {
    return ["整理为要点", "合并重复项", "改成更正式的语气"];
  }
  const letters = (text.match(/[A-Za-z]/g) ?? []).length;
  const nonSpace = (text.replace(/\s/g, "") || "1").length;
  if (text.length >= 20 && letters / nonSpace > 0.6) {
    return ["翻译成中文", "润色英文表达", "提炼要点"];
  }
  // 无句中标点的短短语/标题才算标题;带逗句号的短文仍按普通段落处理
  if (text.length <= 30 && !text.includes("\n") && !/[。！？；，,.;!?]/.test(text)) {
    return ["扩写这段", "润色标题", "补充要点"];
  }
  if (text.length > 300) {
    return ["提炼要点", "总结为三句话", "精简这段"];
  }
  return DEFAULT_QUICK_PROMPTS;
}

/** 与 AI 起标题一致:单次最多发送 12,000 个 Unicode 字符 */
export const AI_CHAT_MAX_CONTEXT = 12000;
/** 拼进请求的历史轮数(Q+A 各算一条) */
export const AI_CHAT_MAX_HISTORY_TURNS = 4;
export const AI_CHAT_MAX_TURN_CHARS = 1500;

export const AI_CHAT_SCOPE_LABEL: Record<AiChatScope, string> = {
  selection: "当前选区",
  block: "当前段落",
  doc: "当前文档",
};

/** 解析当前锚点;scope 与当前选区不匹配时自动回落到可用范围 */
export function resolveChatAnchor(editor: Editor, scope: AiChatScope): AiChatAnchor {
  const { selection, doc } = editor.state;
  if (scope === "selection" && !selection.empty) {
    return {
      scope: "selection",
      text: doc.textBetween(selection.from, selection.to, "\n").slice(0, AI_CHAT_MAX_CONTEXT),
      range: { from: selection.from, to: selection.to },
    };
  }
  if (scope === "doc") {
    return {
      scope: "doc",
      text: doc.textBetween(0, doc.content.size, "\n").slice(0, AI_CHAT_MAX_CONTEXT),
      range: null,
    };
  }
  // 光标所在顶层块(heading / paragraph / codeBlock 等)
  const $from = selection.$from;
  let depth = Math.max(1, $from.depth);
  while (depth > 1 && !$from.node(depth).isBlock) depth -= 1;
  const from = $from.before(depth);
  const to = from + $from.node(depth).nodeSize;
  return {
    scope: "block",
    text: doc.textBetween(from, to, "\n").slice(0, AI_CHAT_MAX_CONTEXT),
    range: { from, to },
  };
}

/**
 * 把锁定上下文 + 最近几轮对话 + 本次问题拼成单轮请求。
 * 现有 ai_chat 管道是 system + user,这里在客户端按对话记录重组,不改 Rust 协议。
 */
export function buildChatPrompt(
  anchor: AiChatAnchor,
  turns: AiChatTurn[],
  question: string,
): { system: string; user: string } {
  const scopeLabel = AI_CHAT_SCOPE_LABEL[anchor.scope];
  const system =
    "你是砚知笔记内的写作助手,只协助处理用户提供的笔记上下文:" +
    "润色、改写、续写、扩写、缩写、改语气、翻译、解释、纠错、总结为要点与相关问答。" +
    "用中文简洁作答,直接给出可回写到 Markdown 的内容,不要寒暄或解释你做了什么。" +
    "回答请基于用户提供的上下文与此前对话;若上下文不足,直接说明。" +
    "若问题与当前笔记内容无关(如闲聊、寒暄、天气、通用知识),不要展开回答," +
    "只用一句话说明「我只协助处理当前笔记内容」,并给出 1~2 个围绕当前上下文可执行的写作建议。";
  const recent = turns.slice(-AI_CHAT_MAX_HISTORY_TURNS * 2);
  const history = recent
    .map(
      (t) =>
        `${t.role === "user" ? "用户" : "助手"}：${t.text.slice(0, AI_CHAT_MAX_TURN_CHARS)}`,
    )
    .join("\n\n");
  const user = [
    `【${scopeLabel}】\n${anchor.text || "（空）"}`,
    history ? `【此前对话】\n${history}` : "",
    `【本次问题】\n${question.trim()}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  return { system, user };
}
