import type { Editor } from "@tiptap/core";
import {
  charCount,
  clipHeadTail,
  estimateTokens,
  sampleContextText,
} from "./context-budget";
import { withDialectBrief } from "./dialect";

/**
 * 右侧 AI 面板的上下文锚定(PRD §7.8 辅助项)。
 * 设计约束:
 * - 上下文始终来自「用户确认过的选区 / 当前段落 / 当前文档」,不自动扫全库
 * - 全文直接发送(发送前明示范围与 token 量级、可预览),默认偏选区,无选区回落当前段落
 * - 会话只在内存,不落盘、不写入 .md / .yanzhi/
 */

export type AiChatScope = "selection" | "block" | "doc";

export interface AiChatAnchor {
  scope: AiChatScope;
  text: string;
  /** 可回写区间;全文模式为 null(只复制/插入,不默认整篇替换) */
  range: { from: number; to: number } | null;
  /** 超长时是否做了节选;原文总字数/总 token 数供 UI 如实披露 */
  truncated?: boolean;
  totalChars?: number;
  /** 实际发送文本的粗略 token 估算 */
  tokens?: number;
  /** 原文的粗略 token 估算(与 tokens 不同表示发生节选) */
  totalTokens?: number;
}

export interface AiChatTurn {
  role: "user" | "assistant";
  text: string;
  /** 该助手回复已写入正文:上下文里可命中,历史中只留占位,不重复发送整篇 */
  applied?: boolean;
}

/** 明确围绕正文的写作/内容问答意图,避免把正常追问误判为闲聊 */
const WRITING_INTENT =
  /(润色|改写|扩写|缩写|精简|续写|翻译|纠错|总结|提炼|要点|大纲|语气|标题|表格|待办|列表|解释|分析|说明|排版|格式|错别字|语法|补充|替换|插入|删除|优化|改成|写成|改为|起草|撰写|写一份|写一篇|帮我写|这段|本段|全文|原文|上面|当前段|当前文|更短|更长|更正式|更口语|简洁一点|再短|再长|对吗|合理吗|为什么|建议|含义)/;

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

/**
 * 明确闲聊时本地直接返回边界说明(不发任何模型请求,零 token、即时可见)。
 * 文案尽量与模型拒答口径一致,并给出围绕当前上下文的可执行建议。
 */
export function localBoundaryReply(anchor: AiChatAnchor): string {
  const tips = suggestQuickPrompts(anchor).slice(0, 2);
  const base = "我只协助处理当前笔记内容。";
  if (!tips.length) return `${base}可以直接让我润色、改写、总结或基于当前内容提问。`;
  return `${base}可以试试：${tips.map((t) => `「${t}」`).join("、")}。`;
}

/** 判定回复是否为角色边界说明,此类回复不应提供插入/替换正文按钮 */
export function isBoundaryReply(text: string): boolean {
  const t = text.trim();
  return t.length > 0 && t.length < 300 && BOUNDARY_REPLY.test(t);
}

/**
 * 剥掉模型给整篇草稿套的 ```md / ```markdown 围栏,避免插入正文后变成单个代码块。
 * 只处理整篇包裹且标注 md/markdown 的情形,保留真正以代码块形式返回的回答。
 */
