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
      window.open(`${window.location.pathname}#/changelog`, "_blank", "width=760,height=720");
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
    <div className="bg-editor text-foreground flex h-screen flex-col overflow-hidden">
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[560px] space-y-8 px-7 py-10">
          <header className="flex flex-col items-center text-center">
            <img
              src={appIcon}
              alt="砚知图标"
              className="size-24 shrink-0 drop-shadow-[0_10px_24px_color-mix(in_oklab,var(--foreground)_18%,transparent)]"
              width={96}
              height={96}
            />
            <h1 className="mt-4 text-[26px] leading-8 font-semibold tracking-[-0.02em]">砚知</h1>
            <p className="text-muted-foreground mt-1 text-[13px]">一方砚,存所知。</p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <span className="bg-settings-group text-muted-foreground rounded-full px-2.5 py-1 text-[11px] tabular-nums">
                版本 v{APP_VERSION}
              </span>
              <Button size="sm" variant="secondary" onClick={openChangelog}>
                查看更新日志
              </Button>
            </div>
          </header>

          <p className="text-muted-foreground text-center text-[13px] leading-6">
            「砚」为落笔之器,「知」为所积之识。砚知把笔记存进你电脑上的文件夹:文档是标准
            Markdown,双链串联所思,复制整个文件夹即完成备份。
          </p>

          <section className="space-y-2">
            <div className="px-1">
              <h2 className="text-muted-foreground text-[12px] font-medium">产品边界</h2>
              <p className="text-muted-foreground/75 mt-0.5 text-[11px]">
                本地优先不是封闭:联网能力都由你的配置和内容显式触发
              </p>
            </div>
            <div className="bg-settings-group divide-settings-separator divide-y overflow-hidden rounded-xl">
              {productRules.map((rule) => (
                <div
                  key={rule.label}
                  className="flex items-center justify-between gap-4 px-4 py-3 text-[13px]"
                >
                  <span className="text-foreground shrink-0">{rule.label}</span>
                  <span
                    className="text-muted-foreground max-w-[68%] truncate text-xs"
                    title={rule.value}
                  >
                    {rule.value}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-2">
            <div className="px-1">
              <h2 className="text-muted-foreground text-[12px] font-medium">能力概览</h2>
              <p className="text-muted-foreground/75 mt-0.5 text-[11px]">当前版本已包含的核心能力</p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {capabilities.map((item) => (
                <div key={item.title} className="bg-settings-group rounded-xl p-3.5">
                  <div className="text-foreground text-[13px] font-medium">{item.title}</div>
                  <p className="text-muted-foreground mt-1 text-[11px] leading-4">{item.detail}</p>
                </div>
              ))}
            </div>
          </section>

          <p className="text-muted-foreground/70 pb-2 text-center text-[11px]">© 2026 砚知</p>
        </div>
      </main>
    </div>
  );
}
