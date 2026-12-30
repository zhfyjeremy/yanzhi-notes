import { useEffect, useState } from "react";

/**
 * 深度思考折叠块(DeepSeek 式):思考过程流式输出时展开跟随,
 * 正文开始输出(streaming 变为 false)即自动折叠成一句「已深度思考(用时 N 秒)」,可随时点开回看。
 */
export function AiThought({
  text,
  streaming,
  ms,
}: {
  text: string;
  streaming: boolean;
  ms?: number;
}) {
  const [open, setOpen] = useState(streaming);
  useEffect(() => {
    setOpen(streaming);
  }, [streaming]);
  const label = streaming
    ? "深度思考中…"
    : ms != null
      ? `已深度思考（用时 ${Math.max(1, Math.round(ms / 1000))} 秒）`
      : "已深度思考";
  return (
    <details className="ai-thought" open={open}>
      <summary
        onClick={(e) => {
          e.preventDefault();
          setOpen((v) => !v);
        }}
      >
        {label}
      </summary>
      <div className="ai-thought-body">{text}</div>
    </details>
  );
}