export function unwrapMarkdownDocumentFence(text: string): string {
  const t = text.trim();
  const m = t.match(/^```(?:md|markdown)[ \t]*\n([\s\S]*?)\n?```$/i);
  return m ? m[1].trim() : t;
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
/** 空白文档:用户往往想让 AI 直接起草,给起草类动作而非段落改写 */
const DRAFT_QUICK_PROMPTS = ["起草一份写作提纲", "写一份项目周报", "生成会议纪要模板"];

export function suggestQuickPrompts(anchor: AiChatAnchor): string[] {
  // 当前选区为空时暂不展示动作,避免与引导文案抢注意力
  if (anchor.scope === "selection" && !anchor.text) return [];
  const text = anchor.text.trim();
  // 空白文档/空段落允许起草,快捷动作切到起草类
  if (!text) return DRAFT_QUICK_PROMPTS;
  // 全文模式给文档级动作,避免按钮文案仍像「润色这段」而让人误以为只处理段落
  if (anchor.scope === "doc") {
    return ["总结整篇", "提炼全文要点", "生成大纲"];
  }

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

/**
 * 上下文预算一律以 tokens 计(不硬限字数):中文 1 字≈1 token,英文 1 词≈1.3 token,
 * 所以同样预算下英文可容纳数倍字符数。
 *
 * 预算按「会话上下文窗口」分配(设置里可选 32k / 64k / 128k / 256k,与模型上下文对齐):
 * - 先扣掉输出预留(max_tokens)与 system/提问开销
 * - 当前正文/选区优先,最多占可用预算的 60%;短正文只按实际长度占用,余量全给历史
 * - 历史对话从最新一轮往前滑动保留,占满剩余预算,超出的旧轮整体丢弃
 * - 正文超长时「保留首尾 + 中段均匀节选」,并如实提示
 */
/** 滑动历史最多回溯的轮数(实际保留量由 token 预算决定,一问一答算一轮) */
export const AI_CHAT_MAX_HISTORY_TURNS = 200;
/** 较早轮次单条消息 token 上限,防止一条长回复吃光整个历史预算 */
export const AI_CHAT_TURN_TOKENS = 4000;
/** 最近一条助手回复单独放宽,保证「再短一点/更正式」类多轮改写不丢内容 */
export const AI_CHAT_LATEST_REPLY_TOKENS = 8000;
/** 默认上下文窗口总量(与 settings.aiContextTokens 默认值一致) */
export const AI_CHAT_DEFAULT_CONTEXT_TOKENS = 128000;
/** 输出与 system / 本次提问的预留 token */
const AI_CHAT_OUTPUT_RESERVE_TOKENS = 2048;
const AI_CHAT_PROMPT_OVERHEAD_TOKENS = 800;
/** 当前正文/选区最多可占可用预算的比例;剩余全部留给滑动历史 */
const AI_CHAT_ANCHOR_SHARE = 0.6;
/** 预算下限保护:窗口再小也给正文留一点空间 */
const AI_CHAT_MIN_ANCHOR_TOKENS = 1000;

export interface ChatContextBudget {
  /** 上下文窗口总量(tokens) */
  totalTokens: number;
  /** 正文/选区上下文 token 预算上限 */
  anchorTokens: number;
  /** 历史对话 token 预算(按实际正文占用动态计算) */
  historyTokens: number;
}

/**
 * 按上下文窗口总量推导正文上限与历史预算。
 * 传入 anchorTokensUsed 时按当前正文的实际 token 数把余量全给历史;
 * 不传则按正文占满上限估算,得到保守的历史预算。
 * 例:128k 窗口、max_tokens 2048 → 可用约 125k,正文上限约 75k,短正文时历史可达约 123k。
 */
export function chatContextBudget(
  totalTokens: number,
  maxOutputTokens = AI_CHAT_OUTPUT_RESERVE_TOKENS,
  anchorTokensUsed?: number,
): ChatContextBudget {
  const total = Math.max(8000, Math.round(Number.isFinite(totalTokens) ? totalTokens : AI_CHAT_DEFAULT_CONTEXT_TOKENS));
  const output = Math.max(
    0,
    Math.min(Number.isFinite(maxOutputTokens) ? Math.round(maxOutputTokens) : AI_CHAT_OUTPUT_RESERVE_TOKENS, Math.floor(total * 0.5)),
  );
  // max_tokens = 0 表示不传,仍按默认输出预留,避免正文把窗口占满
  const outputReserve = output > 0 ? output : AI_CHAT_OUTPUT_RESERVE_TOKENS;
  const usable = Math.max(4000, total - outputReserve - AI_CHAT_PROMPT_OVERHEAD_TOKENS);
  const anchorTokens = Math.max(AI_CHAT_MIN_ANCHOR_TOKENS, Math.floor(usable * AI_CHAT_ANCHOR_SHARE));
  const used = Math.max(0, Math.min(anchorTokens, Math.floor(anchorTokensUsed ?? anchorTokens)));
  const historyTokens = Math.max(0, usable - used);
  return { totalTokens: total, anchorTokens, historyTokens };
}

export const AI_CHAT_SCOPE_LABEL: Record<AiChatScope, string> = {
  selection: "当前选区",
  block: "当前段落",
  doc: "当前文档",
};

function anchorFrom(
  scope: AiChatScope,
  raw: string,
  range: { from: number; to: number } | null,
  tokenBudget: number,
): AiChatAnchor {
  const sampled = sampleContextText(raw, tokenBudget);
  return {
    scope,
    text: sampled.text,
    range,
    truncated: sampled.truncated,
    totalChars: sampled.totalChars,
    tokens: sampled.tokens,
    totalTokens: sampled.totalTokens,
  };
}

/** 解析当前锚点;scope 与当前选区不匹配时自动回落到可用范围 */
export function resolveChatAnchor(
  editor: Editor,
  scope: AiChatScope,
  tokenBudget = chatContextBudget(AI_CHAT_DEFAULT_CONTEXT_TOKENS).anchorTokens,
): AiChatAnchor {
  const { selection, doc } = editor.state;
  if (scope === "selection" && !selection.empty) {
    return anchorFrom(
      "selection",
      doc.textBetween(selection.from, selection.to, "\n"),
      { from: selection.from, to: selection.to },
      tokenBudget,
    );
  }
  if (scope === "doc") {
    return anchorFrom("doc", doc.textBetween(0, doc.content.size, "\n"), null, tokenBudget);
  }
  // 光标所在顶层块(heading / paragraph / codeBlock 等)
  const $from = selection.$from;
  let depth = Math.max(1, $from.depth);
  while (depth > 1 && !$from.node(depth).isBlock) depth -= 1;
  const from = $from.before(depth);
  const to = from + $from.node(depth).nodeSize;
  return anchorFrom("block", doc.textBetween(from, to, "\n"), { from, to }, tokenBudget);
}

export interface ChatHistoryResult {
  text: string;
  chars: number;
  /** 历史文本的粗略 token 估算 */
  tokens: number;
  /** 实际拼入的消息条数 */
  count: number;
}

/**
 * 把最近对话压成带 token 预算的历史文本(在窗口内滑动保留):
 * - 从最新一条往前累加,超出总预算时只丢最旧的整条,不硬限轮数、不设 8k 小上限
 * - 最近一条助手回复上限放宽到 8k tokens,旧轮 4k,避免单条超长回复吃光历史预算
 * - 已写入正文的回复用一句占位替代整篇草稿,避免与当前正文重复
 */
export function buildChatHistory(
  turns: AiChatTurn[],
  currentContext = "",
  historyBudget = chatContextBudget(AI_CHAT_DEFAULT_CONTEXT_TOKENS).historyTokens,
): ChatHistoryResult {
  const recent = turns.slice(-AI_CHAT_MAX_HISTORY_TURNS * 2);
  let latestAssistant = -1;
  for (let i = recent.length - 1; i >= 0; i--) {
    if (recent[i].role === "assistant") {
      latestAssistant = i;
      break;
    }
  }
  let budget = Math.max(0, Math.floor(historyBudget));
  const kept: string[] = [];
  let chars = 0;
  let tokens = 0;
  for (let i = recent.length - 1; i >= 0; i--) {
    const t = recent[i];
    const label = t.role === "user" ? "用户" : "助手";
    // 仅当写入后的内容确实已在当前上下文里可见时才折叠为占位;否则保留原文,
    // 不牺牲「把刚才那段再改短」这类追问能力。
    const probe = t.text.trim().slice(0, 120);
    const alreadyInContext =
      t.role === "assistant" &&
      Boolean(t.applied) &&
      probe.length > 0 &&
      Boolean(currentContext) &&
      currentContext.includes(probe);
    const rawBody = alreadyInContext ? "（此回复已写入正文，内容见当前上下文）" : t.text;
    const cap = i === latestAssistant ? AI_CHAT_LATEST_REPLY_TOKENS : AI_CHAT_TURN_TOKENS;
    const sepTokens = kept.length ? estimateTokens("\n\n") : 0;
    const prefix = `${label}：`;
    const prefixTokens = estimateTokens(prefix);
    const bodyBudget = Math.max(1, Math.min(cap, budget - sepTokens - prefixTokens));
    const body = clipHeadTail(rawBody, bodyBudget);
    const rendered = `${prefix}${body}`;
    const cost = estimateTokens(rendered) + sepTokens;
    if (cost > budget && kept.length > 0) break;
    if (cost > budget) continue;
    kept.unshift(rendered);
    budget -= cost;
    tokens += cost;
    chars += charCount(rendered);
  }
  return { text: kept.join("\n\n"), chars, tokens, count: kept.length };
}

export interface ChatPromptStats {
  /** 本次正文上下文字数(按实际发送文本) */
  anchorChars: number;
  /** 本次正文上下文 token 估算(按实际发送文本) */
  anchorTokens: number;
  /** 原文总字数(与 anchorChars 不同表示发生节选) */
  anchorTotalChars: number;
  /** 原文总 token 估算(与 anchorTokens 不同表示发生节选) */
  anchorTotalTokens: number;
  truncated: boolean;
  /** 历史上下文字数(含角色前缀) */
  historyChars: number;
  /** 历史上下文 token 估算 */
  historyTokens: number;
  /** 拼入的历史消息条数 */
  historyTurns: number;
  /** 整条请求(system + user)的粗略 token 估算 */
  approxTokens: number;
}

export interface ChatPrompt {
  system: string;
  user: string;
  stats: ChatPromptStats;
}

/**
 * 把锁定上下文 + 最近几轮对话 + 本次问题拼成单轮请求。
 * 现有 ai_chat 管道是 system + user,这里在客户端按对话记录重组,不改协议。
 * system 里稳定前缀(方言提示 + 角色)在前,动态上下文在后,利于服务商前缀缓存。
 */
export function buildChatPrompt(
  anchor: AiChatAnchor,
  turns: AiChatTurn[],
  question: string,
  historyBudget = chatContextBudget(
    AI_CHAT_DEFAULT_CONTEXT_TOKENS,
    AI_CHAT_OUTPUT_RESERVE_TOKENS,
    estimateTokens(anchor.text),
  ).historyTokens,
): ChatPrompt {
  const scopeLabel = AI_CHAT_SCOPE_LABEL[anchor.scope];
  const isEmpty = !anchor.text.trim();
  const roleRule =
    "你是砚知笔记内的写作助手,只协助处理用户提供的笔记上下文:" +
    "润色、改写、续写、扩写、缩写、改语气、翻译、解释、纠错、总结为要点与相关问答。" +
    "用与用户提问相同的语言简洁作答,直接给出可回写到 Markdown 的内容,不要寒暄或解释你做了什么," +
    "也不要用代码块包裹整篇回复(除非输出本身就是代码)。" +
    (isEmpty
      ? "当前上下文为空,当用户要求起草、撰写或生成文档/段落内容时,直接输出可回写到 Markdown 的完整草稿;" +
        "若问题与写作起草无关(如闲聊、寒暄、天气、通用知识),不要展开回答," +
        "只用一句话说明「我只协助处理当前笔记内容」,并给出 1~2 个可执行的写作建议。"
      : "回答请基于用户提供的上下文与此前对话;若上下文不足,直接说明。" +
        "若问题与当前笔记内容无关(如闲聊、寒暄、天气、通用知识),不要展开回答," +
        "只用一句话说明「我只协助处理当前笔记内容」,并给出 1~2 个围绕当前上下文可执行的写作建议。");
  const system = withDialectBrief(roleRule);
  const history = buildChatHistory(turns, anchor.text, historyBudget);
  const user = [
    `【${scopeLabel}】\n${anchor.text || "（暂无正文）"}`,
    history.text ? `【此前对话】\n${history.text}` : "",
    `【本次问题】\n${question.trim()}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  return {
    system,
    user,
    stats: {
      anchorChars: charCount(anchor.text),
      anchorTokens: estimateTokens(anchor.text),
      anchorTotalChars: anchor.totalChars ?? charCount(anchor.text),
      anchorTotalTokens: anchor.totalTokens ?? estimateTokens(anchor.text),
      truncated: Boolean(anchor.truncated),
      historyChars: history.chars,
      historyTokens: history.tokens,
      historyTurns: history.count,
      approxTokens: estimateTokens(system) + estimateTokens(user),
    },
  };
}

/** 把会话复制为 Markdown 文本 */
export function buildConversationTranscript(
  messages: { role: "user" | "assistant"; text: string; error?: boolean }[],
): string {
  const lines: string[] = ["# AI 对话", ""];
  for (const m of messages) {
    const who = m.role === "user" ? "用户" : "助手";
    if (m.error) {
      lines.push(`**${who}（失败）**：${m.text}`, "");
      continue;
    }
    lines.push(`**${who}**：`, "", m.text, "");
  }
  return `${lines.join("\n").trim()}\n`;
}
