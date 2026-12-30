import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/core";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  Copy,
  CornerDownLeft,
  GitCompareArrows,
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  Undo2,
} from "lucide-react";
import type { AppSettings } from "../settings";
import { aiChatStream, cancelAi, hostOfBaseUrl, isTruncatedFinish } from "./client";
import { applyAiMarkdown, copyAiText } from "./apply";
import { ChatMarkdown } from "./ChatMarkdown";
import {
  AI_CHAT_SCOPE_LABEL,
  anchorKeyOf,
  buildChatPrompt,
  buildConversationTranscript,
  chatContextBudget,
  formatChatTime,
  isBoundaryReply,
  isOffTopicQuestion,
  localBoundaryReply,
  resolveChatAnchor,
  suggestQuickPrompts,
  unwrapMarkdownDocumentFence,
  type AiChatAnchor,
  type AiChatScope,
  type AiChatTurn,
} from "./chat-context";
import { WriteDiffDialog } from "./WriteDiffDialog";
import { revertAiWrite, type AiWriteRecord } from "./write-diff";
import { Hint } from "@/components/hint";
import { cn } from "@/lib/utils";

/**
 * 右侧 AI 面板(PRD §7.8 辅助项·可交互原型):
 * - 锚定当前选区 / 段落 / 文档,按设置的上下文窗口(如 128k / 256k)自动节选,超出时如实提示
 * - 内存多轮会话按文档保留,不落盘、不进知识库;关闭应用即清空
 * - 每条回复可「插入 / 替换 / 仅复制」回写标准 Markdown
 */

interface Props {
  editor: Editor;
  settings: AppSettings;
  ready: boolean;
  onNeedSettings: () => void;
  onToast: (msg: string) => void;
  /** 请求中把目标 host 透传给状态栏,结束传 null */
  onRunningHostChange: (host: string | null) => void;
  /** 文档身份:会话按此键在内存中分别保留 */
  docKey: string;
  /** 供状态栏「取消 AI 请求」复用 */
  cancelRef?: { current: (() => void) | null };
  /** 面板是否处于加宽态(至少半屏) */
  wide: boolean;
  onToggleWide: () => void;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt: number;
  error?: boolean;
  pending?: boolean;
  /** 用户中途停止,保留已生成的部分内容 */
  stopped?: boolean;
  /** 输出因 max tokens 上限被截断 */
  truncated?: boolean;
  /** 生成时的上下文锚点:光标后续移动不会让旧回复的「替换」错位 */
  anchor?: { scope: AiChatScope; range: { from: number; to: number } | null; text: string };
  /** 生成时锁定的正文原文,写回前用来校验锚点未漂移 */
  anchorText?: string;
  /** 请求上下文分组键:仅同锚点对话作为上文发送 */
  anchorKey?: string;
  /** 原始提问,供重试/重新生成复用 */
  question?: string;
  /** 该回复已写入正文:若当前上下文已包含则历史中不再整篇重复发送 */
  applied?: boolean;
  /** 非写作类提问或边界说明不提供「插入 / 替换」,避免污染正文 */
  writable?: boolean;
  /** 模型深度思考过程(reasoning_content / thinking_delta) */
  reasoning?: string;
  /** 深度思考耗时(毫秒),用于「已深度思考（用时 N 秒）」 */
  reasoningMs?: number;
}

/** 仅用于气泡展示的 AI 对话消息类型别名(供纯函数历史拼装) */
type HistoryTurn = AiChatTurn;

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

function historyTurnsFor(list: ChatMessage[], key: string): HistoryTurn[] {
  return list
    .filter((m) => !m.pending && !m.error && m.anchorKey === key)
    .map((m) => ({
      role: m.role,
      text: m.text,
      applied: m.role === "assistant" ? m.applied : undefined,
    }));
}

/** 取锚点区间当前原文,越界返回 null */
function rangeTextOf(
  doc: Editor["state"]["doc"],
  range: { from: number; to: number } | null,
): string | null {
  if (!range) return null;
  if (range.from < 0 || range.to > doc.content.size || range.from > range.to) return null;
  return doc.textBetween(range.from, range.to, "\n");
}

/** 深度思考折叠块:流式期间展开跟随,结束后自动折叠,可随时点开回看 */
function AiThought({
  text,
  streaming,
  ms,
}: {
  text: string;
  streaming: boolean;
  ms?: number;
}) {
  const [open, setOpen] = useState(streaming);
  useEffect(() => {
    setOpen(streaming);
  }, [streaming]);
  const label = streaming
    ? "深度思考中…"
    : ms != null
      ? `已深度思考（用时 ${Math.max(1, Math.round(ms / 1000))} 秒）`
      : "已深度思考";
  return (
    <details className="ai-thought" open={open}>
      <summary
        onClick={(e) => {
          e.preventDefault();
          setOpen((v) => !v);
        }}
      >
        {label}
      </summary>
      <div className="ai-thought-body">{text}</div>
    </details>
  );
}

/** 错误气泡:长报错默认折叠 3 行,可展开全文或一键复制 */
function ChatErrorBody({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const long = text.length > 160 || text.split("\n").length > 3;
  const copy = async () => {
    try {
      await copyAiText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      // 复制失败不打断对话
    }
  };
  return (
    <div>
      <div className={cn("break-words whitespace-pre-wrap", long && !expanded && "line-clamp-3")}>
        {text}
      </div>
      <div className="mt-1 flex items-center gap-0.5">
        {long && (
          <button
            type="button"
            className="hover:bg-destructive/10 cursor-pointer rounded-md px-1.5 py-0.5 text-[10px] font-medium"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? "收起" : "展开全部"}
          </button>
        )}
        <button
          type="button"
          className="hover:bg-destructive/10 flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium"
          onClick={() => void copy()}
        >
          <Copy className="size-2.5" />
          {copied ? "已复制" : "复制错误"}
        </button>
      </div>
    </div>
  );
}

/** 按文档暂存内存会话:切文档或收起面板再打开都不丢,不落盘、关闭应用即清空 */
const sessionsByDoc = new Map<string, { messages: ChatMessage[]; draft: string }>();
/** 按文档暂存每条回复的回写记录,供撤销/对比;同为纯内存 */
const writeRecordsByDoc = new Map<string, Record<string, AiWriteRecord>>();

