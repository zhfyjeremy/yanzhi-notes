/**
 * AI 请求层:Tauri invoke / 浏览器 mock(localStorage Key + fetch)。
 * Key 存储统一走本模块:Tauri=系统安全存储+进程内兜底缓存;浏览器 dev=localStorage。
 * Key 只会作为鉴权头发往用户填写的模型 Endpoint,不上传砚知服务器。
 * 关闭总开关时上层不得调用;本层仍假定调用方已检查。
 */

import { invoke } from "@tauri-apps/api/core";
import { aiChatUrl, aiModelsUrl, isAnthropicBase } from "./providers";

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const MOCK_KEY = "yz-ai-api-key";

export interface AiChatParams {
  baseUrl: string;
  model: string;
  system: string;
  user: string;
  temperature: number;
  maxTokens: number;
  requestId: string;
}

/** 流式请求最终结果:全文 + 思考过程 + 结束原因(用于识别输出截断) */
export interface AiChatResult {
  text: string;
  finishReason: string | null;
  /** 深度思考内容(仅支持 reasoning_content / thinking 的模型会返回) */
  reasoning?: string;
}

/** 单条流式数据块的解析结果(浏览器 mock 与单测共用) */
export interface AiStreamDelta {
  delta?: string;
  /** 思考过程增量(DeepSeek reasoning_content / Anthropic thinking_delta) */
  reasoning?: string;
  finishReason?: string | null;
  error?: string;
}

/** 输出是否因 max tokens 上限被截断(OpenAI=length,Anthropic=max_tokens) */
export function isTruncatedFinish(reason: string | null | undefined): boolean {
  return reason === "length" || reason === "max_tokens";
}

/**
 * 解析一条 SSE data 负载(已去掉 "data:" 前缀):
 * 兼容 OpenAI Chat Completions 与 Anthropic Messages 的流式事件。
 */
export function parseStreamEventData(raw: string, anthropic: boolean): AiStreamDelta {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "[DONE]") return {};
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    return {};
  }
  if (anthropic) {
    const type = String(obj.type ?? "");
    if (type === "error") {
      const err = obj.error as { message?: string } | undefined;
      return { error: err?.message || "模型返回错误" };
    }
    if (type === "content_block_delta" || type === "content_block_start") {
      const delta = obj.delta as { text?: string; thinking?: string } | undefined;
      const block = obj.content_block as { text?: string; thinking?: string } | undefined;
      const text = delta?.text ?? block?.text;
      const thinking = delta?.thinking ?? block?.thinking;
      return {
        ...(text ? { delta: text } : {}),
        ...(thinking ? { reasoning: thinking } : {}),
      };
    }
    if (type === "message_delta") {
      const delta = obj.delta as { stop_reason?: string | null } | undefined;
      return delta?.stop_reason ? { finishReason: delta.stop_reason } : {};
    }
    return {};
  }
  const choices = obj.choices as
    | {
        delta?: { content?: unknown; reasoning_content?: unknown; reasoning?: unknown };
        message?: { content?: unknown; reasoning_content?: unknown };
        finish_reason?: string | null;
      }[]
    | undefined;
  const choice = choices?.[0];
  if (!choice) {
    const err = obj.error as { message?: string } | undefined;
    return err?.message ? { error: err.message } : {};
  }
  const rawContent = choice.delta?.content ?? choice.message?.content;
  let delta = "";
  if (typeof rawContent === "string") {
    delta = rawContent;
  } else if (Array.isArray(rawContent)) {
    delta = rawContent
      .map((part) =>
        part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string"
          ? (part as { text: string }).text
          : "",
      )
      .join("");
  }
  const rawReasoning =
    (typeof choice.delta?.reasoning_content === "string"
      ? choice.delta.reasoning_content
      : undefined) ??
    (typeof choice.delta?.reasoning === "string" ? choice.delta.reasoning : undefined) ??
    (typeof choice.message?.reasoning_content === "string"
      ? choice.message.reasoning_content
      : undefined);
  return {
    ...(delta ? { delta } : {}),
    ...(rawReasoning ? { reasoning: rawReasoning } : {}),
    ...(choice.finish_reason ? { finishReason: choice.finish_reason } : {}),
  };
}

