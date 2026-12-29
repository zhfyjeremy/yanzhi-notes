import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/core";
import MarkdownIt from "markdown-it";
import {
  ArrowUp,
  Check,
  ChevronDown,
  Copy,
  CornerDownLeft,
  Maximize2,
  Minimize2,
  Plus,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import type { AppSettings } from "../settings";
import { aiChat, cancelAi, hostOfBaseUrl } from "./client";
import { applyAiMarkdown, copyAiText } from "./apply";
import {
  AI_CHAT_MAX_CONTEXT,
  AI_CHAT_SCOPE_LABEL,
  buildChatPrompt,
  formatChatTime,
  isBoundaryReply,
  isOffTopicQuestion,
  resolveChatAnchor,
  suggestQuickPrompts,
  type AiChatAnchor,
  type AiChatScope,
  type AiChatTurn,
} from "./chat-context";
import { LoadingDots } from "./LoadingDots";
import { Hint } from "@/components/hint";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * 右侧 AI 面板(PRD §7.8 辅助项·可交互原型):
 * - 锚定当前选区 / 段落 / 文档,发送前明示将发送的范围与字数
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
  /** 生成时的上下文锚点:光标后续移动不会让旧回复的「替换」错位 */
  anchor?: { scope: AiChatScope; range: { from: number; to: number } | null };
  /** 非写作类提问或边界说明不提供「插入 / 替换」,避免污染正文 */
  writable?: boolean;
}

