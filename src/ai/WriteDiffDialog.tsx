import { useMemo } from "react";
import { Undo2 } from "lucide-react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { diffLines } from "./write-diff";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  beforeText: string;
  afterText: string;
  onUndo: () => void;
}

/** AI 回写前后差异对比:只展示本次写入区间,不铺整篇文档 */
export function WriteDiffDialog({ open, onOpenChange, beforeText, afterText, onUndo }: Props) {
  const lines = useMemo(() => diffLines(beforeText, afterText), [beforeText, afterText]);
  const added = lines.filter((l) => l.type === "added").length;
  const removed = lines.filter((l) => l.type === "removed").length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>AI 写入对比</DialogTitle>
          <DialogDescription>
            仅对比本次写入的内容 · 新增 {added} 行，移除 {removed} 行
          </DialogDescription>
        </DialogHeader>
        <div className="bg-settings-group max-h-[50vh] overflow-auto rounded-xl px-3 py-2 font-mono text-[12px] leading-6">
          {lines.length === 0 ? (
            <p className="text-muted-foreground py-2 text-center">写入前后内容相同</p>
          ) : (
            lines.map((line, idx) => (
              <div
                key={idx}
                className={cn(
                  "flex gap-2 rounded px-1.5 whitespace-pre-wrap break-all",
                  line.type === "added" && "bg-primary/10 text-primary",
                  line.type === "removed" && "bg-destructive/10 text-destructive",
                  line.type === "same" && "text-muted-foreground",
                )}
              >
                <span className="w-3 shrink-0 select-none opacity-70">
                  {line.type === "added" ? "+" : line.type === "removed" ? "-" : " "}
                </span>
                <span>{line.text || " "}</span>
              </div>
            ))
          )}
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={onUndo}>
            <Undo2 className="size-3.5" />
            撤销本次写入
          </Button>
          <DialogClose asChild>
            <Button>关闭</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