function parseJsonBody(text: string): {
  choices?: {
    message?: { content?: string; reasoning_content?: string };
    finish_reason?: string | null;
  }[];
  content?: { type?: string; text?: string }[];
  stop_reason?: string | null;
  error?: { message?: string };
  success?: boolean;
  msg?: string;
} | null {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function chatUrl(base: string): string {
  return aiChatUrl(base);
}

function assertBase(base: string): string {
  const raw = base.trim().replace(/\/$/, "");
  if (!raw) throw new Error("请填写 API Base URL");
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error("API Base URL 无效");
  }
  if (u.protocol === "https:") return raw;
  if (u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost")) {
    return raw;
  }
  throw new Error("仅允许 https,或本机 http://127.0.0.1 / localhost");
}

const abortMap = new Map<string, AbortController>();

export async function setAiKey(key: string): Promise<void> {
  if (isTauri()) {
    await invoke("set_ai_key", { key });
    return;
  }
  const k = key.trim();
  if (!k) localStorage.removeItem(MOCK_KEY);
  else localStorage.setItem(MOCK_KEY, k);
}

export async function clearAiKey(): Promise<void> {
  if (isTauri()) {
    await invoke("clear_ai_key");
    return;
  }
  localStorage.removeItem(MOCK_KEY);
}

export async function hasAiKey(): Promise<boolean> {
  if (isTauri()) return invoke<boolean>("has_ai_key");
  return Boolean(localStorage.getItem(MOCK_KEY)?.trim());
}

