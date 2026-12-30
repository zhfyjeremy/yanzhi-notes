import { describe, expect, it } from "vitest";
import {
  charCount,
  clipHeadTail,
  estimateTokens,
  formatTokenCount,
  sampleContextText,
} from "../context-budget";

describe("sampleContextText", () => {
  it("未超预算时原样返回", () => {
    const sampled = sampleContextText("一段普通正文", 100);
    expect(sampled.text).toBe("一段普通正文");
    expect(sampled.truncated).toBe(false);
    expect(sampled.totalChars).toBe(6);
    expect(sampled.chars).toBe(6);
    expect(sampled.tokens).toBe(6);
    expect(sampled.totalTokens).toBe(6);
  });

  it("超预算时节选保留开头、结尾与中段抽样,总 token 不超上限", () => {
    const sections = Array.from({ length: 40 }, (_, i) => `## 第${i + 1}节\n这是第${i + 1}节的正文内容，用于验证长文节选效果。`);
    const raw = `# 总标题\n\n${sections.join("\n\n")}\n\n结尾结论标记`;
    const limit = 400;
    const sampled = sampleContextText(raw, limit);
    expect(sampled.truncated).toBe(true);
    expect(sampled.totalChars).toBe(charCount(raw));
    expect(sampled.tokens).toBeLessThanOrEqual(limit);
    expect(estimateTokens(sampled.text)).toBeLessThanOrEqual(limit);
    expect(sampled.text).toContain("# 总标题");
    expect(sampled.text).toContain("结尾结论标记");
    expect(sampled.text).toContain("节选省略");
    expect(sampled.text).not.toBe(raw);
    // 中段确有抽样内容,而不是只剩首尾
    const hasMiddleSection = sections
      .slice(8, 35)
      .some((s) => sampled.text.includes(`第${s.match(/\d+/)![0]}节`));
    expect(hasMiddleSection).toBe(true);
  });

  it("emoji 按字符(码点)计数,不按 UTF-16 代理对", () => {
    const sampled = sampleContextText("😀".repeat(20), 10);
    expect(sampled.totalChars).toBe(20);
    expect(charCount(sampled.text)).toBeLessThanOrEqual(10);
    expect(sampled.tokens).toBeLessThanOrEqual(10);
  });

  it("按 token 而非字数限额:同样预算下英文能保留多倍字符数", () => {
    const budget = 260;
    const en = Array.from({ length: 200 }, (_, i) => `w${i}`).join(" ");
    expect(estimateTokens(en)).toBeLessThanOrEqual(budget);
    const enSampled = sampleContextText(en, budget);
    expect(enSampled.truncated).toBe(false);
    expect(enSampled.text).toBe(en);
    expect(charCount(enSampled.text)).toBeGreaterThan(budget * 3);
    // 同样预算下中文超限被节选
    const zhSampled = sampleContextText("字".repeat(budget + 100), budget);
    expect(zhSampled.truncated).toBe(true);
    expect(zhSampled.tokens).toBeLessThanOrEqual(budget);
  });
});

describe("clipHeadTail", () => {
  it("短文本不动,长文本保留首尾并标注省略", () => {
    expect(clipHeadTail("短文本", 100)).toBe("短文本");
    const long = `开头-${"中".repeat(200)}-结尾`;
    const clipped = clipHeadTail(long, 60);
    expect(estimateTokens(clipped)).toBeLessThanOrEqual(60);
    expect(clipped.startsWith("开头")).toBe(true);
    expect(clipped.endsWith("结尾")).toBe(true);
    expect(clipped).toContain("…");
  });

  it("英文按 token 预算保留更多字符", () => {
    const en = Array.from({ length: 300 }, (_, i) => `w${i}`).join(" ");
    const clipped = clipHeadTail(en, 120);
    expect(estimateTokens(clipped)).toBeLessThanOrEqual(120);
    expect(charCount(clipped)).toBeGreaterThan(250);
  });
});

describe("estimateTokens", () => {
  it("CJK 与英文按量级粗估且不返回 0", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("你好世界")).toBe(4);
    expect(estimateTokens("hello world")).toBe(3);
    expect(estimateTokens("中文 abc")).toBe(4);
  });

  it("超长连写按 4 字符约 1 token 计,不被当成一个词低估", () => {
    expect(estimateTokens("x".repeat(400))).toBe(100);
    expect(estimateTokens("x".repeat(400) + " 中文")).toBe(102);
  });
});

describe("formatTokenCount", () => {
  it("1000 以下原样,以上折成 k,百万级折成 M", () => {
    expect(formatTokenCount(0)).toBe("0");
    expect(formatTokenCount(860)).toBe("860");
    expect(formatTokenCount(1000)).toBe("1k");
    expect(formatTokenCount(12000)).toBe("12k");
    expect(formatTokenCount(12300)).toBe("12.3k");
    expect(formatTokenCount(123456)).toBe("123k");
    expect(formatTokenCount(512000)).toBe("512k");
    expect(formatTokenCount(1000000)).toBe("1M");
  });
});
