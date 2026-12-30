import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { baseExtensions } from "../../editor/extensions";
import { mdToHtml } from "../../editor/markdown/md-instance";
import {
  AI_CHAT_DEFAULT_CONTEXT_TOKENS,
  buildChatPrompt,
  chatContextBudget,
  formatChatTime,
  isBoundaryReply,
  isOffTopicQuestion,
  resolveChatAnchor,
  suggestQuickPrompts,
  unwrapMarkdownDocumentFence,
  type AiChatTurn,
} from "../chat-context";

function makeEditor(md: string): Editor {
  return new Editor({ extensions: baseExtensions, content: mdToHtml(md) });
}

describe("resolveChatAnchor", () => {
  it("有选区时锚定选区文本与区间", () => {
    const editor = makeEditor("第一段内容\n\n第二段内容");
    const from = 1;
    const to = 4;
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to)),
    );
    const anchor = resolveChatAnchor(editor, "selection");
    expect(anchor.scope).toBe("selection");
    expect(anchor.text).toBe("第一段");
    expect(anchor.range).toEqual({ from, to });
  });

  it("无选区时回落到当前段落", () => {
    const editor = makeEditor("甲段落\n\n乙段落");
    const para2Pos = editor.state.doc.child(1).content.size + 3;
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, para2Pos)),
    );
    const anchor = resolveChatAnchor(editor, "selection");
    expect(anchor.scope).toBe("block");
    expect(anchor.text).toBe("乙段落");
    expect(anchor.range).not.toBeNull();
    if (anchor.range) {
      expect(editor.state.doc.textBetween(anchor.range.from, anchor.range.to, "\n")).toBe(
        "乙段落",
      );
    }
  });

  it("全文模式不提供回写区间并按上下文窗口预算节选", () => {
    const budget = chatContextBudget(AI_CHAT_DEFAULT_CONTEXT_TOKENS);
    const long = "字".repeat(budget.anchorTokens + 500);
    const editor = makeEditor(long);
    const anchor = resolveChatAnchor(editor, "doc", budget.anchorTokens);
    expect(anchor.scope).toBe("doc");
    expect(anchor.range).toBeNull();
    expect(anchor.text.length).toBe(budget.anchorTokens);
    expect(anchor.truncated).toBe(true);
    expect(anchor.tokens).toBeLessThanOrEqual(budget.anchorTokens);
    expect(anchor.totalTokens).toBe(budget.anchorTokens + 500);
  });

  it("全文不按字数硬限:英文长文在 token 预算内整篇发送", () => {
    const budget = chatContextBudget(AI_CHAT_DEFAULT_CONTEXT_TOKENS);
    const en = Array.from({ length: 2000 }, (_, i) => `word${i}`).join(" ");
    const editor = makeEditor(en);
    const anchor = resolveChatAnchor(editor, "doc");
    expect(anchor.scope).toBe("doc");
    expect(anchor.truncated).toBe(false);
    expect(anchor.text).toBe(en);
    expect(anchor.totalTokens).toBeGreaterThan(1500);
    expect(anchor.tokens).toBeLessThanOrEqual(budget.anchorTokens);
  });
});

describe("chatContextBudget", () => {
  it("按上下文窗口总量分配正文上限与历史预算,合计不越过窗口", () => {
    for (const total of [32000, 64000, 128000, 256000, 512000, 1000000]) {
      const b = chatContextBudget(total, 2048);
      expect(b.totalTokens).toBe(total);
      expect(b.anchorTokens + b.historyTokens).toBeLessThanOrEqual(total - 2048);
      expect(b.anchorTokens).toBeCloseTo((total - 2048 - 800) * 0.6, 0);
      // 正文占满上限时,历史仍能拿到约 40% 的可用预算
      expect(b.historyTokens).toBeGreaterThan(total * 0.35);
    }
    // 窗口越大,正文可携带的预算越大
    expect(chatContextBudget(256000, 2048).anchorTokens).toBeGreaterThan(
      chatContextBudget(64000, 2048).anchorTokens * 3,
    );
  });

  it("短正文把剩余窗口全留给历史,长文档则压缩历史预算", () => {
    const full = chatContextBudget(128000, 2048);
    const usable = full.anchorTokens + full.historyTokens;
    const short = chatContextBudget(128000, 2048, 2000);
    expect(short.historyTokens).toBe(usable - 2000);
    expect(short.historyTokens).toBeGreaterThan(120000);
    const long = chatContextBudget(128000, 2048, full.anchorTokens);
    expect(long.historyTokens).toBe(full.historyTokens);
  });

  it("输出上限越大正文预算越小;非法/过小窗口回退到保护值", () => {
    expect(chatContextBudget(64000, 16000).anchorTokens).toBeLessThan(
      chatContextBudget(64000, 2048).anchorTokens,
    );
    expect(chatContextBudget(Number.NaN).totalTokens).toBe(AI_CHAT_DEFAULT_CONTEXT_TOKENS);
    expect(chatContextBudget(100).totalTokens).toBe(8000);
  });

  it("256k 窗口下 15 万字正文可整篇发送", () => {
    const budget = chatContextBudget(256000, 2048);
    const editor = makeEditor("字".repeat(150000));
    const anchor = resolveChatAnchor(editor, "doc", budget.anchorTokens);
    expect(anchor.truncated).toBe(false);
    expect(anchor.text.length).toBe(150000);
  });
});

