import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { baseExtensions } from "../extensions";
import {
  aiSelectionPluginKey,
  setAiSelectionHighlight,
} from "../extensions/ai-selection-highlight";

describe("AI 选区高亮", () => {
  let editor: Editor;

  afterEach(() => {
    editor?.destroy();
  });

  it("AI 期间用 decoration 保留选区视觉,空闲后清除", () => {
    editor = new Editor({
      extensions: baseExtensions,
      content: "<p>hello world</p>",
    });

    setAiSelectionHighlight(editor, { from: 1, to: 6 });
    const state = aiSelectionPluginKey.getState(editor.state);
    expect(state?.range).toEqual({ from: 1, to: 6 });
    const highlighted = editor.view.dom.querySelector(".yz-ai-selection");
    expect(highlighted?.textContent).toBe("hello");

    setAiSelectionHighlight(editor, null);
    expect(aiSelectionPluginKey.getState(editor.state)?.range).toBeNull();
    expect(editor.view.dom.querySelector(".yz-ai-selection")).toBeNull();
  });
});
