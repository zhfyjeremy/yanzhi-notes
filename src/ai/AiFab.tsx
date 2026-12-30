import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * 右下角 AI 悬浮入口(可拖拽):
 * - 实心主色圆钮,在浅色编辑区/右栏上都保持清晰对比
 * - 光标语义:常态 pointer(主用途是点击),仅真正拖动超过阈值后才变 grabbing(手抓);
 *   可拖动能力通过 title/aria-label 说明,避免一悬停就暗示"只能拖"
 * - 拖拽与点击分离:移动超过阈值视为拖动,不触发面板展开
 * - 位置写入 localStorage,并随窗口尺寸收缩回夹,避免跑出可视区
 */

const SIZE = 40;
const EDGE = 12;
const DRAG_THRESHOLD = 4;
const STORAGE_KEY = "yanzhi.ai-fab-pos";

type Pos = { x: number; y: number };

function clamp(x: number, y: number): Pos {
  const maxX = Math.max(EDGE, window.innerWidth - SIZE - EDGE);
  const maxY = Math.max(EDGE, window.innerHeight - SIZE - EDGE);
  return {
    x: Math.min(Math.max(EDGE, x), maxX),
    y: Math.min(Math.max(EDGE, y), maxY),
  };
}

function defaultPos(open: boolean): Pos {
  // 面板展开时默认位置上移,避免压住底部输入框;用户拖过的位置始终尊重
  const bottomGap = open ? 116 : 60;
  return clamp(window.innerWidth - SIZE - 24, window.innerHeight - SIZE - bottomGap);
}

function loadPos(): { pos: Pos; custom: boolean } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<Pos>;
      if (typeof p.x === "number" && typeof p.y === "number" && Number.isFinite(p.x) && Number.isFinite(p.y)) {
        return { pos: clamp(p.x, p.y), custom: true };
      }
    }
  } catch {
    // 忽略损坏的本地位置
  }
  return { pos: defaultPos(false), custom: false };
}

export function AiFab({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const [pos, setPos] = useState<Pos>(() => loadPos().pos);
  const [custom, setCustom] = useState(() => loadPos().custom);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    last: Pos;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);

  useEffect(() => {
    if (!custom) setPos(defaultPos(open));
  }, [open, custom]);

  useEffect(() => {
    const onResize = () => setPos((cur) => (custom ? clamp(cur.x, cur.y) : defaultPos(open)));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [custom, open]);

  const onPointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      originX: pos.x,
      originY: pos.y,
      last: pos,
      moved: false,
    };
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    if (!d.moved) {
      d.moved = true;
      setDragging(true);
    }
    const next = clamp(d.originX + dx, d.originY + dy);
    d.last = next;
    setPos(next);
  };

  const endDrag = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // 指针已释放
    }
    if (d.moved) {
      suppressClickRef.current = true;
      setCustom(true);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(d.last));
      } catch {
        // 忽略存储配额错误
      }
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    }
  };

  return (
    <button
      type="button"
      aria-label={`${open ? "收起" : "展开"} AI 助手（可拖动调整位置）`}
      aria-pressed={open}
      title={dragging ? "松开以放置" : `点击${open ? "收起" : "展开"} AI 助手 · 可拖动调整位置`}
      style={{ left: pos.x, top: pos.y }}
      className={cn(
        "bg-primary text-primary-foreground absolute z-30 flex size-10 cursor-pointer touch-none items-center justify-center rounded-full transition-[transform,box-shadow,filter] active:scale-95",
        dragging
          ? "scale-105 cursor-grabbing shadow-[0_16px_36px_-8px_color-mix(in_oklab,var(--foreground)_48%,transparent)]"
          : "shadow-[0_10px_28px_-8px_color-mix(in_oklab,var(--foreground)_38%,transparent)] hover:brightness-[1.05]",
      )}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onClick={() => {
        if (suppressClickRef.current) return;
        onToggle();
      }}
    >
      <Sparkles className="size-[18px]" strokeWidth={1.8} />
    </button>
  );
}
