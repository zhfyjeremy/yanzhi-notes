/**
 * 文档装载骨架:按真实文档结构画出「图标+标题 / 正文段 / 代码卡 / 次段 / 引用块」轮廓,
 * 只走 design tokens(bg-muted / bg-editor / bg-primary 等),配 yz-veil-breathe 错峰慢呼吸。
 * 用于真正慢速读盘与大文档解析,普通/缓存命中的文档切换不使用。
 */
export function DocSkeleton({ className = "" }: { className?: string }) {
  return (
    <div className={`editor-column mx-auto w-full px-16 ${className}`} aria-hidden="true">
      {/* 标题行:图标方块 + 标题条 */}
      <div className="flex items-center gap-3">
        <div className="yz-veil-breathe bg-muted size-8 shrink-0 rounded-lg" />
        <div className="yz-veil-breathe bg-muted h-7 w-3/5 rounded-md" />
      </div>

      {/* 第一段 */}
      <div className="mt-8 space-y-3">
        <div
          className="yz-veil-breathe bg-muted/75 h-3.5 w-11/12 rounded-md"
          style={{ animationDelay: "100ms" }}
        />
        <div
          className="yz-veil-breathe bg-muted/70 h-3.5 w-full rounded-md"
          style={{ animationDelay: "180ms" }}
        />
        <div
          className="yz-veil-breathe bg-muted/55 h-3.5 w-2/3 rounded-md"
          style={{ animationDelay: "260ms" }}
        />
      </div>

      {/* 代码卡轮廓:外块呼吸,内嵌两行略深/略浅的代码线(用 --editor 对比保证深浅色可见) */}
      <div
        className="yz-veil-breathe bg-muted/65 mt-7 h-28 w-full rounded-lg p-4"
        style={{ animationDelay: "340ms" }}
      >
        <div className="bg-editor/75 h-2.5 w-3/5 rounded-full" />
        <div className="bg-editor/60 mt-3 h-2.5 w-4/5 rounded-full" />
        <div className="bg-editor/50 mt-3 h-2.5 w-2/5 rounded-full" />
      </div>

      {/* 第二段 */}
      <div className="mt-7 space-y-3">
        <div
          className="yz-veil-breathe bg-muted/70 h-3.5 w-4/5 rounded-md"
          style={{ animationDelay: "440ms" }}
        />
        <div
          className="yz-veil-breathe bg-muted/50 h-3.5 w-3/5 rounded-md"
          style={{ animationDelay: "520ms" }}
        />
      </div>

      {/* 引用块轮廓:左侧细色条 + 浅主色底 */}
      <div
        className="yz-veil-breathe border-primary/20 bg-primary/5 mt-7 flex h-11 w-full items-center rounded-r-lg border-l-2 px-4"
        style={{ animationDelay: "620ms" }}
      >
        <div className="bg-primary/15 h-2.5 w-2/3 rounded-full" />
      </div>
    </div>
  );
}