export function AiChatPanel({
  editor,
  settings,
  ready,
  onNeedSettings,
  onToast,
  onRunningHostChange,
  docKey,
  cancelRef,
  wide,
  onToggleWide,
}: Props) {
  /** 按设置的上下文窗口(如 128k / 256k)与输出预留推导正文 / 历史预算 */
  const { anchorTokens, historyTokens } = chatContextBudget(
    settings.aiContextTokens,
    settings.aiMaxTokens,
  );
  const [scope, setScope] = useState<AiChatScope>(() =>
    editor.state.selection.empty ? "block" : "selection",
  );
  const [anchor, setAnchor] = useState<AiChatAnchor>(() =>
    resolveChatAnchor(
      editor,
      editor.state.selection.empty ? "block" : "selection",
      anchorTokens,
    ),
  );
  const [messages, setMessages] = useState<ChatMessage[]>(
    () => sessionsByDoc.get(docKey)?.messages ?? [],
  );
  const [draft, setDraft] = useState(() => sessionsByDoc.get(docKey)?.draft ?? "");
  const [running, setRunning] = useState(false);
  const [showContext, setShowContext] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [writeRecords, setWriteRecords] = useState<Record<string, AiWriteRecord>>(
    () => writeRecordsByDoc.get(docKey) ?? {},
  );
  const [diffMsgId, setDiffMsgId] = useState<string | null>(null);
  /** 点击「当前选区」但无选区时,在按钮上方弹出的红色气泡定位 */
  const [selectionHint, setSelectionHint] = useState<{ left: number; top: number } | null>(null);
  /** 消息流是否贴底:用户往上翻看时不强行拉回,改为显示「回到底部」 */
  const [atBottom, setAtBottom] = useState(true);
  /** 新对话后短暂保留上一份会话快照,供「撤销」恢复 */
  const [undoSnapshot, setUndoSnapshot] = useState<{
    messages: ChatMessage[];
    writeRecords: Record<string, AiWriteRecord>;
    draft: string;
  } | null>(null);
  const reqRef = useRef<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const activeDocKeyRef = useRef(docKey);
  const hintTimerRef = useRef<number | null>(null);
  const stickRef = useRef(true);
  const undoTimerRef = useRef<number | null>(null);
  /** 流式增量缓冲:40ms 合并一次 setMessages,并把未落盘的文本在取消时接回去 */
  const streamRef = useRef<{
    requestId: string;
    assistantId: string;
    text: string;
    reasoning: string;
    startedAt: number;
    firstTextAt: number | null;
    timer: number | null;
  } | null>(null);

  const clearSelectionHint = () => {
    if (hintTimerRef.current !== null) {
      window.clearTimeout(hintTimerRef.current);
      hintTimerRef.current = null;
    }
    setSelectionHint(null);
  };

  const saveWriteRecord = (msgId: string, rec: AiWriteRecord | null) => {
    const current = writeRecordsByDoc.get(docKey) ?? {};
    const next = { ...current };
    if (rec) next[msgId] = rec;
    else delete next[msgId];
    writeRecordsByDoc.set(docKey, next);
    setWriteRecords(next);
  };

  const clearUndoTimer = () => {
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
  };
  const clearUndoSnapshot = () => {
    clearUndoTimer();
    setUndoSnapshot(null);
  };
  const dropStreamBuf = () => {
    const buf = streamRef.current;
    if (buf?.timer != null) window.clearTimeout(buf.timer);
    streamRef.current = null;
  };
  /** 把流式缓冲里的增量并入消息;force 用于取消/收尾时即使已断开请求归属也要接回 */
  const flushStream = (force = false) => {
    const buf = streamRef.current;
    if (!buf) return;
    if (!force && reqRef.current !== buf.requestId) return;
    if (!buf.text && !buf.reasoning) return;
    const addText = buf.text;
    const addReasoning = buf.reasoning;
    buf.text = "";
    buf.reasoning = "";
    setMessages((prev) =>
      prev.map((m) =>
        m.id === buf.assistantId
          ? {
              ...m,
              text: m.text + addText,
              reasoning: addReasoning ? (m.reasoning ?? "") + addReasoning : m.reasoning,
            }
          : m,
      ),
    );
  };
  const scheduleStreamFlush = () => {
    const buf = streamRef.current;
    if (!buf || buf.timer !== null) return;
    buf.timer = window.setTimeout(() => {
      const cur = streamRef.current;
      if (!cur || cur.timer === null) return;
      cur.timer = null;
      flushStream();
    }, 40);
  };
  /** 请求结束/取消后把焦点还给输入框;弹窗打开时不抢焦点 */
  const refocusInput = () => {
    requestAnimationFrame(() => {
      if (typeof document !== "undefined" && document.querySelector('[role="dialog"]')) return;
      inputRef.current?.focus();
    });
  };
  const handleListScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    stickRef.current = near;
    setAtBottom((prev) => (prev === near ? prev : near));
  };
  const scrollToBottom = () => {
    const el = listRef.current;
    stickRef.current = true;
    setAtBottom(true);
    if (el) el.scrollTop = el.scrollHeight;
  };

  // 会话存档:按文档键写入内存缓存(面板收起/切换文档均不丢,关闭应用即清空)
  useEffect(() => {
    if (activeDocKeyRef.current !== docKey) return;
    sessionsByDoc.set(docKey, {
      messages: messages.filter((m) => !m.pending),
      draft,
    });
  }, [docKey, messages, draft]);

  // 切文档:先存档旧会话,取消在途请求,再恢复目标文档会话并重新锚定
  useEffect(() => {
    if (activeDocKeyRef.current === docKey) return;
    sessionsByDoc.set(activeDocKeyRef.current, {
      messages: messages.filter((m) => !m.pending),
      draft,
    });
    writeRecordsByDoc.set(activeDocKeyRef.current, writeRecords);
    activeDocKeyRef.current = docKey;
    const id = reqRef.current;
    if (id) void cancelAi(id).catch(() => {});
    reqRef.current = null;
    const saved = sessionsByDoc.get(docKey);
    clearSelectionHint();
    const nextScope = editor.state.selection.empty ? "block" : "selection";
    setScope(nextScope);
    setAnchor(resolveChatAnchor(editor, nextScope, anchorTokens));
    setMessages(saved?.messages ?? []);
    setDraft(saved?.draft ?? "");
    setWriteRecords(writeRecordsByDoc.get(docKey) ?? {});
    setDiffMsgId(null);
    setRunning(false);
    setShowContext(false);
    clearUndoTimer();
    setUndoSnapshot(null);
    dropStreamBuf();
    stickRef.current = true;
    setAtBottom(true);
    onRunningHostChange(null);
    // 仅在文档身份变化时切换
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docKey]);

  useEffect(() => () => {
    if (reqRef.current) void cancelAi(reqRef.current).catch(() => {});
    if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
    if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
    dropStreamBuf();
    onRunningHostChange(null);
    // 卸载即停止请求
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = listRef.current;
    // 只有用户位于底部附近才跟随流式增长;往上翻看时保持阅读位置
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  // 输入区随内容自动增高:空态只占一行,避免 placeholder 下方留大片空白
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [draft]);

  // 光标/选区变化时自动跟随(请求中锁定不变,避免替换锚点漂移)
  useEffect(() => {
    if (scope === "doc" || running) return;
    const syncAnchor = () => {
      const resolved: AiChatAnchor =
        scope === "selection" && editor.state.selection.empty
          ? { scope: "selection", text: "", range: null }
          : resolveChatAnchor(editor, scope, anchorTokens);
      // 用户已在正文拖选出文字,即时收起无选区气泡
      if (resolved.text) {
        if (hintTimerRef.current !== null) {
          window.clearTimeout(hintTimerRef.current);
          hintTimerRef.current = null;
        }
        setSelectionHint(null);
      }
      setAnchor((cur) =>
        cur.scope === resolved.scope &&
        cur.range?.from === resolved.range?.from &&
        cur.range?.to === resolved.range?.to &&
        cur.text === resolved.text
          ? cur
          : resolved,
      );
    };
    editor.on("selectionUpdate", syncAnchor);
    editor.on("update", syncAnchor);
    return () => {
      editor.off("selectionUpdate", syncAnchor);
      editor.off("update", syncAnchor);
    };
  }, [editor, scope, running, anchorTokens]);

  // 设置里调整上下文窗口后,按新预算重算当前锚点(请求中不打断已锁定的上下文)
  useEffect(() => {
    if (running) return;
    setAnchor((cur) => {
      if (cur.scope === "selection" && editor.state.selection.empty) return cur;
      const next = resolveChatAnchor(editor, cur.scope, anchorTokens);
      const same =
        next.scope === cur.scope &&
        next.text === cur.text &&
        next.range?.from === cur.range?.from &&
        next.range?.to === cur.range?.to &&
        next.truncated === cur.truncated &&
        next.tokens === cur.tokens;
      return same ? cur : next;
    });
    // 仅在上下文预算变化时重算
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchorTokens]);

  const changeScope = (next: AiChatScope, trigger?: HTMLElement) => {
    // 无选区时也允许选中「当前选区」,并在按钮上方弹红色气泡引导,避免看起来像点不动
    const resolved: AiChatAnchor =
      next === "selection" && editor.state.selection.empty
        ? { scope: "selection", text: "", range: null }
        : resolveChatAnchor(editor, next, anchorTokens);
    setScope(resolved.scope);
    setAnchor(resolved);
    setShowContext(false);
    clearSelectionHint();
    if (resolved.scope === "selection" && !resolved.text && trigger) {
      const rect = trigger.getBoundingClientRect();
      setSelectionHint({ left: rect.left + rect.width / 2, top: rect.top });
      hintTimerRef.current = window.setTimeout(() => {
        hintTimerRef.current = null;
        setSelectionHint(null);
      }, 3200);
    }
  };

  interface RunRequestArgs {
    question: string;
    activeAnchor: AiChatAnchor;
    anchorKey: string;
    /** 生成时锁定的锚点快照(重试/重新生成沿用原锚点) */
    anchor?: { scope: AiChatScope; range: { from: number; to: number } | null; text: string };
    exactRangeText: string | null;
    history: HistoryTurn[];
    appendUser: boolean;
    replaceAssistantId?: string;
  }

  const runRequest = async (args: RunRequestArgs) => {
    const { question, activeAnchor, anchorKey, history, appendUser, replaceAssistantId } = args;
    const requestId = uid();
    const assistantId = replaceAssistantId ?? uid();
    const createdAt = Date.now();
    const writable = !isOffTopicQuestion(question);
    const prompt = buildChatPrompt(activeAnchor, history, question, historyTokens);
    const host = hostOfBaseUrl(settings.aiBaseUrl);
    const anchorSnap = args.anchor ?? {
      scope: activeAnchor.scope,
      range: activeAnchor.range,
      text: activeAnchor.text,
    };
    // 新请求开始后,上一段会话的「撤销」快照失效;同时把消息流拉回底部
    clearUndoSnapshot();
    stickRef.current = true;
    setAtBottom(true);
    dropStreamBuf();
    streamRef.current = {
      requestId,
      assistantId,
      text: "",
      reasoning: "",
      startedAt: createdAt,
      firstTextAt: null,
      timer: null,
    };

    setMessages((prev) => {
      const base = replaceAssistantId ? prev.filter((m) => m.id !== replaceAssistantId) : prev;
      const additions: ChatMessage[] = [];
      if (appendUser) {
        additions.push({ id: uid(), role: "user", text: question, createdAt, anchorKey });
      }
      additions.push({
        id: assistantId,
        role: "assistant",
        text: "",
        createdAt,
        pending: true,
        anchor: anchorSnap,
        anchorText: args.exactRangeText ?? undefined,
        anchorKey,
        question,
        writable,
      });
      return [...base, ...additions];
    });
    setRunning(true);
    reqRef.current = requestId;
    onRunningHostChange(host);

    try {
      const res = await aiChatStream(
        {
          baseUrl: settings.aiBaseUrl,
          model: settings.aiModel,
          system: prompt.system,
          user: prompt.user,
          temperature: settings.aiTemperature,
          maxTokens: settings.aiMaxTokens,
          requestId,
        },
        (delta) => {
          if (reqRef.current !== requestId) return;
          const buf = streamRef.current;
          if (!buf || buf.requestId !== requestId) return;
          if (buf.firstTextAt === null) buf.firstTextAt = Date.now();
          buf.text += delta;
          scheduleStreamFlush();
        },
        (reasoningDelta) => {
          if (reqRef.current !== requestId) return;
          const buf = streamRef.current;
          if (!buf || buf.requestId !== requestId) return;
          buf.reasoning += reasoningDelta;
          scheduleStreamFlush();
        },
      );
      if (reqRef.current !== requestId) return;
      const buf =
        streamRef.current && streamRef.current.requestId === requestId ? streamRef.current : null;
      if (buf?.timer != null) window.clearTimeout(buf.timer);
      streamRef.current = null;
      const text = unwrapMarkdownDocumentFence(res.text);
      const reasoning = (res.reasoning ?? buf?.reasoning ?? "").trim();
      const reasoningMs =
        reasoning && buf
          ? Math.max(1, (buf.firstTextAt ?? Date.now()) - buf.startedAt)
          : undefined;
      if (!text.trim()) {
        // 推理模型可能把输出预算全花在思考上,正文为空:转成可重试的明确错误,不留空气泡
        const hint = isTruncatedFinish(res.finishReason)
          ? "模型在输出正文前就用完了输出预算（思考内容可能占满了 tokens），可在设置中提高最大输出后重试。"
          : "模型没有返回正文内容，请重试。";
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  text: hint,
                  reasoning: reasoning || undefined,
                  reasoningMs,
                  pending: false,
                  error: true,
                }
              : m,
          ),
        );
        return;
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                text,
                reasoning: reasoning || undefined,
                reasoningMs,
                pending: false,
                truncated: isTruncatedFinish(res.finishReason),
                writable: writable && !isBoundaryReply(text),
              }
            : m,
        ),
      );
    } catch (e) {
      if (reqRef.current !== requestId) return;
      const msg = e instanceof Error ? e.message : String(e);
      const buf =
        streamRef.current && streamRef.current.requestId === requestId ? streamRef.current : null;
      if (buf?.timer != null) window.clearTimeout(buf.timer);
      streamRef.current = null;
      if (msg === "已取消") {
        const addText = buf?.text ?? "";
        const addReasoning = buf?.reasoning ?? "";
        const reasoningMs = buf
          ? Math.max(1, (buf.firstTextAt ?? Date.now()) - buf.startedAt)
          : undefined;
        setMessages((prev) =>
          prev
            .map((m) => {
              if (m.id !== assistantId) return m;
              const mergedText = unwrapMarkdownDocumentFence(m.text + addText);
              if (!mergedText.trim()) return { ...m, pending: false, stopped: true };
              const mergedReasoning = ((m.reasoning ?? "") + addReasoning).trim();
              return {
                ...m,
                text: mergedText,
                reasoning: mergedReasoning || undefined,
                reasoningMs: mergedReasoning ? reasoningMs : undefined,
                pending: false,
                stopped: true,
              };
            })
            .filter((m) => !(m.id === assistantId && !m.text.trim())),
        );
      } else {
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== assistantId) return m;
            const mergedReasoning = ((m.reasoning ?? "") + (buf?.reasoning ?? "")).trim();
            return {
              ...m,
              text: msg,
              reasoning: mergedReasoning || undefined,
              pending: false,
              error: true,
            };
          }),
        );
        if (msg.includes("未配置") || msg.includes("Key")) onNeedSettings();
      }
    } finally {
      if (reqRef.current === requestId) {
        reqRef.current = null;
        setRunning(false);
        onRunningHostChange(null);
        refocusInput();
      }
    }
  };

  const send = async (questionOverride?: string) => {
    if (!ready) {
      onNeedSettings();
      return;
    }
    if (running) return;
    const question = (questionOverride ?? draft).trim();
    if (!question) return;

    let activeAnchor = anchor;
    if (activeAnchor.scope === "selection" && !activeAnchor.text) {
      // 用户可能刚拖选完尚未触发同步;只读取选区本身,不做静默回落
      if (!editor.state.selection.empty) {
        activeAnchor = resolveChatAnchor(editor, "selection", anchorTokens);
        setScope("selection");
        setAnchor(activeAnchor);
      }
    }
    if (!activeAnchor.text && activeAnchor.scope === "selection") {
      onToast("请先选中文字,或切换为「当前段落」");
      return;
    }
    const key = anchorKeyOf(activeAnchor);

    // 明确闲聊:本地直接给边界说明,不发送正文、不消耗 token(与模型拒答口径一致)
    if (isOffTopicQuestion(question)) {
      setDraft("");
      const now = Date.now();
      setMessages((prev) => [
        ...prev,
        { id: uid(), role: "user", text: question, createdAt: now, anchorKey: key },
        {
          id: uid(),
          role: "assistant",
          text: localBoundaryReply(activeAnchor),
          createdAt: now,
          writable: false,
          anchorKey: key,
          question,
        },
      ]);
      return;
    }
    setDraft("");
    const history = historyTurnsFor(messages, key);
    await runRequest({
      question,
      activeAnchor,
      anchorKey: key,
      exactRangeText: rangeTextOf(editor.state.doc, activeAnchor.range),
      history,
      appendUser: true,
    });
  };

  const retryMessage = async (msg: ChatMessage) => {
    if (running) return;
    if (!ready) {
      onNeedSettings();
      return;
    }
    const question = msg.question ?? "";
    if (!question) return;
    const idx = messages.findIndex((m) => m.id === msg.id);
    if (idx < 0) return;
    const anchorSnap = msg.anchor ?? { scope: anchor.scope, range: anchor.range, text: anchor.text };
    let userIdx = idx - 1;
    while (userIdx >= 0 && messages[userIdx].role !== "user") userIdx--;
    const key = msg.anchorKey ?? anchorKeyOf(anchorSnap);
    await runRequest({
      question,
      activeAnchor: { scope: anchorSnap.scope, range: anchorSnap.range, text: anchorSnap.text },
      anchorKey: key,
      anchor: anchorSnap,
      exactRangeText: msg.anchorText ?? null,
      history: userIdx >= 0 ? historyTurnsFor(messages.slice(0, userIdx), key) : [],
      appendUser: false,
      replaceAssistantId: msg.id,
    });
  };

  const regenerateMessage = async (msg: ChatMessage) => {
    if (running) return;
    if (!ready) {
      onNeedSettings();
      return;
    }
    const question = msg.question ?? "";
    if (!question) return;
    const idx = messages.findIndex((m) => m.id === msg.id);
    let userIdx = idx - 1;
    while (userIdx >= 0 && messages[userIdx].role !== "user") userIdx--;
    if (idx < 0 || userIdx < 0) return;
    const anchorSnap = msg.anchor ?? { scope: anchor.scope, range: anchor.range, text: anchor.text };
    const key = msg.anchorKey ?? anchorKeyOf(anchorSnap);
    await runRequest({
      question,
      activeAnchor: { scope: anchorSnap.scope, range: anchorSnap.range, text: anchorSnap.text },
      anchorKey: key,
      anchor: anchorSnap,
      exactRangeText: msg.anchorText ?? null,
      history: historyTurnsFor(messages.slice(0, userIdx), key),
      appendUser: false,
      replaceAssistantId: msg.id,
    });
  };

  const cancel = async () => {
    const id = reqRef.current;
    // 先断开回调归属,避免取消后流式 catch 把已处理的占位再改一遍
    reqRef.current = null;
    setRunning(false);
    onRunningHostChange(null);
    // 把节流缓冲里尚未落盘的增量接回,避免停止时丢最后几十毫秒的内容
    const buf = streamRef.current;
    if (buf?.timer != null) window.clearTimeout(buf.timer);
    streamRef.current = null;
    if (id) await cancelAi(id).catch(() => {});
    const pending = messages.find((m) => m.pending);
    if (!pending) {
      refocusInput();
      return;
    }
    const addText = buf && buf.assistantId === pending.id ? buf.text : "";
    const addReasoning = buf && buf.assistantId === pending.id ? buf.reasoning : "";
    const mergedText = pending.text + addText;
    if (mergedText.trim()) {
      // 已生成部分正文:保留为「已停止」消息,可照常插入/复制
      const cleanText = unwrapMarkdownDocumentFence(mergedText);
      const mergedReasoning = ((pending.reasoning ?? "") + addReasoning).trim();
      const reasoningMs =
        mergedReasoning && buf
          ? Math.max(1, (buf.firstTextAt ?? Date.now()) - buf.startedAt)
          : pending.reasoningMs;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === pending.id
            ? {
                ...m,
                text: cleanText,
                reasoning: mergedReasoning || undefined,
                reasoningMs,
                pending: false,
                stopped: true,
              }
            : m,
        ),
      );
      refocusInput();
      return;
    }
    // 尚未产出正文:移除占位与对应提问,问题回填输入框方便改完再发
    setMessages((prev) => {
      const idx = prev.findIndex((m) => m.id === pending.id);
      if (idx < 0) return prev;
      const next = [...prev];
      next.splice(idx, 1);
      if (idx > 0 && next[idx - 1]?.role === "user") next.splice(idx - 1, 1);
      return next;
    });
    if (pending.question && !draft.trim()) setDraft(pending.question);
    refocusInput();
  };

  useEffect(() => {
    if (cancelRef) cancelRef.current = () => void cancel();
  });

  const newConversation = () => {
    // 直接断开在途请求,不走 cancel() 的消息回填逻辑,避免与清空会话竞态
    const id = reqRef.current;
    reqRef.current = null;
    setRunning(false);
    onRunningHostChange(null);
    if (id) void cancelAi(id).catch(() => {});
    dropStreamBuf();
    // 清空前留一份 5 秒可撤销的快照,防误点「新对话」丢整段会话
    if (messages.length > 0) {
      clearUndoTimer();
      setUndoSnapshot({
        messages: messages.filter((m) => !m.pending),
        writeRecords,
        draft,
      });
      undoTimerRef.current = window.setTimeout(() => {
        undoTimerRef.current = null;
        setUndoSnapshot(null);
      }, 6000);
    }
    sessionsByDoc.set(docKey, { messages: [], draft: "" });
    writeRecordsByDoc.set(docKey, {});
    setMessages([]);
    setDraft("");
    setWriteRecords({});
    setShowContext(false);
    setDiffMsgId(null);
    clearSelectionHint();
    stickRef.current = true;
    setAtBottom(true);
    refocusInput();
  };

  const undoNewConversation = () => {
    const snap = undoSnapshot;
    if (!snap) return;
    clearUndoTimer();
    setUndoSnapshot(null);
    sessionsByDoc.set(docKey, { messages: snap.messages, draft: snap.draft });
    writeRecordsByDoc.set(docKey, snap.writeRecords);
    setMessages(snap.messages);
    setDraft(snap.draft);
    setWriteRecords(snap.writeRecords);
    stickRef.current = true;
    setAtBottom(true);
    onToast("已恢复之前的对话");
  };

  const copyConversation = async () => {
    const transcript = buildConversationTranscript(
      messages.filter((m) => !m.pending && m.text.trim()),
    );
    if (!transcript.trim() || messages.length === 0) {
      onToast("暂无对话可复制");
      return;
    }
    await copyAiText(transcript);
    onToast("已复制对话");
  };

  const applyMessage = async (msg: ChatMessage, mode: "insert" | "replace" | "copy") => {
    if (mode === "copy") {
      await copyAiText(msg.text);
      setCopiedId(msg.id);
      onToast("已复制");
      window.setTimeout(() => setCopiedId(null), 1200);
      return;
    }
    const msgAnchor = msg.anchor ?? anchor;
    if (mode === "replace" && !msgAnchor.range) {
      onToast("该回复基于整篇文档,请改用「插入」或「仅复制」");
      return;
    }
    const beforeDoc = editor.state.doc;
    // 生成期间正文可能已改动:锚点区间原文不一致/越界时不再按旧位置替换
    const rangeValid =
      msgAnchor.range !== null &&
      rangeTextOf(beforeDoc, msgAnchor.range) !== null &&
      (msg.anchorText == null ||
        rangeTextOf(beforeDoc, msgAnchor.range) === msg.anchorText);
    if (mode === "replace" && !rangeValid) {
      onToast("生成后正文已改动，该回复的锚点位置已失效；请重新提问，或改用「插入 / 仅复制」");
      return;
    }
    // 插入遇到锚点失效时退回到当前光标位置,不放弃写回
    const insertBase = rangeValid ? msgAnchor.range : null;
    const from =
      mode === "insert"
        ? Math.min(insertBase?.to ?? editor.state.selection.to, beforeDoc.content.size)
        : msgAnchor.range!.from;
    const to = mode === "insert" ? from : msgAnchor.range!.to;
    const beforeText = beforeDoc.textBetween(from, to, "\n");
    // 空区间替换(如空段落)也要把光标落到 from,与锚点保持一致
    if (mode === "insert" || from === to) {
      editor.chain().focus().setTextSelection(from).run();
    }
    // 不再强制 blockApply:同块选区由 applyAiMarkdown 自动走行内合并,
    // 多块结构结果(拆段/列表/表格)再走块级替换,避免局部替换把段落拆开
    applyAiMarkdown(
      editor,
      msg.text,
      mode,
      mode === "replace" ? msgAnchor.range ?? undefined : undefined,
    );
    saveWriteRecord(msg.id, {
      mode,
      beforeText,
      afterText: msg.text,
      beforeDoc,
      afterDoc: editor.state.doc,
    });
    setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, applied: true } : m)));
    onToast(
      mode === "insert"
        ? "已插入正文,可在回复下方对比或撤销"
        : "已替换锚定内容,可在回复下方对比或撤销",
    );
  };

  const undoWrite = (msgId: string) => {
    const rec = writeRecords[msgId];
    if (!rec) return;
    if (!revertAiWrite(editor, rec)) {
      onToast("正文在写入后已有改动,无法自动撤销,请手动撤销");
      return;
    }
    saveWriteRecord(msgId, null);
    setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, applied: false } : m)));
    setDiffMsgId(null);
    onToast("已撤销本次 AI 写入");
  };

  const selectionEmpty = scope === "selection" && !anchor.text;
  /** 空白文档/空段落:允许直接要求 AI 起草,不发送任何正文 */
  const draftMode = !selectionEmpty && !anchor.text;
  const quickPrompts = useMemo(() => suggestQuickPrompts(anchor), [anchor]);
  /** 最后一条助手消息才提供「重试 / 重新生成」,避免重试旧消息打乱对话顺序 */
  const lastAssistantId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "assistant") return messages[i].id;
    }
    return null;
  }, [messages]);

  return (
    <>
      {selectionHint &&
        createPortal(
          <div
            role="status"
            aria-live="polite"
            style={{ left: selectionHint.left, top: selectionHint.top - 8 }}
            className="yz-ai-hint-in bg-destructive text-destructive-foreground pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-full rounded-lg px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap shadow-md"
          >
            请先在正文中拖选文字
            <span
              aria-hidden="true"
              className="bg-destructive absolute top-full left-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rotate-45"
            />
          </div>,
          document.body,
        )}
      <div
        className="yz-ai-panel-in flex h-full min-h-0 flex-col gap-2.5 px-2.5 pt-2.5 pb-2.5"
        onKeyDown={(e) => {
          if (e.key === "Escape" && running) {
            e.preventDefault();
            e.stopPropagation();
            void cancel();
          }
        }}
      >
      <div className="flex shrink-0 items-center gap-1.5 px-0.5">
        <Sparkles className="text-primary size-3.5" />
        <span className="text-[12px] font-medium">AI 助手</span>
        <div className="ml-auto flex items-center gap-0.5">
          <Hint label={wide ? "恢复聊天宽度" : "加宽聊天面板"}>
            <button
              type="button"
              aria-label={wide ? "恢复聊天宽度" : "加宽聊天面板"}
              aria-pressed={wide}
              className="text-muted-foreground hover:bg-settings-group-hover hover:text-foreground flex size-6 cursor-pointer items-center justify-center rounded-md"
              onClick={onToggleWide}
            >
              {wide ? <Minimize2 className="size-3" /> : <Maximize2 className="size-3" />}
            </button>
          </Hint>
          <Hint label="复制对话为 Markdown">
            <button
              type="button"
              aria-label="复制对话"
              disabled={messages.length === 0}
              className="text-muted-foreground hover:bg-settings-group-hover hover:text-foreground flex size-6 cursor-pointer items-center justify-center rounded-md disabled:opacity-35"
              onClick={() => void copyConversation()}
            >
              <Copy className="size-3" />
            </button>
          </Hint>
          <Hint label="新对话（清空历史上下文）">
            <button
              type="button"
              aria-label="新对话（清空历史上下文）"
              className="text-muted-foreground hover:bg-settings-group-hover hover:text-foreground flex size-6 cursor-pointer items-center justify-center rounded-md"
              onClick={newConversation}
            >
              <MessageSquarePlus className="size-3.5" />
            </button>
          </Hint>
        </div>
      </div>
      {!ready ? (
        <div className="bg-settings-group rounded-xl px-4 py-6 text-center">
          <Sparkles className="text-muted-foreground/50 mx-auto mb-2 size-5" />
          <p className="text-[13px] font-medium">AI 助手尚未开启</p>
          <p className="text-muted-foreground mt-1 text-[11px] leading-relaxed">
            在设置中配置你自己的模型服务后,即可围绕当前选区连续追问。
          </p>
          <button
            type="button"
            className="bg-secondary hover:bg-settings-control-hover mt-3 cursor-pointer rounded-lg px-3 py-1.5 text-[12px] font-medium"
            onClick={onNeedSettings}
          >
            前往配置
          </button>
        </div>
      ) : (
        <>
          {/* 上下文锚定:选范围 → 看发送量 → 看摘录,三层分明;状态说明放卡片外 */}
          <div className="bg-settings-group rounded-xl p-2.5">
            <div className="flex items-center gap-1.5">
              <span className="text-muted-foreground text-[11px]">上下文</span>
              <div
                role="radiogroup"
                aria-label="AI 上下文范围"
                className="bg-settings-control ml-auto flex items-center rounded-lg p-0.5"
              >
                {(["selection", "block", "doc"] as AiChatScope[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={scope === s}
                    disabled={running}
                    className={cn(
                      "cursor-pointer rounded-md px-2 py-1 text-[11px] transition-colors disabled:opacity-50",
                      scope === s
                        ? "bg-editor font-medium shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                    onClick={(e) => changeScope(s, e.currentTarget)}
                  >
                    {AI_CHAT_SCOPE_LABEL[s]}
                  </button>
                ))}
              </div>
            </div>

            {selectionEmpty ? (
              <div className="bg-settings-control mt-2 flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[11px]">
                <span className="text-muted-foreground min-w-0 flex-1">请先在正文中拖选文字</span>
                <button
                  type="button"
                  className="text-primary hover:underline shrink-0 cursor-pointer"
                  onClick={() => changeScope("block")}
                >
                  改用当前段落
                </button>
              </div>
            ) : (
              <div className="bg-settings-control mt-2 flex items-center gap-1.5 rounded-lg px-2.5 py-1.5">
                <p
                  className={cn(
                    "text-muted-foreground min-w-0 flex-1 text-[11px] leading-relaxed",
                    showContext ? "max-h-24 overflow-y-auto whitespace-pre-wrap" : "truncate",
                  )}
                  title={showContext ? undefined : anchor.text}
                >
                  {draftMode
                    ? "暂无正文,可直接描述想写的内容"
                    : showContext
                      ? anchor.text
                      : anchor.text.replace(/\s+/g, " ").slice(0, 60)}
                </p>
                {anchor.text && (
                  <button
                    type="button"
                    aria-expanded={showContext}
                    className="text-muted-foreground hover:text-foreground flex shrink-0 cursor-pointer items-center gap-0.5 text-[11px]"
                    onClick={() => setShowContext((v) => !v)}
                  >
                    {showContext ? "收起" : "预览"}
                    <ChevronDown className={cn("size-3 transition-transform", showContext && "rotate-180")} />
                  </button>
                )}
              </div>
            )}
          </div>
          <p className="text-muted-foreground/70 px-1 text-[10px]">
            {running
              ? "请求中已锁定上下文"
              : selectionEmpty
                ? "选中文字后会自动更新上下文"
                : draftMode
                  ? "暂无正文,起草内容会按 Markdown 插入正文"
                  : anchor.truncated && anchor.totalChars
                    ? `内容较长，已节选后发送（原文 ${anchor.totalChars} 字，可在设置调大上下文窗口）`
                    : scope === "doc"
                      ? "发送当前文档全文，可先「预览」查看内容"
                      : "点击正文其他位置,上下文会自动跟随；仅同一处上下文的对话计入上文"}
          </p>

          {undoSnapshot && (
            <div className="bg-settings-group flex shrink-0 items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[11px]">
              <span className="text-muted-foreground">已开始新对话，历史上下文已清空</span>
              <button
                type="button"
                className="text-primary shrink-0 cursor-pointer font-medium hover:underline"
                onClick={undoNewConversation}
              >
                撤销
              </button>
            </div>
          )}

          {/* 消息流:只有用户在底部附近才跟随流式增长,向上翻看时给「回到底部」 */}
          <div className="relative flex min-h-0 flex-1 flex-col">
            <div
              ref={listRef}
              onScroll={handleListScroll}
              className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-0.5"
            >
            {messages.length === 0 ? (
              <div className="text-muted-foreground flex flex-1 flex-col items-center justify-center gap-3 px-2 text-center">
                <Sparkles className="size-5 opacity-40" />
                <div>
                  <p className="text-[12px] font-medium">
                    {draftMode ? "当前无内容,让 AI 帮你起草" : "围绕当前内容连续追问"}
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed opacity-80">
                    {draftMode
                      ? "直接说明想写什么,回复可一键插入正文,会话不写入笔记文件。"
                      : "回复可一键插入或替换回正文,会话不写入笔记文件。"}
                  </p>
                </div>
                {quickPrompts.length > 0 && (
                  <div className="flex flex-wrap justify-center gap-1.5">
                    {quickPrompts.map((p) => (
                      <button
                        key={p}
                        type="button"
                        className="bg-settings-group hover:bg-settings-group-hover cursor-pointer rounded-lg px-2.5 py-1 text-[11px] transition-colors"
                        onClick={() => {
                          setDraft(p);
                          void send(p);
                        }}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              messages.map((m, index) => {
                const prevMsg = messages[index - 1];
                const anchorChanged =
                  Boolean(prevMsg?.anchorKey) &&
                  Boolean(m.anchorKey) &&
                  prevMsg.anchorKey !== m.anchorKey;
                // 等待首字时只显示一行纯文字状态,不套气泡底(主流 AI 工具的思考态)
                const waiting =
                  m.role === "assistant" && m.pending && !m.text && !m.reasoning;
                return (
                <Fragment key={m.id}>
                  {anchorChanged && (
                    <div className="text-muted-foreground/60 flex items-center gap-2 px-1 text-[10px]">
                      <span className="h-px flex-1 bg-current opacity-20" />
                      上下文已切换，此前对话不再计入上文
                      <span className="h-px flex-1 bg-current opacity-20" />
                    </div>
                  )}
                <div
                  className={cn("flex flex-col gap-1", m.role === "user" ? "items-end" : "items-start")}
                >
                  {!waiting && (
                    <div
                      className={cn(
                        "max-w-[92%] rounded-2xl px-3 py-2 text-[12px] leading-relaxed",
                        m.role === "user"
                          ? "bg-selection text-foreground"
                          : m.error
                            ? "bg-destructive/10 text-destructive"
                            : "bg-settings-group text-foreground",
                      )}
                    >
                      {m.role === "assistant" && m.reasoning && (
                        <AiThought
                          text={m.reasoning}
                          streaming={Boolean(m.pending)}
                          ms={m.reasoningMs}
                        />
                      )}
                      {m.role === "assistant" && m.error ? (
                        <ChatErrorBody text={m.text} />
                      ) : m.pending ? (
                        m.text ? (
                          <ChatMarkdown text={m.text} streaming />
                        ) : null
                      ) : m.role === "assistant" ? (
                        <ChatMarkdown text={m.text} />
                      ) : (
                        <span className="whitespace-pre-wrap">{m.text}</span>
                      )}
                    </div>
                  )}
                  {m.role === "user" ? (
                    <span className="text-muted-foreground/70 px-1 text-[10px] tabular-nums">
                      {formatChatTime(m.createdAt)}
                    </span>
                  ) : m.error ? (
                    <div className="flex flex-wrap items-center gap-1 px-1">
                      <span className="text-muted-foreground/70 text-[10px] tabular-nums">
                        {formatChatTime(m.createdAt)}
                      </span>
                      {m.id === lastAssistantId && (
                        <button
                          type="button"
                          disabled={running}
                          className="text-muted-foreground hover:bg-settings-group-hover hover:text-foreground flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] disabled:opacity-35"
                          onClick={() => void retryMessage(m)}
                        >
                          <RefreshCw className="size-3" />
                          重试
                        </button>
                      )}
                    </div>
                  ) : m.pending ? (
                    <div className="flex items-center px-1 py-0.5">
                      <span
                        className="ai-status-text text-[12px] leading-none"
                        role="status"
                        aria-live="polite"
                      >
                        {m.text ? "生成中…" : m.reasoning ? "深度思考中…" : "思考中…"}
                      </span>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-1 px-1">
                      <span className="text-muted-foreground/70 text-[10px] tabular-nums">
                        {formatChatTime(m.createdAt)}
                      </span>
                      {m.stopped && (
                        <span className="text-muted-foreground/70 text-[10px]">已停止生成</span>
                      )}
                      {!m.pending && (
                        <>
                          {m.writable === false ? (
                            <span className="text-muted-foreground/70 text-[10px]">与笔记内容无关,仅可复制</span>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="text-muted-foreground hover:bg-settings-group-hover hover:text-foreground ml-auto flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px]"
                                onClick={() => void applyMessage(m, "insert")}
                              >
                                <Plus className="size-3" />
                                插入
                              </button>
                              <button
                                type="button"
                                disabled={!(m.anchor ?? anchor).range}
                                title={(m.anchor ?? anchor).range ? "替换生成时的锚定内容" : "全文上下文不支持替换"}
                                className="text-muted-foreground hover:bg-settings-group-hover hover:text-foreground flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] disabled:opacity-35"
                                onClick={() => void applyMessage(m, "replace")}
                              >
                                <CornerDownLeft className="size-3" />
                                替换
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            className={cn(
                              "text-muted-foreground hover:bg-settings-group-hover hover:text-foreground flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px]",
                              m.writable === false && "ml-auto",
                            )}
                            onClick={() => void applyMessage(m, "copy")}
                          >
                            {copiedId === m.id ? <Check className="size-3" /> : <Copy className="size-3" />}
                            仅复制
                          </button>
                          {m.truncated && (
                            <button
                              type="button"
                              disabled={running}
                              title="输出达到上限，继续生成余下内容"
                              className="text-primary hover:bg-settings-group-hover flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] disabled:opacity-35"
                              onClick={() => void send("请接着上文继续输出，不要重复已写内容。")}
                            >
                              继续写
                            </button>
                          )}
                          {m.id === lastAssistantId && !m.applied && !running && (
                            <button
                              type="button"
                              title="用同一提问与上下文重新生成"
                              className="text-muted-foreground hover:bg-settings-group-hover hover:text-foreground flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px]"
                              onClick={() => void regenerateMessage(m)}
                            >
                              <RefreshCw className="size-3" />
                              重新生成
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )}
                  {writeRecords[m.id] && (
                    <div className="bg-settings-group flex items-center gap-1 rounded-lg px-1.5 py-1">
                      <span className="text-muted-foreground/70 px-1 text-[10px]">已写入</span>
                      <button
                        type="button"
                        className="text-muted-foreground hover:bg-settings-group-hover hover:text-foreground flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px]"
                        onClick={() => setDiffMsgId(m.id)}
                      >
                        <GitCompareArrows className="size-3" />
                        对比
                      </button>
                      <button
                        type="button"
                        className="text-muted-foreground hover:bg-settings-group-hover hover:text-foreground flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px]"
                        onClick={() => undoWrite(m.id)}
                      >
                        <Undo2 className="size-3" />
                        撤销
                      </button>
                    </div>
                  )}
                </div>
                </Fragment>
                );
              })
            )}
            </div>
            {!atBottom && messages.length > 0 && (
              <button
                type="button"
                aria-label="回到底部"
                className="bg-settings-group-hover text-foreground hover:bg-settings-control-hover absolute bottom-2 left-1/2 z-10 flex -translate-x-1/2 cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium shadow-sm"
                onClick={scrollToBottom}
              >
                <ArrowDown className="size-3" />
                回到底部
              </button>
            )}
          </div>

          {/* 输入区 */}
          <div className="bg-settings-group focus-within:ring-ring/35 rounded-xl p-2 transition-shadow focus-within:ring-2">
            <textarea
              ref={inputRef}
              rows={1}
              value={draft}
              aria-label="向 AI 提问"
              placeholder={
                draftMode
                  ? "描述想写什么,例如「起草一份项目周报」…"
                  : scope === "doc"
                    ? "对整篇文档提问或要求总结…"
                    : "就当前内容提问或要求改写…"
              }
              className="placeholder:text-muted-foreground/60 text-foreground max-h-28 w-full resize-none overflow-y-auto bg-transparent text-[12px] leading-relaxed outline-none"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  // 生成中仍可继续写下一个问题,但不抢先发送(Esc 或「停止」可中断)
                  if (!running) void send();
                }
              }}
            />
            <div className="mt-1 flex items-center justify-between">
              <span
                className="bg-editor text-muted-foreground inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px]"
                title="当前提问的作用范围,可在上方「上下文」切换"
              >
                <span className="text-foreground font-medium">{AI_CHAT_SCOPE_LABEL[scope]}</span>
                {anchor.text ? "" : draftMode ? " · 起草" : " · 无内容"}
              </span>
              {running ? (
                <button
                  type="button"
                  aria-label="停止生成"
                  title="停止生成（Esc）"
                  className="bg-secondary text-foreground hover:bg-settings-group-hover flex size-6 cursor-pointer items-center justify-center rounded-lg"
                  onClick={() => void cancel()}
                >
                  <Square className="size-3 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  aria-label="发送"
                  disabled={!draft.trim()}
                  className="bg-primary text-primary-foreground flex size-6 cursor-pointer items-center justify-center rounded-lg disabled:opacity-35"
                  onClick={() => void send()}
                >
                  <ArrowUp className="size-3.5" />
                </button>
              )}
            </div>
          </div>
        </>
      )}
      </div>
      {diffMsgId && writeRecords[diffMsgId] && (
        <WriteDiffDialog
          open
          onOpenChange={(v) => !v && setDiffMsgId(null)}
          beforeText={writeRecords[diffMsgId].beforeText}
          afterText={writeRecords[diffMsgId].afterText}
          onUndo={() => undoWrite(diffMsgId)}
        />
      )}
    </>
  );
}