describe("buildChatPrompt", () => {
  it("拼入锁定上下文、近期对话与本次问题", () => {
    const anchor = { scope: "selection" as const, text: "原文片段", range: { from: 1, to: 5 } };
    const turns: AiChatTurn[] = [
      { role: "user", text: "润色" },
      { role: "assistant", text: "润色结果" },
      { role: "user", text: "再短一点" },
    ];
    const p = buildChatPrompt(anchor, turns, "更正式");
    expect(p.system).toContain("写作助手");
    expect(p.system).toContain("我只协助处理当前笔记内容");
    expect(p.user).toContain("【当前选区】\n原文片段");
    expect(p.user).toContain("用户：润色");
    expect(p.user).toContain("助手：润色结果");
    expect(p.user).toContain("【本次问题】\n更正式");
  });

  it("历史在窗口内滑动保留:超出预算时丢弃最旧轮次,保留最新轮次", () => {
    const anchor = { scope: "block" as const, text: "段落", range: null };
    const turns: AiChatTurn[] = Array.from({ length: 80 }, (_, i) => ({
      role: i % 2 === 0 ? "user" : "assistant",
      text: `T${i}-${"字".repeat(2000)}`,
    }));
    const p = buildChatPrompt(anchor, turns, "继续");
    expect(p.user).not.toContain("T0-");
    expect(p.user).toContain("T79-");
    expect(p.stats.historyTokens).toBeLessThanOrEqual(
      chatContextBudget(AI_CHAT_DEFAULT_CONTEXT_TOKENS, 2048, 2).historyTokens,
    );
    // 128k 窗口下历史可容纳远超旧版 8k 的内容
    expect(p.stats.historyTokens).toBeGreaterThan(20000);
  });

  it("单条超长回复按上限截断,不独占整个历史预算", () => {
    const anchor = { scope: "block" as const, text: "段落", range: null };
    const turns: AiChatTurn[] = [{ role: "assistant", text: "字".repeat(30000) }];
    const p = buildChatPrompt(anchor, turns, "继续", 40000);
    expect(p.stats.historyTokens).toBeLessThanOrEqual(8020);
    expect(p.stats.historyTokens).toBeGreaterThan(7900);
  });

  it("按传入的历史预算收缩上文,不影响正文", () => {
    const anchor = { scope: "block" as const, text: "段落", range: null };
    const turns: AiChatTurn[] = [
      { role: "user", text: "润色" },
      { role: "assistant", text: "字".repeat(1200) },
    ];
    const tight = buildChatPrompt(anchor, turns, "继续", 600);
    expect(tight.stats.historyTokens).toBeLessThanOrEqual(600);
    expect(tight.user).toContain("【当前段落】\n段落");
    expect(tight.user).not.toContain("字".repeat(800));
  });
});

describe("闲聊收口判定", () => {
  it("识别寒暄、纯闲聊与外部信息查询", () => {
    expect(isOffTopicQuestion("你好")).toBe(true);
    expect(isOffTopicQuestion("讲个笑话")).toBe(true);
    expect(isOffTopicQuestion("今天天气怎么样")).toBe(true);
    expect(isOffTopicQuestion("你是谁")).toBe(true);
  });

  it("不误伤围绕正文的写作与追问", () => {
    expect(isOffTopicQuestion("润色这段")).toBe(false);
    expect(isOffTopicQuestion("再短一点")).toBe(false);
    expect(isOffTopicQuestion("把这段改成天气播报的语气")).toBe(false);
    expect(isOffTopicQuestion("这个结论合理吗")).toBe(false);
  });

  it("识别角色边界拒答,不误伤正常写作回复", () => {
    expect(isBoundaryReply("我只协助处理当前笔记内容,可以帮你润色或提炼要点。")).toBe(true);
    expect(isBoundaryReply("这段文字可以更简洁,建议删去重复的修饰语。")).toBe(false);
  });
});

