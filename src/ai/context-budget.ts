/**
 * AI 上下文预算工具:一律以 token 预算(而不是字数)做节选、首尾保留压缩与估算。
 * 中文 1 字 ≈ 1 token,英文 1 词 ≈ 1.3 token(长串字母/代码按 4 字符 ≈ 1 token 兜底),
 * 因此同样 128k tokens 预算下,中文约 12 万字、英文可容纳多倍字符数——不再硬限字数。
 * 原则:不靠盲目砍内容省 token,只在超预算时做「保留开头/结尾 + 均匀抽样中段」
 * 的有损压缩,并如实告知截取信息。
 */

/** 按 Unicode 字符(码点)计数,避免 emoji 等代理对被算成 2 */
export function charCount(text: string): number {
  return Array.from(text).length;
}

/**
 * 粗略 token 估算(用于预算与界面披露量级):
 * 中文(含全角标点)按 1 字 ≈ 1 token;英文/数字按词计,每词 ≈ 1.3 token,
 * 但超长连写(编码串、长单词)按 4 字符 ≈ 1 token 计,避免被当成一个词严重低估。
 */
export function estimateTokens(text: string): number {
  // 以 1/20 token 为整数单位累加,避免 1.3 这类小数累加后浮点误差把 26 变 27
  let units = 0;
  let wordLen = 0;
  const flushWord = () => {
    if (wordLen > 0) {
      units += Math.max(26, wordLen * 5); // 1 词 ≈ 1.3 token;超长连写 4 字符 ≈ 1 token
      wordLen = 0;
    }
  };
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0x2e80) {
      flushWord();
      units += 20;
    } else if (
      (code >= 0x30 && code <= 0x39) ||
      (code >= 0x41 && code <= 0x5a) ||
      (code >= 0x61 && code <= 0x7a)
    ) {
      wordLen += 1;
    } else {
      flushWord();
    }
  }
  flushWord();
  return Math.ceil(units / 20);
}

/** 界面展示用 token 量级:1000 以上折成 k(如 12000 → "12k",12300 → "12.3k"),百万级折成 M */
export function formatTokenCount(tokens: number): string {
  const n = Math.max(0, Math.round(tokens));
  if (n < 1000) return `${n}`;
  if (n >= 1000000) {
    const m = n / 1000000;
    return `${Math.round(m * 10) / 10}M`;
  }
  const k = n / 1000;
  return `${k >= 100 ? Math.round(k) : Math.round(k * 10) / 10}k`;
}

const SAMPLE_MARK = "\n…（此处节选省略）…\n";
const HEAD_TAIL_SEP = "\n…\n";

/** 按行边界收尾,找不到换行就硬切 */
function cutEndAtLine(text: string, maxChars: number): string {
  if (maxChars <= 0) return "";
  const chars = Array.from(text);
  if (chars.length <= maxChars) return text;
  const candidate = chars.slice(0, maxChars).join("");
  const nl = candidate.lastIndexOf("\n");
  if (nl > Math.floor(candidate.length * 0.5)) return candidate.slice(0, nl);
  return candidate;
}

/** 按行边界开头,找不到换行就硬切 */
function cutStartAtLine(text: string, maxChars: number): string {
  if (maxChars <= 0) return "";
  const chars = Array.from(text);
  if (chars.length <= maxChars) return text;
  const candidate = chars.slice(chars.length - maxChars).join("");
  const nl = candidate.indexOf("\n");
  if (nl >= 0 && nl < Math.floor(candidate.length * 0.5)) return candidate.slice(nl + 1);
  return candidate;
}

/**
 * 把 token 预算换算成字符预算后执行构造器,循环校验直到估算 token 不越预算。
 * 原文按平均 token 密度折算字符数:中文密度 ~1,英文 ~0.26,所以英文能吃进更多字。
 */
function fitTokenBudget(
  raw: string,
  tokenBudget: number,
  produce: (charBudget: number) => string,
): { text: string; chars: number; tokens: number } {
  const budget = Math.max(0, Math.floor(tokenBudget));
  if (budget <= 0) return { text: "", chars: 0, tokens: 0 };
  const totalChars = charCount(raw);
  const totalTokens = estimateTokens(raw);
  if (totalTokens <= budget) return { text: raw, chars: totalChars, tokens: totalTokens };
  let charBudget = Math.max(1, Math.floor((budget * totalChars) / totalTokens));
  let best = { text: "", chars: 0, tokens: Number.POSITIVE_INFINITY };
  for (let i = 0; i < 6; i++) {
    const text = produce(charBudget);
    const tokens = estimateTokens(text);
    if (tokens <= budget) return { text, chars: charCount(text), tokens };
    if (tokens < best.tokens) best = { text, chars: charCount(text), tokens };
    const next = Math.min(charBudget - 1, Math.floor((charBudget * budget) / tokens));
    if (next < 1) break;
    charBudget = next;
  }
  return best;
}

