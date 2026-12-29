import { useEffect, useState } from "react";
import { CheckSquare2, HardDrive, LoaderCircle, Square, Trash2 } from "lucide-react";
import { kbBackend } from "./backend";
import { unReferencedAssets } from "./assets";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface AssetCleanupDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  root: string | null;
}

export function AssetCleanupDialog({ open, onOpenChange, root }: AssetCleanupDialogProps) {
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [assets, setAssets] = useState<string[]>([]);
  const [unused, setUnused] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState("");
  const [confirming, setConfirming] = useState(false);

  const scan = async () => {
    if (!root) return;
    setScanning(true);
    setNotice("");
    setSelected(new Set());
    try {
      const [docs, trashDocs, allAssets] = await Promise.all([
        kbBackend.readAllDocs(root),
        kbBackend.readAllTrashDocs(root),
        kbBackend.listAssets(root),
      ]);
      setAssets(allAssets);
      // 回收站里的文档仍可能恢复,其资源必须保留
      setUnused(unReferencedAssets([...docs, ...trashDocs], allAssets));
      setConfirming(false);
    } catch (e) {
      setAssets([]);
      setUnused([]);
      setNotice(`扫描失败:${String(e)}`);
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    if (open) void scan();
    else {
      setAssets([]);
      setUnused([]);
      setSelected(new Set());
      setNotice("");
      setConfirming(false);
    }
    // 只在打开/库变化时重新扫描
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, root]);

  const toggleSelected = (rel: string) => {
    setConfirming(false);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(rel)) next.delete(rel);
      else next.add(rel);
      return next;
    });
  };

  const allSelected = unused.length > 0 && unused.every((rel) => selected.has(rel));

  const remove = async () => {
    if (!root || !selected.size) return;
    setBusy(true);
    try {
      const removed = await kbBackend.deleteAssets(root, [...selected]);
      await scan();
      setNotice(`已清理 ${removed} 个未引用文件`);
    } catch (e) {
      setNotice(`清理失败:${String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader className="gap-1.5 pb-1">
          <DialogTitle className="text-[22px] leading-7 font-semibold tracking-[-0.02em]">
            清理未引用资源
          </DialogTitle>
          <DialogDescription className="text-[13px] leading-[1.55]">
            扫描全库 Markdown 中指向 `assets/` 的链接,删除已无任何文档引用的图片和附件。
          </DialogDescription>
        </DialogHeader>

        {/* 无边框圆角分组面 + 发丝行分隔,逐项勾选后再确认删除 */}
        <div className="bg-settings-group divide-settings-separator divide-y overflow-hidden rounded-xl">
          <div className="text-muted-foreground flex items-center gap-2 px-4 py-2.5 text-xs">
            {scanning ? <LoaderCircle className="size-3.5 animate-spin" /> : <HardDrive className="size-3.5" />}
            <span>
              {scanning ? "正在扫描…" : `assets 文件 ${assets.length} 个,未引用 ${unused.length} 个`}
            </span>
            {unused.length > 0 && !scanning && (
              <Button
                size="sm"
                variant="ghost"
                className="text-primary ml-auto h-7 px-2"
                disabled={busy}
                onClick={() => setSelected(allSelected ? new Set() : new Set(unused))}
              >
                {allSelected ? "取消全选" : "全选"}
              </Button>
            )}
          </div>
          <div className="max-h-48 overflow-y-auto">
            {unused.length === 0 ? (
              <p className="text-muted-foreground py-8 text-center text-xs">
                {scanning ? "请稍候" : "没有可清理的文件"}
              </p>
            ) : (
              <ul className="divide-settings-separator divide-y" aria-label="未引用资源">
                {unused.map((rel) => {
                  const checked = selected.has(rel);
                  return (
                    <li key={rel}>
                      <button
                        type="button"
                        aria-pressed={checked}
                        aria-label={`${checked ? "取消选择" : "选择"}「${rel}」`}
                        disabled={busy}
                        className={cn(
                          "flex w-full cursor-pointer items-center gap-2.5 px-4 py-2 text-left text-xs transition-colors",
                          checked
                            ? "bg-selection/70 text-foreground hover:bg-selection/70"
                            : "text-muted-foreground hover:bg-settings-group-hover",
                          busy && "opacity-60",
                        )}
                        onClick={() => toggleSelected(rel)}
                      >
                        <span
                          className={cn(
                            "flex size-5 shrink-0 items-center justify-center",
                            checked ? "text-primary" : "text-muted-foreground/60",
                          )}
                        >
                          {checked ? (
                            <CheckSquare2 className="size-4" strokeWidth={2} />
                          ) : (
                            <Square className="size-4" strokeWidth={1.75} />
                          )}
                        </span>
                        <span className="min-w-0 flex-1 truncate" title={rel}>
                          {rel}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {confirming && selected.size > 0 && (
          <div className="bg-destructive/10 rounded-xl px-4 py-3 text-xs">
            <p className="text-destructive">
              确认永久删除这 {selected.size} 个资源文件?此操作不可恢复。
            </p>
            <div className="mt-2 flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
                取消
              </Button>
              <Button size="sm" variant="destructive" disabled={busy} onClick={() => void remove()}>
                确认清理
              </Button>
            </div>
          </div>
        )}

        {notice && (
          <p className="text-muted-foreground bg-settings-group rounded-xl px-3 py-2 text-[11px]">{notice}</p>
        )}

        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}>
            关闭
          </Button>
          <Button variant="secondary" disabled={busy || scanning} onClick={() => void scan()}>
            重新扫描
          </Button>
          <Button
            variant="destructive"
            disabled={busy || scanning || selected.size === 0}
            onClick={() => setConfirming(true)}
          >
            <Trash2 className="size-3.5" />
            {busy ? "清理中…" : selected.size > 0 ? `清理 ${selected.size} 个` : "清理所选"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