describe("formatChatTime", () => {
  it("按本地时间补零输出 HH:mm", () => {
    expect(formatChatTime(new Date(2026, 11, 29, 9, 5).getTime())).toBe("09:05");
    expect(formatChatTime(new Date(2026, 11, 29, 16, 58).getTime())).toBe("16:58");
  });
});

describe("suggestQuickPrompts", () => {
  const anchor = (text: string, scope: "selection" | "block" | "doc" = "block") => ({
    scope,
    text,
    range: null,
  });

  it("按内容特征给出不同建议,始终 3 条不重复", () => {
    const cases: Array<[string, string]> = [
      ["这是一段普通中文正文，长度适中，用来测试默认建议。", "润色这段"],
      ["# 产品发布计划", "扩写这段"],
      ["```ts\nconst x = 1;\n```", "解释这段代码"],
      ["| 名称 | 数量 |\n| --- | --- |\n| A | 2 |", "提炼表格要点"],
      ["- [ ] 整理需求\n- [x] 确认排期", "提取待办"],
      ["- 第一项\n- 第二项", "整理为要点"],
      ["This paragraph is written mainly in English for language detection.", "翻译成中文"],
      ["字".repeat(400), "总结为三句话"],
    ];
    for (const [text, expected] of cases) {
      const prompts = suggestQuickPrompts(anchor(text));
      expect(prompts).toHaveLength(3);
      expect(new Set(prompts).size).toBe(3);
      expect(prompts).toContain(expected);
    }
  });

  it("全文模式固定给文档级动作,不受片段特征影响", () => {
    expect(suggestQuickPrompts(anchor("```ts\nconst x = 1;\n```", "doc"))).toEqual([
      "总结整篇",
      "提炼全文要点",
      "生成大纲",
    ]);
  });

  it("当前选区为空时不显示快捷动作", () => {
    expect(suggestQuickPrompts(anchor("", "selection"))).toEqual([]);
  });

  it("空白文档/空段落给起草类动作", () => {
    expect(suggestQuickPrompts(anchor("", "block"))).toEqual([
      "起草一份写作提纲",
      "写一份项目周报",
      "生成会议纪要模板",
    ]);
    expect(suggestQuickPrompts(anchor("", "doc"))).toEqual([
      "起草一份写作提纲",
      "写一份项目周报",
      "生成会议纪要模板",
    ]);
  });
});

describe("起草模式", () => {
  it("起草类提问不被判为闲聊", () => {
    expect(isOffTopicQuestion("帮我写一份项目周报")).toBe(false);
    expect(isOffTopicQuestion("起草一份会议纪要模板")).toBe(false);
    expect(isOffTopicQuestion("今天天气怎么样")).toBe(true);
  });

  it("空上下文时系统提示切换为起草指令且上下文块标明暂无正文", () => {
    const p = buildChatPrompt(
      { scope: "block", text: "", range: { from: 1, to: 1 } },
      [],
      "帮我写一份项目周报",
    );
    expect(p.system).toContain("当前上下文为空");
    expect(p.system).toContain("起草");
    expect(p.user).toContain("（暂无正文）");
    expect(p.user).toContain("帮我写一份项目周报");
  });

  it("剥掉整篇 markdown 围栏,保留内部代码块与真正代码回答", () => {
    const fenced = "```markdown\n# 周报\n\n```ts\nconst a = 1;\n```\n```";
    expect(unwrapMarkdownDocumentFence(fenced)).toBe("# 周报\n\n```ts\nconst a = 1;\n```");
    expect(unwrapMarkdownDocumentFence("```ts\nconst a = 1;\n```")).toBe(
      "```ts\nconst a = 1;\n```",
    );
    expect(unwrapMarkdownDocumentFence("# 周报\n\n本周完成三件事。")).toBe(
      "# 周报\n\n本周完成三件事。",
    );
  });
});
