import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FileText, Folder, FolderCheck, FolderOpen, House, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { kbBackend } from "./backend";
import type { TreeNode } from "./types";

interface FolderOption {
  path: string;
  name: string;
  depth: number;
}

interface SingleSaveToKbDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recentRoots: string[];
  fileStem: string;
  saving: boolean;
  onSave: (root: string, folderRel: string) => void;
}

const rootName = (root: string) => {
  const parts = root.replace(/[\\/]+$/, "").split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? root;
};

const folderOptions = (tree: TreeNode[]): FolderOption[] => {
  const out: FolderOption[] = [{ path: "", name: "知识库根目录", depth: 0 }];
  const walk = (nodes: TreeNode[], depth: number) => {
    for (const node of nodes) {
      if (!node.isDir) continue;
      out.push({ path: node.path, name: node.name, depth });
      walk(node.children, depth + 1);
    }
  };
  walk(tree, 1);
  return out;
};

export function SingleSaveToKbDialog({
  open,
  onOpenChange,
  recentRoots,
  fileStem,
  saving,
  onSave,
}: SingleSaveToKbDialogProps) {
  const [selectedRoot, setSelectedRoot] = useState<string | null>(null);
  const [folders, setFolders] = useState<FolderOption[] | null>(null);
  const [folderRel, setFolderRel] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const selectedRootRef = useRef<string | null>(null);

  const selectRoot = useCallback(async (root: string) => {
    selectedRootRef.current = root;
    setSelectedRoot(root);
    setFolderRel("");
    setFolders(null);
    setLoading(true);
    setError("");
    try {
      const tree = await kbBackend.scanTree(root);
      if (selectedRootRef.current !== root) return;
      setFolders(folderOptions(tree));
    } catch (e) {
      if (selectedRootRef.current !== root) return;
      setError(`读取文件夹失败:${String(e)}`);
      setFolders([]);
    } finally {
      if (selectedRootRef.current === root) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const first = recentRoots[0];
    if (first) void selectRoot(first);
    else {
      selectedRootRef.current = null;
      setSelectedRoot(null);
      setFolders(null);
      setFolderRel("");
      setError("");
    }
  }, [open, recentRoots, selectRoot]);

  const options = useMemo(() => folders ?? [], [folders]);
  const rootChoices = useMemo(() => {
    if (!selectedRoot || recentRoots.includes(selectedRoot)) return recentRoots.slice(0, 5);
    return [selectedRoot, ...recentRoots.slice(0, 4)];
  }, [recentRoots, selectedRoot]);
  const selectedFolder = options.find((folder) => folder.path === folderRel);
  const destination =
    selectedRoot === null
      ? "先选择知识库"
      : `${rootName(selectedRoot)} / ${selectedFolder?.name ?? (folderRel || "知识库根目录")}`;

  const chooseOtherRoot = async () => {
    const root = await kbBackend.pickFolder();
    if (root) void selectRoot(root);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle>存入知识库</DialogTitle>
          <DialogDescription>
            选择目标文件夹。当前文件和引用的本地资源会被复制过去；原文件不会被移动或修改。
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)]">
          <section className="min-w-0 space-y-2">
            <p className="text-muted-foreground text-[11px] font-medium">知识库</p>
            <div role="listbox" aria-label="知识库" className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
              {rootChoices.map((root) => {
                const active = root === selectedRoot;
                return (
                  <button
                    key={root}
                    type="button"
                    role="option"
                    aria-selected={active}
                    className={cn(
                      "border-border-subtle bg-raised/55 flex w-full cursor-pointer items-center gap-2 rounded-lg border p-2 text-left transition-colors",
                      active
                        ? "bg-selection border-primary/25 text-foreground ring-primary/10 ring-1"
                        : "hover:border-primary/20 text-foreground/90",
                    )}
                    onClick={() => void selectRoot(root)}
                  >
                    {active ? (
                      <FolderOpen className="text-primary size-4 shrink-0" />
                    ) : (
                      <Folder className="text-muted-foreground size-4 shrink-0" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-medium">{rootName(root)}</span>
                      <span className="text-muted-foreground block truncate text-[10px]" title={root}>
                        {root}
                      </span>
                    </span>
                  </button>
                );
              })}
              {!rootChoices.length && (
                <div className="border-border-subtle text-muted-foreground rounded-lg border border-dashed p-3 text-xs">
                  还没有最近知识库。
                </div>
              )}
            </div>
          </section>

          <section className="min-w-0 space-y-2">
            <p className="text-muted-foreground text-[11px] font-medium">目标文件夹</p>
            {loading ? (
              <div className="border-border-subtle divide-border-subtle rounded-lg border">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="bg-muted/40 flex items-center gap-2 px-3 py-2.5">
                    <Loader2 className="text-muted-foreground size-3.5 animate-spin" />
                    <span className="bg-muted h-2 w-24 rounded-full" />
                  </div>
                ))}
              </div>
            ) : error ? (
              <div className="border-destructive/30 bg-destructive/5 text-destructive rounded-lg border p-3 text-xs">
                <p>{error}</p>
                {selectedRoot && (
                  <Button
                    variant="ghost"
                    size="xs"
                    className="mt-2 h-7 px-2 text-xs"
                    onClick={() => void selectRoot(selectedRoot)}
                  >
                    重试
                  </Button>
                )}
              </div>
            ) : (
              <div
                role="listbox"
                aria-label="目标文件夹"
                className="border-border-subtle bg-background/40 max-h-52 divide-y divide-border-subtle overflow-y-auto rounded-lg border"
              >
                {options.map((folder) => {
                  const active = folder.path === folderRel;
                  return (
                    <button
                      key={folder.path || "__root__"}
                      type="button"
                      role="option"
                      aria-selected={active}
                      style={{ paddingInlineStart: `${10 + folder.depth * 18}px` }}
                      className={cn(
                        "hover:bg-hover flex w-full cursor-pointer items-center gap-2 py-2 pr-3 text-left transition-colors",
                        active ? "bg-selection text-foreground" : "text-foreground/90",
                      )}
                      onClick={() => setFolderRel(folder.path)}
                    >
                      {folder.depth === 0 ? (
                        <House className={cn("size-3.5 shrink-0", active ? "text-primary" : "text-muted-foreground")} />
                      ) : (
                        <Folder className={cn("size-3.5 shrink-0", active ? "text-primary" : "text-muted-foreground")} />
                      )}
                      <span className="min-w-0 flex-1 truncate text-xs">{folder.name}</span>
                      {active && <FolderCheck className="text-primary size-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <div className="border-border-subtle bg-raised/40 flex items-center gap-2.5 rounded-xl border p-3">
          <FileText className="text-muted-foreground size-4 shrink-0" />
          <div className="min-w-0">
            <p className="truncate text-xs font-medium">{fileStem || "未命名"}.md</p>
            <p className="text-muted-foreground truncate text-[11px]">保存到 {destination}</p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" className="text-muted-foreground mr-auto" onClick={() => void chooseOtherRoot()}>
            选择其它知识库…
          </Button>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button
            disabled={selectedRoot === null || loading || saving}
            onClick={() => {
              if (selectedRoot !== null) onSave(selectedRoot, folderRel);
            }}
          >
            {saving ? <Loader2 className="size-4 animate-spin" /> : <FolderCheck className="size-4" />}
            存入此文件夹
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
