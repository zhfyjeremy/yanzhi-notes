#!/usr/bin/env python3
"""生成 8 套内置 Word 模板的样式示例（*-template-sample.docx）。

样张用于「设置 → 导出 → Word 导出 → Word 模板示例」：
用它作为自定义 reference doc 的起点，在 Word 中改样式后再选回来。

用法：python scripts/gen_word_template_samples.py
依赖：本机 pandoc 3+（仅开发期生成资源时使用，运行时不需要）。
修改 scripts/word-template-sample.md 或内置 *-reference.docx 后重新运行。
"""
from __future__ import annotations

import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RESOURCES = ROOT / "src-tauri" / "resources"
SAMPLE_MD = ROOT / "scripts" / "word-template-sample.md"

# 与 export.rs 的 builtin_theme_prefix 保持一致：无主题用 plain，跟随主题按 codeTheme 映射。
PREFIXES = [
    "yanzhi",
    "yanzhi-plain",
    "github-light",
    "github-dark",
    "one-dark-pro",
    "monokai",
    "dracula",
    "night-owl",
]


def style_ids(docx: Path) -> set[str]:
    with zipfile.ZipFile(docx) as archive:
        styles = archive.read("word/styles.xml").decode("utf-8")
    return set(re.findall(r'w:styleId="([^"]+)"', styles))


def verify(reference: Path, sample: Path) -> None:
    with zipfile.ZipFile(sample) as archive:
        bad = archive.testzip()
        if bad is not None:
            raise SystemExit(f"{sample.name}: 压缩包损坏（{bad}）")
        document = archive.read("word/document.xml").decode("utf-8")
        styles = archive.read("word/styles.xml").decode("utf-8")
    defined = set(re.findall(r'w:styleId="([^"]+)"', styles))
    used = set(re.findall(r'<w:(?:pStyle|rStyle) w:val="([^"]+)"', document))
    missing = sorted(used - defined)
    if missing:
        raise SystemExit(f"{sample.name}: 正文引用了未定义样式 {missing}")
    dropped = sorted(style_ids(reference) - defined)
    if dropped:
        raise SystemExit(f"{sample.name}: 丢失了模板样式 {dropped}")
    for marker in ("YanzhiCalloutInfoTitle", "YanzhiCalloutCaution", "YanzhiDetailsTitle"):
        if marker not in used:
            raise SystemExit(f"{sample.name}: 样张未展示 {marker}，请检查 sample.md 的 custom-style")


def main() -> int:
    pandoc = shutil.which("pandoc")
    if pandoc is None:
        print("未找到 pandoc，请先安装 Pandoc 3+", file=sys.stderr)
        return 1
    if not SAMPLE_MD.is_file():
        print(f"缺少样张源文件：{SAMPLE_MD}", file=sys.stderr)
        return 1
    for prefix in PREFIXES:
        reference = RESOURCES / f"{prefix}-reference.docx"
        sample = RESOURCES / f"{prefix}-template-sample.docx"
        if not reference.is_file():
            print(f"缺少内置模板：{reference}", file=sys.stderr)
            return 1
        subprocess.run(
            [
                pandoc,
                str(SAMPLE_MD),
                f"--reference-doc={reference}",
                "--syntax-highlighting=none",
                "-o",
                str(sample),
            ],
            check=True,
        )
        verify(reference, sample)
        print(f"已生成 {sample.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
