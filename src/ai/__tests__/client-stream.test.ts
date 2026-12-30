import { describe, expect, it } from "vitest";
import { isTruncatedFinish, parseStreamEventData } from "../client";

describe("流式事件解析", () => {
  it("解析 OpenAI 增量与 finish_reason", () => {
    expect(
      parseStreamEventData(
        JSON.stringify({ choices: [{ delta: { content: "你好" }, finish_reason: null }] }),
        false,
      ),
    ).toEqual({ delta: "你好" });
    expect(
      parseStreamEventData(
        JSON.stringify({ choices: [{ delta: {}, finish_reason: "length" }] }),
        false,
      ),
    ).toEqual({ finishReason: "length" });
    expect(parseStreamEventData("[DONE]", false)).toEqual({});
    expect(parseStreamEventData("not-json", false)).toEqual({});
  });

  it("兼容 content 数组形态与错误体", () => {
    expect(
      parseStreamEventData(
        JSON.stringify({
          choices: [{ delta: { content: [{ type: "text", text: "A" }, { text: "B" }] } }],
        }),
        false,
      ),
    ).toEqual({ delta: "AB" });
    expect(parseStreamEventData(JSON.stringify({ error: { message: "额度不足" } }), false)).toEqual({
      error: "额度不足",
    });
  });

  it("解析 Anthropic 增量、结束原因与错误事件", () => {
    expect(
      parseStreamEventData(
        JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text: "片段" } }),
        true,
      ),
    ).toEqual({ delta: "片段" });
    expect(
      parseStreamEventData(
        JSON.stringify({ type: "message_delta", delta: { stop_reason: "max_tokens" } }),
        true,
      ),
    ).toEqual({ finishReason: "max_tokens" });
    expect(
      parseStreamEventData(JSON.stringify({ type: "error", error: { message: "达到上限" } }), true),
    ).toEqual({ error: "达到上限" });
    expect(parseStreamEventData(JSON.stringify({ type: "message_stop" }), true)).toEqual({});
  });

  it("解析 OpenAI 兼容推理模型的 reasoning_content / reasoning", () => {
    expect(
      parseStreamEventData(
        JSON.stringify({ choices: [{ delta: { reasoning_content: "先分析" } }] }),
        false,
      ),
    ).toEqual({ reasoning: "先分析" });
    expect(
      parseStreamEventData(
        JSON.stringify({ choices: [{ delta: { reasoning: "再推导", content: "答案" } }] }),
        false,
      ),
    ).toEqual({ delta: "答案", reasoning: "再推导" });
  });

  it("解析 Anthropic thinking 增量", () => {
    expect(
      parseStreamEventData(
        JSON.stringify({
          type: "content_block_delta",
          delta: { type: "thinking_delta", thinking: "思考片段" },
        }),
        true,
      ),
    ).toEqual({ reasoning: "思考片段" });
  });

  it("识别两种协议的截断原因", () => {
    expect(isTruncatedFinish("length")).toBe(true);
    expect(isTruncatedFinish("max_tokens")).toBe(true);
    expect(isTruncatedFinish("stop")).toBe(false);
    expect(isTruncatedFinish("end_turn")).toBe(false);
    expect(isTruncatedFinish(null)).toBe(false);
  });
});
