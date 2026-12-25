"""离线生成 src/lib/emoji-data.ts(运行时不依赖本脚本或 Python)。

用法(开发期一次性执行):
1. 下载并解压 npm 包 emojibase-data(MIT License),得到含 zh/data.json 与 en/data.json 的目录;
2. 可选安装 pypinyin 用于生成全拼与首字母搜索词(不装进项目依赖,放任意临时目录即可);
   PYTHONPATH=<pypinyin目录> python scripts/generate-emoji-data.py <emojibase-data/package路径>

只保留 type == 1(完整彩色序列,自带 FE0F 或默认 emoji presentation)且 Unicode <= 13.1
的经典表情,排除肤色组件、区域指示字母与国旗,保证 Windows/macOS 新老系统均不缺字形。
"""
from __future__ import annotations

import json
import os
import sys

GROUP_MAP = {
    0: "smileys",
    1: "people",
    3: "nature",
    4: "food",
    5: "travel",
    6: "activity",
    7: "objects",
    8: "symbols",
}

EXTRA_ALIASES = {
    "👍": "like dianzan zan +1 hao",
    "👎": "dislike cai -1",
    "❤️": "xin ai heart love",
    "🔥": "huo hottest hot",
    "✨": "sparkle shanshan",
    "✅": "dui gou complete ok true",
    "❌": "cuo cha wrong false no x",
    "🚀": "fashe takeoff rocket",
    "💯": "yibai fen 100 perfect",
}


def main() -> None:
    src_dir = sys.argv[1]
    out_path = sys.argv[2] if len(sys.argv) > 2 else os.path.join("src", "lib", "emoji-data.ts")
    lazy_pinyin = None
    try:
        from pypinyin import lazy_pinyin as _lp
        lazy_pinyin = _lp
    except ImportError:
        print("pypinyin 未安装,拼音字段留空(中文/英文搜索不受影响)")

    with open(os.path.join(src_dir, "zh", "data.json"), encoding="utf-8") as f:
        zh = json.load(f)
    with open(os.path.join(src_dir, "en", "data.json"), encoding="utf-8") as f:
        en = {e["hexcode"]: e for e in json.load(f)}

    rows = []
    seen_char = set()
    for e in zh:
        if e.get("type") != 1:
            continue
        group = GROUP_MAP.get(e.get("group"))
        if not group:
            continue
        try:
            version = float(e.get("version") or 99)
        except Exception:
            version = 99
        if version > 13.1:
            continue
        char = e["emoji"]
        if char in seen_char:
            continue
        seen_char.add(char)
        label = e["label"]
        label_clean = label.replace(":", " ")
        parts = [char, label.lower(), label_clean.lower()]
        if lazy_pinyin:
            py_words = lazy_pinyin(label_clean)
            parts.append("".join(py_words))
            parts.append("".join(w[0] for w in py_words if w))
        if "按键" in label or "键帽" in label:
            digits = "".join(c for c in label if c.isdigit())
            if digits:
                parts.append(digits)
        parts.extend(t.lower() for t in (e.get("tags") or [])[:8])
        ee = en.get(e["hexcode"])
        if ee:
            parts.append(ee["label"].lower())
            parts.extend(t.lower() for t in (ee.get("tags") or [])[:4])
        if char in EXTRA_ALIASES:
            parts.append(EXTRA_ALIASES[char])
        search = " ".join(dict.fromkeys(p for p in parts if p))
        rows.append([char, label, group, search])

    header = """/**
 * 离线内置经典 Emoji 数据集(Unicode <= 13.1,不含国旗与肤色组件变体,保证 Windows/macOS 新老系统不缺字形)。
 * 由 scripts/generate-emoji-data.py 基于 emojibase-data (MIT) 离线生成,运行时零网络、零运行时依赖。
 * 元组格式: [emoji 字符串(带 FE0F 防黑白线稿), 中文标签, 分组 key, 预拼小写搜索词(中文/英文/拼音全拼/首字母/别名)]。
 */

export type EmojiGroupKey =
  | "smileys"
  | "people"
  | "nature"
  | "food"
  | "travel"
  | "activity"
  | "objects"
  | "symbols";

export interface EmojiItem {
  char: string;
  label: string;
  group: EmojiGroupKey;
  search: string;
}

const RAW_EMOJI_DATA: [string, string, EmojiGroupKey, string][] = """
    body = json.dumps(rows, ensure_ascii=False, separators=(",", ":"))
    footer = """;

export const EMOJI_ITEMS: EmojiItem[] = RAW_EMOJI_DATA.map(([char, label, group, search]) => ({
  char,
  label,
  group,
  search,
}));
"""
    with open(out_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(header + body + footer)
    print(f"wrote {len(rows)} items -> {out_path}")


if __name__ == "__main__":
    main()
