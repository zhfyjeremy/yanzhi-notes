import { describe, expect, it } from "vitest";
import { act } from "react";
import { createRef, forwardRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Hint } from "@/components/hint";
import { Button } from "@/components/ui/button";

/** 复刻 ToolButton 的结构:forwardRef + rest 透传 + Hint + Button */
const FakeToolButton = forwardRef<
  HTMLButtonElement,
  React.ComponentPropsWithoutRef<"button"> & { title: string; onClick: () => void }
>(function FakeToolButton({ title, onClick, children, ...rest }, ref) {
  return (
    <Hint ref={ref} label={title}>
      <Button
        {...rest}
        variant="ghost"
        size="icon"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onClick}
      >
        {children}
      </Button>
    </Hint>
  );
});

/**
 * 回归:PopoverTrigger asChild → forwardRef 中间层 → Hint → Button 的 ref 链。
 * Hint 会把收到的 ref 克隆到 children 上(覆盖其 ref prop),中间层必须把 ref 交给
 * Hint 而不是直接写 <Button ref>;断链时 popper anchor 为 null,弹层停在
 * translate(0,-200%) 的占位 transform 上,表现就是"点击没反应"。
 */
describe("PopoverTrigger asChild 的 ref 透传链路", () => {
  it("ref 穿透 ToolButton 链且点击打开弹层", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    let opened = false;
    const ref = createRef<HTMLButtonElement>();
    function App() {
      const [open, setOpen] = useState(false);
      return (
        <Popover
          open={open}
          onOpenChange={(next) => {
            opened = next;
            setOpen(next);
          }}
        >
          <PopoverTrigger ref={ref} asChild>
            <FakeToolButton title="表格" onClick={() => {}}>
              <span>icon</span>
            </FakeToolButton>
          </PopoverTrigger>
          <PopoverContent>picker</PopoverContent>
        </Popover>
      );
    }

    act(() => root.render(<App />));
    const btn = host.querySelector("button");
    expect(btn).toBeTruthy();
    // ref 必须穿透链路,PopoverTrigger 的 anchor 定位依赖它
    expect(ref.current).toBe(btn);

    act(() => {
      btn!.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
    });
    expect(opened).toBe(true);

    root.unmount();
    host.remove();
  });

  it("Hint 直连 Button:ref 合并到 DOM", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const ref = createRef<HTMLButtonElement>();
    act(() =>
      root.render(
        <Hint ref={ref} label="x">
          <Button variant="ghost" size="icon">i</Button>
        </Hint>,
      ),
    );
    const btn = host.querySelector("button");
    expect(ref.current).toBe(btn);
    root.unmount();
    host.remove();
  });

  it("PopoverTrigger → Hint → Button:链接按钮同款链路", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const ref = createRef<HTMLButtonElement>();
    act(() =>
      root.render(
        <Popover>
          <PopoverTrigger ref={ref} asChild>
            <Hint label="x">
              <Button variant="ghost" size="icon">i</Button>
            </Hint>
          </PopoverTrigger>
          <PopoverContent>c</PopoverContent>
        </Popover>,
      ),
    );
    const btn = host.querySelector("button");
    expect(ref.current).toBe(btn);
    root.unmount();
    host.remove();
  });

  it("PopoverTrigger → 裸 button:基线", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const ref = createRef<HTMLButtonElement>();
    function NoHint() {
      return (
        <Popover>
          <PopoverTrigger ref={ref} asChild>
            <button type="button">i</button>
          </PopoverTrigger>
          <PopoverContent>c</PopoverContent>
        </Popover>
      );
    }
    act(() => root.render(<NoHint />));
    const btn = host.querySelector("button");
    expect(ref.current).toBe(btn);
    root.unmount();
    host.remove();
  });
});