/** 仅用于气泡展示,禁用原始 HTML 避免把模型输出当 HTML 执行 */
const bubbleMd = new MarkdownIt({ html: false, breaks: true, linkify: false });

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/** 按文档暂存内存会话:切文档或收起面板再打开都不丢,不落盘、关闭应用即清空 */
const sessionsByDoc = new Map<string, { messages: ChatMessage[]; draft: string }>();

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
  const [scope, setScope] = useState<AiChatScope>(() =>
    editor.state.selection.empty ? "block" : "selection",
  );
  const [anchor, setAnchor] = useState<AiChatAnchor>(() =>
    resolveChatAnchor(editor, editor.state.selection.empty ? "block" : "selection"),
  );
  const [messages, setMessages] = useState<ChatMessage[]>(
    () => sessionsByDoc.get(docKey)?.messages ?? [],
  );
  const [draft, setDraft] = useState(() => sessionsByDoc.get(docKey)?.draft ?? "");
  const [running, setRunning] = useState(false);
  const [confirmDoc, setConfirmDoc] = useState(false);
  const [showContext, setShowContext] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  /** 点击「当前选区」但无选区时,在按钮上方弹出的红色气泡位置 */
  const [selectionHint, setSelectionHint] = useState<{ left: number; top: number } | null>(null);
  const reqRef = useRef<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const activeDocKeyRef = useRef(docKey);
  const hintTimerRef = useRef<number | null>(null);

  const clearSelectionHint = () => {
    if (hintTimerRef.current !== null) {
      window.clearTimeout(hintTimerRef.current);
      hintTimerRef.current = null;
    }
    setSelectionHint(null);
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
    activeDocKeyRef.current = docKey;
    const id = reqRef.current;
    if (id) void cancelAi(id).catch(() => {});
    reqRef.current = null;
    const saved = sessionsByDoc.get(docKey);
    clearSelectionHint();
    const nextScope = editor.state.selection.empty ? "block" : "selection";
    setScope(nextScope);
    setAnchor(resolveChatAnchor(editor, nextScope));
    setMessages(saved?.messages ?? []);
    setDraft(saved?.draft ?? "");
    setRunning(false);
    setConfirmDoc(false);
    setShowContext(false);
    onRunningHostChange(null);
    // 仅在文档身份变化时切换
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docKey]);

  useEffect(() => () => {
    if (reqRef.current) void cancelAi(reqRef.current).catch(() => {});
    if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
    onRunningHostChange(null);
    // 卸载即停止请求
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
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
          : resolveChatAnchor(editor, scope);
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
  }, [editor, scope, running]);

  const turns = useMemo<AiChatTurn[]>(
    () =>
      messages
        .filter((m) => !m.pending && !m.error)
        .map((m) => ({ role: m.role, text: m.text })),
    [messages],
  );

  const changeScope = (next: AiChatScope, trigger?: HTMLElement) => {
    // 无选区时也允许选中「当前选区」,并在按钮上方弹红色气泡引导,避免看起来像点不动
    const resolved: AiChatAnchor =
      next === "selection" && editor.state.selection.empty
        ? { scope: "selection", text: "", range: null }
        : resolveChatAnchor(editor, next);
    setScope(resolved.scope);
    setAnchor(resolved);
    setConfirmDoc(false);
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

  const refreshAnchor = () => {
    const resolved: AiChatAnchor =
      scope === "selection" && editor.state.selection.empty
        ? { scope: "selection", text: "", range: null }
        : resolveChatAnchor(editor, scope);
    setScope(resolved.scope);
    setAnchor(resolved);
    clearSelectionHint();
    onToast(
      resolved.text
        ? `已更新上下文:${AI_CHAT_SCOPE_LABEL[resolved.scope]} ${resolved.text.length} 字`
        : "尚未选中文字,请先在正文中拖选一段",
    );
  };

  const send = async (questionOverride?: string, skipDocConfirm = false) => {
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
      const { selection, doc } = editor.state;
      if (!selection.empty) {
        activeAnchor = {
          scope: "selection",
          text: doc.textBetween(selection.from, selection.to, "\n").slice(0, AI_CHAT_MAX_CONTEXT),
          range: { from: selection.from, to: selection.to },
        };
        setScope("selection");
        setAnchor(activeAnchor);
      }
    }
    if (!activeAnchor.text) {
      onToast(
        scope === "selection"
          ? "请先选中文字,或切换为「当前段落」"
          : "当前没有可用内容,请先在正文中输入文字",
      );
      return;
    }
    // 全文发送须二次确认(PRD §7.8 隐私契约)
    if (activeAnchor.scope === "doc" && !skipDocConfirm) {
      setConfirmDoc(true);
      return;
    }
    setConfirmDoc(false);
    setDraft("");
    const requestId = uid();
    const assistantId = uid();
    const history = turns;
    const prompt = buildChatPrompt(activeAnchor, history, question);
    const host = hostOfBaseUrl(settings.aiBaseUrl);
    const writable = !isOffTopicQuestion(question);
    const createdAt = Date.now();

    setMessages((prev) => [
      ...prev,
      { id: uid(), role: "user", text: question, createdAt },
      {
        id: assistantId,
        role: "assistant",
        text: "",
        createdAt,
        pending: true,
        anchor: { scope: activeAnchor.scope, range: activeAnchor.range },
        writable,
      },
    ]);
    setRunning(true);
    reqRef.current = requestId;
    onRunningHostChange(host);

    try {
      const text = await aiChat({
        baseUrl: settings.aiBaseUrl,
        model: settings.aiModel,
        system: prompt.system,
        user: prompt.user,
        temperature: settings.aiTemperature,
        maxTokens: settings.aiMaxTokens,
        requestId,
      });
      if (reqRef.current !== requestId) return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? { ...m, text, pending: false, writable: writable && !isBoundaryReply(text) }
            : m,
        ),
      );
    } catch (e) {
      if (reqRef.current !== requestId) return;
      const msg = e instanceof Error ? e.message : String(e);
      if (msg === "已取消") {
        setMessages((prev) => prev.filter((m) => m.id !== assistantId));
      } else {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, text: msg, pending: false, error: true } : m,
          ),
        );
      }
      if (msg.includes("未配置") || msg.includes("Key")) onNeedSettings();
    } finally {
      if (reqRef.current === requestId) {
        reqRef.current = null;
        setRunning(false);
        onRunningHostChange(null);
      }
    }
  };

  const cancel = async () => {
    const id = reqRef.current;
    if (id) await cancelAi(id).catch(() => {});
    reqRef.current = null;
    setRunning(false);
    onRunningHostChange(null);
    setMessages((prev) => prev.filter((m) => !m.pending));
  };

  useEffect(() => {
    if (cancelRef) cancelRef.current = () => void cancel();
  });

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
    if (mode === "insert") {
      const pos = Math.min(msgAnchor.range?.to ?? editor.state.selection.to, editor.state.doc.content.size);
      editor.chain().focus().setTextSelection(pos).run();
    }
    applyAiMarkdown(editor, msg.text, mode, mode === "replace" ? msgAnchor.range ?? undefined : undefined, {
      blockApply: true,
    });
    onToast(mode === "insert" ? "已插入正文" : "已替换锚定内容");
  };

  const selectionEmpty = scope === "selection" && !anchor.text;
  const quickPrompts = useMemo(() => suggestQuickPrompts(anchor), [anchor]);

  // 底部留出悬浮入口的位置,避免遮挡输入区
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
      <div className="yz-ai-panel-in flex h-full min-h-0 flex-col gap-2.5 px-2.5 pt-2.5 pb-2.5">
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
              <Hint label={wide ? "恢复聊天宽度" : "加宽聊天面板"}>
                <Button
                  type="button"
                  variant="secondary"
                  size="icon-sm"
                  className="size-6 shrink-0"
                  onClick={onToggleWide}
                >
                  {wide ? <Minimize2 className="size-3" /> : <Maximize2 className="size-3" />}
                </Button>
              </Hint>
            </div>

            <div className="mt-2 flex items-center gap-1">
              <span className="text-muted-foreground text-[11px] tabular-nums">
                {anchor.text ? `将发送 ${anchor.text.length} 字` : selectionEmpty ? "尚未选中文字" : "暂无可用上下文"}
              </span>
              <button
                type="button"
                title="刷新上下文"
                aria-label="刷新上下文"
                disabled={running}
                className="text-muted-foreground hover:bg-settings-group-hover hover:text-foreground flex size-5 cursor-pointer items-center justify-center rounded-md disabled:opacity-40"
                onClick={refreshAnchor}
              >
                <RefreshCw className="size-3" />
              </button>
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
                  {showContext
                    ? anchor.text || "（空）"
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
                : scope === "doc"
                  ? "发送当前文档全文,需二次确认"
                  : "点击正文其他位置,上下文会自动跟随"}
          </p>

          {/* 全文发送二次确认 */}
          {confirmDoc && (
            <div className="bg-destructive/10 rounded-xl px-3 py-2.5 text-[11px]">
              <p className="text-destructive font-medium">
                将发送当前文档全文({anchor.text.length} 字)到你填写的服务商,确认继续?
              </p>
              <div className="mt-2 flex justify-end gap-1.5">
                <button
                  type="button"
                  className="bg-secondary cursor-pointer rounded-lg px-2.5 py-1 text-[11px]"
                  onClick={() => setConfirmDoc(false)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="bg-destructive text-destructive-foreground cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-medium"
                  onClick={() => void send(undefined, true)}
                >
                  确认发送
                </button>
              </div>
            </div>
          )}

          {/* 消息流 */}
          <div ref={listRef} className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-0.5">
            {messages.length === 0 ? (
              <div className="text-muted-foreground flex flex-1 flex-col items-center justify-center gap-3 px-2 text-center">
                <Sparkles className="size-5 opacity-40" />
                <div>
                  <p className="text-[12px] font-medium">围绕当前内容连续追问</p>
                  <p className="mt-1 text-[11px] leading-relaxed opacity-80">
                    回复可一键插入或替换回正文,会话不写入笔记文件。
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
                          inputRef.current?.focus();
                        }}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={cn("flex flex-col gap-1", m.role === "user" ? "items-end" : "items-start")}
                >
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
                    {m.pending ? (
                      <span className="flex items-center gap-1.5 text-[11px]">
                        <LoadingDots />
                        正在生成…
                      </span>
                    ) : m.role === "assistant" && !m.error ? (
                      <div
                        className="ai-chat-md"
                        dangerouslySetInnerHTML={{ __html: bubbleMd.render(m.text) }}
                      />
                    ) : (
                      <span className="whitespace-pre-wrap">{m.text}</span>
                    )}
                  </div>
                  {m.role === "user" ? (
                    <span className="text-muted-foreground/70 px-1 text-[10px] tabular-nums">
                      {formatChatTime(m.createdAt)}
                    </span>
                  ) : (
                    <div className="flex items-center gap-1 px-1">
                      <span className="text-muted-foreground/70 text-[10px] tabular-nums">
                        {formatChatTime(m.createdAt)}
                      </span>
                      {!m.pending && !m.error && (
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
                        </>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          {/* 输入区 */}
          <div className="bg-settings-control focus-within:ring-ring/35 rounded-xl p-2 transition-shadow focus-within:ring-2">
            <textarea
              ref={inputRef}
              rows={1}
              value={draft}
              disabled={running}
              aria-label="向 AI 提问"
              placeholder={scope === "doc" ? "对整篇文档提问或要求总结…" : "就当前内容提问或要求改写…"}
              className="placeholder:text-muted-foreground/60 text-foreground max-h-28 w-full resize-none overflow-y-auto bg-transparent text-[12px] leading-relaxed outline-none disabled:opacity-50"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <div className="mt-1 flex items-center justify-between">
              <span
                className="bg-settings-group text-muted-foreground inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px]"
                title="当前提问的作用范围,可在上方「上下文」切换"
              >
                <span className="text-foreground font-medium">{AI_CHAT_SCOPE_LABEL[scope]}</span>
                {anchor.text ? `· ${anchor.text.length} 字` : "· 无内容"}
              </span>
              {running ? (
                <button
                  type="button"
                  className="bg-secondary cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-medium"
                  onClick={() => void cancel()}
                >
                  停止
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
    </>
  );
}
