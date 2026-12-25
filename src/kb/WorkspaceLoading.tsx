import appIcon from "../../src-tauri/icons/icon.png";
import { DocSkeleton } from "../components/doc-skeleton";

/**
 * 开库/首启装载态：树、上次文档和滚动位置是一个整体状态，未落定前不渲染
 * 默认空文档，避免“先出现未命名文档，再跳到上次文档”的闪变。
 * 骨架与文档装载共用 DocSkeleton,从开库到正文呈现是同一套视觉语言。
 */
export function WorkspaceLoading({ message = "正在打开知识库…" }: { message?: string }) {
  return (
    <main className="app-shell bg-editor text-foreground h-screen">
      <div className="shell-main flex h-full gap-3 px-3 py-3">
        <aside
          aria-hidden="true"
          className="shell-panel bg-sidebar hidden w-[248px] shrink-0 rounded-2xl p-3 sm:block"
        >
          <div className="yz-veil-breathe bg-muted mb-4 h-7 w-28 rounded-md" />
          <div className="space-y-3">
            {[86, 72, 92, 64, 80, 70].map((width, i) => (
              <div
                key={i}
                className="yz-veil-breathe bg-muted/70 h-4 rounded-md"
                style={{ width: `${width}%`, animationDelay: `${i * 90}ms` }}
              />
            ))}
          </div>
        </aside>

        <section
          role="status"
          aria-busy="true"
          aria-live="polite"
          className="shell-panel bg-editor relative flex min-w-0 flex-1 flex-col justify-center"
        >
          <div className="pointer-events-none absolute top-10 inset-x-0 z-10 flex flex-col items-center text-center">
            <img
              src={appIcon}
              alt=""
              aria-hidden
              className="size-10 rounded-xl opacity-80"
            />
            <p className="text-foreground/80 mt-2.5 text-xs font-medium">{message}</p>
            <p className="text-muted-foreground/80 mt-1 text-xs">正在恢复目录、上次文档和阅读位置</p>
          </div>
          <DocSkeleton />
        </section>
      </div>
    </main>
  );
}