export interface SampledContext {
  /** 实际发送的文本(可能带节选标记) */
  text: string;
  /** 实际发送字数(Unicode 字符) */
  chars: number;
  /** 原文总字数 */
  totalChars: number;
  /** 实际发送的粗略 token 估算 */
  tokens: number;
  /** 原文粗略 token 估算 */
  totalTokens: number;
  /** 是否发生节选 */
  truncated: boolean;
}

/** 按字符预算做「保留头尾 + 中段均匀抽样」节选(内部实现,外部请按 token 预算调用) */
function sampleByCharBudget(raw: string, charBudget: number): { text: string; chars: number } {
  const chars = Array.from(raw);
  const budget = Math.max(0, Math.floor(charBudget));
  if (budget <= 0) return { text: "", chars: 0 };
  if (chars.length <= budget) return { text: raw, chars: chars.length };
  const markLen = charCount(SAMPLE_MARK);
  // 文本越大,中段抽样点越多(1 或 2 个中段)
  const windows = chars.length > budget * 2.2 ? 2 : 1;
  const markers = windows + 1;
  const contentBudget = budget - markers * markLen;
  // 预算连节选标记都放不下(极小上限):退化为截取原文开头,保证绝不越过预算
  if (contentBudget < 24) {
    const head = chars.slice(0, budget).join("");
    return { text: head, chars: budget };
  }
  const headLen = Math.max(10, Math.floor(contentBudget * 0.45));
  const tailLen = Math.max(10, Math.floor(contentBudget * 0.3));
  const midTotal = Math.max(0, contentBudget - headLen - tailLen);
  const midLen = windows > 0 ? Math.floor(midTotal / windows) : 0;

  const head = cutEndAtLine(raw, headLen);
  const tail = cutStartAtLine(raw, tailLen);

  const headChars = charCount(head);
  const tailChars = charCount(tail);
  const middleStart = headChars;
  const middleEnd = Math.max(middleStart, chars.length - tailChars);
  const middleSize = middleEnd - middleStart;

  const pieces: string[] = [head];
  if (middleSize > midLen * windows && midLen > 0) {
    const span = middleSize / windows;
    for (let i = 0; i < windows; i++) {
      // 采样点避开首尾,落在每个等分段的中间
      const center = middleStart + Math.floor(span * i + span / 2);
      const start = Math.max(middleStart, center - Math.floor(midLen / 2));
      let chunk = chars.slice(start, start + midLen).join("");
      // 中段片段也尽量以换行开头,减少半句话切入
      const nl = chunk.indexOf("\n");
      if (nl >= 0 && nl < Math.floor(chunk.length * 0.4)) chunk = chunk.slice(nl + 1);
      if (chunk.trim()) pieces.push(chunk);
    }
  } else if (middleSize > 0 && midLen > 0) {
    pieces.push(chars.slice(middleStart, middleStart + midLen).join(""));
  }
  pieces.push(tail);

  const text = pieces.filter((p) => p.trim().length > 0).join(SAMPLE_MARK);
  return { text, chars: charCount(text) };
}

/**
 * 超长上下文节选(按 token 预算):不超过 tokenBudget 估算 tokens。
 * 未超预算原样返回(不限字数);超限时保留开头、结尾,并把余下预算均匀抽成中段片段,
 * 尽量落在完整行上,让长文总结仍能看到中间内容而不是只剩开头。
 */
export function sampleContextText(raw: string, tokenBudget: number): SampledContext {
  const totalChars = charCount(raw);
  const totalTokens = estimateTokens(raw);
  if (totalTokens <= tokenBudget) {
    return { text: raw, chars: totalChars, totalChars, tokens: totalTokens, totalTokens, truncated: false };
  }
  const fitted = fitTokenBudget(raw, tokenBudget, (charBudget) => sampleByCharBudget(raw, charBudget).text);
  return {
    text: fitted.text,
    chars: fitted.chars,
    totalChars,
    tokens: fitted.tokens,
    totalTokens,
    truncated: true,
  };
}

/** 按字符预算做首尾压缩 */
function clipByCharBudget(text: string, charBudget: number): string {
  const chars = Array.from(text);
  const budget = Math.max(0, Math.floor(charBudget));
  if (chars.length <= budget) return text;
  const sepLen = charCount(HEAD_TAIL_SEP);
  const inner = budget - sepLen;
  if (inner < 2) return chars.slice(0, budget).join("");
  const headLen = Math.max(1, Math.floor(inner * 0.7));
  const tailLen = Math.max(1, inner - headLen);
  const head = cutEndAtLine(text, headLen);
  const tail = cutStartAtLine(text, tailLen);
  return `${head}${HEAD_TAIL_SEP}${tail}`;
}

/** 首尾压缩:按 token 预算保留前 70% 与后 30%,用于单条超长对话消息(如长草稿) */
export function clipHeadTail(text: string, maxTokens: number): string {
  const budget = Math.max(0, Math.floor(maxTokens));
  if (budget <= 0) return "";
  if (estimateTokens(text) <= budget) return text;
  return fitTokenBudget(text, budget, (charBudget) => clipByCharBudget(text, charBudget)).text;
}
