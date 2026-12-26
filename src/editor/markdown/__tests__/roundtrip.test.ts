import { describe, expect, it } from "vitest";
import basic from "./fixtures/basic.md?raw";
import inline from "./fixtures/inline.md?raw";
import autolink from "./fixtures/autolink.md?raw";
import lists from "./fixtures/lists.md?raw";
import tables from "./fixtures/tables.md?raw";
import code from "./fixtures/code.md?raw";
import dialect from "./fixtures/dialect.md?raw";
import callout from "./fixtures/callout.md?raw";
import details from "./fixtures/details.md?raw";
import attachment from "./fixtures/attachment.md?raw";
import math from "./fixtures/math.md?raw";
import mermaid from "./fixtures/mermaid.md?raw";
import unknownHtml from "./fixtures/unknown-html.md?raw";
import emoji from "./fixtures/emoji.md?raw";
import emptyParagraph from "./fixtures/empty-paragraph.md?raw";
import { markdownToDoc } from "../parse";
import { docToMarkdown } from "../serialize";
import { getSchema } from "../schema";

/**
 * S3:md → PM doc → md 全方言往返(PRD §13 阶段 0 硬性前置)。
 * 「用户感知无损」= 往返后与规范化基准逐字一致;
 * 允许的规范化见 serialize.ts 头注(块间空行/行尾空白/末尾换行)。
 */

const schema = getSchema();

function roundtrip(markdown: string): string {
  return docToMarkdown(markdownToDoc(markdown, schema));
}

function normalize(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\s*$/, "") + "\n";
}

const cases: Record<string, string> = {
  basic,
  inline,
  autolink,
  lists,
  tables,
  code,
  dialect,
  callout,
  details,
  attachment,
  math,
  mermaid,
  unknownHtml,
  emoji,
  emptyParagraph,
};

describe("markdown 往返(用户感知无损)", () => {
  for (const [name, markdown] of Object.entries(cases)) {
    it(name, () => {
      const output = normalize(roundtrip(markdown));
      expect(output).toBe(normalize(markdown));
    });
  }
});

describe("空段落保留(用户敲出的空行)", () => {
  it("中间空段落保存为 <p></p>,重开后仍是空段落", () => {
    const doc = markdownToDoc("第一段\n\n<p></p>\n\n第二段\n", schema);
    expect(doc.childCount).toBe(3);
    expect(doc.child(1).type.name).toBe("paragraph");
    expect(doc.child(1).content.size).toBe(0);

    const md = docToMarkdown(doc);
    expect(md).toBe("第一段\n\n<p></p>\n\n第二段\n");

    const reopened = markdownToDoc(md, schema);
    expect(reopened.childCount).toBe(3);
    expect(reopened.child(1).type.name).toBe("paragraph");
    expect(reopened.child(1).content.size).toBe(0);
  });

  it("文末空段落是编辑器常态,不写入 md", () => {
    const doc = markdownToDoc("第一段\n\n<p></p>\n\n<p></p>\n", schema);
    expect(docToMarkdown(doc)).toBe("第一段\n");
  });
});

/** 双重往返:确认输出已进入稳定形态(idempotent) */
describe("markdown 二次往返稳定", () => {
  for (const [name, markdown] of Object.entries(cases)) {
    it(name, () => {
      const once = roundtrip(markdown);
      const twice = roundtrip(once);
      expect(normalize(twice)).toBe(normalize(once));
    });
  }
});