export async function listAiModels(baseUrl: string, keyDraft?: string): Promise<string[]> {
  if (isTauri()) {
    return invoke<string[]>("ai_list_models", {
      baseUrl,
      key: keyDraft?.trim() || null,
    });
  }
  const base = assertBase(baseUrl);
  const key = keyDraft?.trim() || localStorage.getItem(MOCK_KEY)?.trim();
  if (!key) throw new Error("未配置 API Key");
  const headers: Record<string, string> = { Authorization: `Bearer ${key}` };
  if (isAnthropicBase(base)) {
    headers["x-api-key"] = key;
    headers["anthropic-version"] = "2023-06-01";
  }
  const res = await fetch(aiModelsUrl(base), { headers });
  const text = await res.text();
  let json: {
    data?: { id?: string }[];
    models?: { slug?: string; id?: string }[];
    error?: { message?: string };
    code?: number | string;
    msg?: string;
    success?: boolean;
  };
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
  if (json.error?.message) throw new Error(json.error.message);
  if (json.success === false) throw new Error(json.msg || `接口错误 HTTP ${res.status}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  const models = [
    ...(json.data ?? []).map((m) => m.id?.trim()),
    ...(json.models ?? []).map((m) => m.slug?.trim() || m.id?.trim()),
  ].filter((m): m is string => Boolean(m));
  if (!models.length) throw new Error("接口未返回可用模型");
  return [...new Set(models)].sort((a, b) => a.localeCompare(b));
}

export async function testAiConnection(
  baseUrl: string,
  model: string,
  keyDraft?: string,
): Promise<string> {
  if (isTauri()) {
    return invoke<string>("ai_test_connection", {
      baseUrl,
      model,
      key: keyDraft?.trim() || null,
    });
  }
  const id = `test-${Date.now()}`;
  const previousKey = localStorage.getItem(MOCK_KEY);
  if (keyDraft?.trim()) localStorage.setItem(MOCK_KEY, keyDraft.trim());
  try {
    await aiChat({
      baseUrl,
      model,
      system: "You are a connection probe. Reply with exactly: ok",
      user: "ping",
      temperature: 0,
      maxTokens: 64,
      requestId: id,
    });
    return "连接成功";
  } finally {
    if (keyDraft?.trim()) {
      if (previousKey === null) localStorage.removeItem(MOCK_KEY);
      else localStorage.setItem(MOCK_KEY, previousKey);
    }
  }
}

export async function aiChat(p: AiChatParams): Promise<string> {
  if (isTauri()) {
    return invoke<string>("ai_chat", {
      baseUrl: p.baseUrl,
      model: p.model,
      system: p.system,
      user: p.user,
      temperature: p.temperature,
      maxTokens: p.maxTokens > 0 ? p.maxTokens : null,
      requestId: p.requestId,
    });
  }
  const base = assertBase(p.baseUrl);
  const key = localStorage.getItem(MOCK_KEY)?.trim();
  if (!key) throw new Error("未配置 API Key");
  const ctrl = new AbortController();
  abortMap.set(p.requestId, ctrl);
  try {
    const anthropic = isAnthropicBase(base);
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
    };
    if (anthropic) {
      headers["x-api-key"] = key;
      headers["anthropic-version"] = "2023-06-01";
    }
    const body = anthropic
      ? {
          model: p.model,
          system: p.system,
          messages: [{ role: "user", content: p.user }],
          temperature: p.temperature,
          max_tokens: p.maxTokens > 0 ? p.maxTokens : 2048,
        }
      : {
          model: p.model,
          messages: [
            { role: "system", content: p.system },
            { role: "user", content: p.user },
          ],
          temperature: p.temperature,
          ...(p.maxTokens > 0 ? { max_tokens: p.maxTokens } : {}),
        };
    const res = await fetch(chatUrl(base), {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const text = await res.text();
    let json: {
      choices?: { message?: { content?: string } }[];
      content?: { type?: string; text?: string }[];
      error?: { message?: string };
    };
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
    }
    if (json.error?.message) throw new Error(json.error.message);
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
    const content = anthropic
      ? (json.content ?? [])
          .filter((part) => !part.type || part.type === "text")
          .map((part) => part.text ?? "")
          .join("")
          .trim()
      : json.choices?.[0]?.message?.content?.trim() ?? "";
    if (!content) throw new Error("模型返回空内容");
    return content;
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw new Error("已取消");
    throw e;
  } finally {
    abortMap.delete(p.requestId);
  }
}

/**
 * 流式对话请求:边生成边通过 onDelta 回传增量,最终返回全文与 finishReason。
 * - Tauri:调 Rust `ai_chat_stream`,增量经 `ai-stream` 事件转发
 * - 浏览器 dev:fetch + SSE 解析;服务端忽略 stream 返回普通 JSON 时自动回落
 * - 取消复用 cancelAi(与 aiChat 同一取消通道)
 */
export async function aiChatStream(
  p: AiChatParams,
  onDelta?: (delta: string) => void,
  onReasoning?: (delta: string) => void,
): Promise<AiChatResult> {
  if (isTauri()) {
    const { listen } = await import("@tauri-apps/api/event");
    const unlisten = await listen<{ requestId?: string; delta?: string; reasoning?: string }>(
      "ai-stream",
      (event) => {
        const payload = event.payload;
        if (payload?.requestId !== p.requestId) return;
        if (payload.delta) onDelta?.(payload.delta);
        if (payload.reasoning) onReasoning?.(payload.reasoning);
      },
    );
    try {
      const res = await invoke<{
        text?: string;
        reasoning?: string;
        finishReason?: string | null;
      }>("ai_chat_stream", {
        baseUrl: p.baseUrl,
        model: p.model,
        system: p.system,
        user: p.user,
        temperature: p.temperature,
        maxTokens: p.maxTokens > 0 ? p.maxTokens : null,
        requestId: p.requestId,
      });
      return {
        text: res?.text ?? "",
        finishReason: res?.finishReason ?? null,
        ...(res?.reasoning ? { reasoning: res.reasoning } : {}),
      };
    } finally {
      unlisten();
    }
  }
  const base = assertBase(p.baseUrl);
  const key = localStorage.getItem(MOCK_KEY)?.trim();
  if (!key) throw new Error("未配置 API Key");
  const ctrl = new AbortController();
  abortMap.set(p.requestId, ctrl);
  try {
    const anthropic = isAnthropicBase(base);
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
    };
    if (anthropic) {
      headers["x-api-key"] = key;
      headers["anthropic-version"] = "2023-06-01";
    }
    const body = anthropic
      ? {
          model: p.model,
          system: p.system,
          messages: [{ role: "user", content: p.user }],
          temperature: p.temperature,
          max_tokens: p.maxTokens > 0 ? p.maxTokens : 2048,
          stream: true,
        }
      : {
          model: p.model,
          messages: [
            { role: "system", content: p.system },
            { role: "user", content: p.user },
          ],
          temperature: p.temperature,
          stream: true,
          ...(p.maxTokens > 0 ? { max_tokens: p.maxTokens } : {}),
        };
    const res = await fetch(chatUrl(base), {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const text = await res.text();
      const json = parseJsonBody(text);
      throw new Error(json?.error?.message || `HTTP ${res.status}: ${text.slice(0, 200)}`);
    }
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("text/event-stream") || !res.body) {
      // 服务端未按 SSE 返回:按普通 JSON 兜底解析,功能不降级
      const text = await res.text();
      const json = parseJsonBody(text);
      if (!json) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
      if (json.error?.message) throw new Error(json.error.message);
      if (json.success === false) throw new Error(json.msg || `接口错误 HTTP ${res.status}`);
      const content = anthropic
        ? (json.content ?? [])
            .filter((part) => !part.type || part.type === "text")
            .map((part) => part.text ?? "")
            .join("")
            .trim()
        : (json.choices?.[0]?.message?.content ?? "").trim();
      const reasoning = anthropic
        ? ""
        : (json.choices?.[0]?.message?.reasoning_content ?? "").trim();
      if (!content) throw new Error("模型返回空内容");
      if (reasoning) onReasoning?.(reasoning);
      onDelta?.(content);
      const finishReason = anthropic
        ? (json.stop_reason ?? null)
        : (json.choices?.[0]?.finish_reason ?? null);
      return { text: content, finishReason, ...(reasoning ? { reasoning } : {}) };
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let full = "";
    let fullReasoning = "";
    let finishReason: string | null = null;
    const applyEvent = (rawEvent: string) => {
      const dataLines = rawEvent
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart());
      if (!dataLines.length) return;
      const apply = (parsed: AiStreamDelta) => {
        if (parsed.error) throw new Error(parsed.error);
        if (parsed.reasoning) {
          fullReasoning += parsed.reasoning;
          onReasoning?.(parsed.reasoning);
        }
        if (parsed.delta) {
          full += parsed.delta;
          onDelta?.(parsed.delta);
        }
        if (parsed.finishReason) finishReason = parsed.finishReason;
      };
      const joined = parseStreamEventData(dataLines.join("\n"), anthropic);
      if (
        !joined.delta &&
        !joined.reasoning &&
        !joined.finishReason &&
        !joined.error &&
        dataLines.length > 1
      ) {
        for (const line of dataLines) apply(parseStreamEventData(line, anthropic));
        return;
      }
      apply(joined);
    };
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      for (;;) {
        const match = buffer.match(/\r?\n\r?\n/);
        if (!match || match.index === undefined) break;
        const rawEvent = buffer.slice(0, match.index);
        buffer = buffer.slice(match.index + match[0].length);
        applyEvent(rawEvent);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) applyEvent(buffer);
    const text = full.trim();
    if (!text) {
      throw new Error(
        fullReasoning.trim() ? "模型只输出了思考内容，未给出正文（可提高最大输出 tokens）" : "模型返回空内容",
      );
    }
    const reasoning = fullReasoning.trim();
    return { text, finishReason, ...(reasoning ? { reasoning } : {}) };
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw new Error("已取消");
    throw e;
  } finally {
    abortMap.delete(p.requestId);
  }
}

export async function cancelAi(requestId: string): Promise<void> {
  if (isTauri()) {
    await invoke("ai_cancel", { requestId });
    return;
  }
  abortMap.get(requestId)?.abort();
  abortMap.delete(requestId);
}

/** 从 Base URL 解析展示用 host */
export function hostOfBaseUrl(baseUrl: string): string {
  try {
    return new URL(baseUrl.trim()).host || baseUrl;
  } catch {
    return baseUrl.trim() || "—";
  }
}
