import { Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import appIcon from "../../src-tauri/icons/icon.png";
import { useSettings } from "../settings";
import { APP_VERSION } from "../version";
import { isTauriEnv } from "./backend";

/** 关于独立窗口(hash 路由 #/about):入口在应用菜单 / 帮助菜单 */
export function AboutWindow() {
  useSettings();

  const openChangelog = () => {
    if (isTauriEnv()) {
      void import("@tauri-apps/api/core").then(({ invoke }) =>
        invoke("open_aux_window", { label: "changelog", tab: null }).catch((e) => console.error(e)),
      );
    } else {
      window.open(`${window.location.pathname}#/changelog`, "_blank", "width=700,height=680");
    }
  };

  const productRules = [
    { label: "本地优先", value: "默认离线;文档与资产保存在本机文件夹" },
    { label: "开放格式", value: "标准 Markdown + assets 相对路径" },
    { label: "数据自持", value: "无账号、不上云;复制文件夹即完成备份" },
    {
      label: "联网边界",
      value: "AI 仅 BYOK,未开启/未使用不发起 AI 请求;外链图片按用户内容显式加载",
    },
  ];

  const capabilities = [
    { title: "Markdown 编辑", detail: "GFM、代码块、任务列表与高亮语法" },
    { title: "知识网络", detail: "Wiki 双链、反向链接与全文检索" },
    { title: "富内容", detail: "表格、公式、Mermaid 与 Raw HTML" },
    { title: "资源管理", detail: "本地图片、附件与冗余资源清理" },
    { title: "版本安全", detail: "自动快照、历史对比与回收站" },
    { title: "多格式导出", detail: "Markdown、离线 HTML、PDF 与 Word" },
    { title: "效率工具", detail: "模板、标签、批量操作与目录树管理" },
    { title: "可选 AI", detail: "BYOK 配置与写作辅助,默认关闭" },
  ];

  return (
    <div className="bg-background text-foreground flex h-screen flex-col overflow-hidden">
      <header className="border-border-subtle bg-sidebar/80 shrink-0 border-b px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="bg-primary/10 text-primary flex size-9 shrink-0 items-center justify-center rounded-xl">
            <Info className="size-4.5" />
          </span>
          <div className="min-w-0">
            <h1 className="text-base font-semibold">关于</h1>
            <p className="text-muted-foreground mt-0.5 text-xs">查看版本、产品边界与当前能力范围</p>
          </div>
        </div>
      </header>

      <main className="bg-editor min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-xl space-y-5 px-6 py-6">
          <div className="border-border-subtle bg-background flex items-center gap-4 rounded-xl border p-4">
            <img
              src={appIcon}
              alt="砚知图标"
              className="size-16 shrink-0 drop-shadow-sm"
              width={64}
              height={64}
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-lg leading-none font-semibold">砚知</span>
                <span className="bg-hover text-muted-foreground rounded-full px-2 py-0.5 text-[11px] tabular-nums">
                  v{APP_VERSION}
                </span>
              </div>
              <p className="text-muted-foreground mt-2 text-sm">一方砚,存所知。</p>
              <div className="mt-3">
                <Button size="sm" variant="outline" onClick={openChangelog}>
                  查看更新日志
                </Button>
              </div>
            </div>
          </div>

          <p className="text-muted-foreground text-sm leading-6">
            「砚」为落笔之器,「知」为所积之识。砚知把笔记存进你电脑上的文件夹:文档是标准
            Markdown,双链串联所思,复制整个文件夹即完成备份。
          </p>

          <section className="space-y-2">
            <div>
              <h2 className="text-foreground text-xs font-medium">产品边界</h2>
              <p className="text-muted-foreground/70 mt-0.5 text-[11px]">
                本地优先不是封闭:联网能力都由你的配置和内容显式触发
              </p>
            </div>
            <div className="divide-border-subtle border-border-subtle divide-y overflow-hidden rounded-lg border">
              {productRules.map((rule) => (
                <div key={rule.label} className="flex items-center justify-between gap-4 px-3 py-2.5">
                  <span className="text-foreground shrink-0 text-xs">{rule.label}</span>
                  <span className="text-muted-foreground max-w-[65%] truncate text-xs" title={rule.value}>
                    {rule.value}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-2">
            <div>
              <h2 className="text-foreground text-xs font-medium">能力概览</h2>
              <p className="text-muted-foreground/70 mt-0.5 text-[11px]">当前版本已包含的核心能力</p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {capabilities.map((item) => (
                <div
                  key={item.title}
                  className="border-border-subtle bg-background rounded-lg border p-3"
                >
                  <div className="text-foreground text-xs font-medium">{item.title}</div>
                  <p className="text-muted-foreground mt-1 text-[11px] leading-4">{item.detail}</p>
                </div>
              ))}
            </div>
          </section>

          <p className="text-muted-foreground/70 text-center text-[11px]">© 2026 砚知</p>
        </div>
      </main>
    </div>
  );
}
