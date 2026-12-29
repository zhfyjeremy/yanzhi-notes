---
title: 砚知 Word 模板示例
subtitle: 修改样式即可自定义导出的 Word 外观
---

这是一份**样式示例文档**：正文只用来展示排版效果，导出时会被忽略，砚知只取这份文档的样式与页面设置。在 Word 的「样式」面板中改好样式并保存，回到砚知「设置 → 导出 → Word 导出」选择它即可。

正文首段与后续段落分别对应「First Paragraph」与「Body Text」样式，字体、字号、行距都在这里调整；段落中也可以放一段 `行内代码` 展示等宽字符样式，或添加[链接](https://pandoc.org/manual.html)与脚注[^1]。

[^1]: 脚注文本同样跟随模板样式。

# 一级标题

这是一级标题下的正文，字号、字重、段前段后距由 Heading 1 与 Body Text 控制。

## 二级标题

引用块使用独立的引用样式：

> 好的模板让每一次导出都保持一致，不必每次重新排版。

无序列表与有序列表：

- 标题与正文
- 引用与列表
- 表格、代码块与提示块

1. 在 Word 中打开本示例
2. 修改「样式」，不必逐段手工排版
3. 保存后选为自定义模板

### 三级标题

表格样式（表头与正文使用同一套表格样式）：

| 样式 | 作用 | 调整建议 |
| --- | --- | --- |
| Title / Heading | 标题层级 | 字号、字重、段距 |
| Body Text | 正文段落 | 字体、字号、行距 |
| Source Code | 代码块 | 底色、字体、缩进 |

: 表格标题跟随模板的「Table Caption」样式

代码块使用「Source Code」段落样式，行内代码使用「Verbatim Char」字符样式：

```
function greet(name: string) {
  return "Hello, " + name;
}
```

## 提示块

::: {custom-style="YanzhiCalloutInfoTitle"}
说明
:::

::: {custom-style="YanzhiCalloutInfo"}
信息提示：补充上下文或操作说明，对应「Yanzhi Callout Info」样式。
:::

::: {custom-style="YanzhiCalloutSuccessTitle"}
完成
:::

::: {custom-style="YanzhiCalloutSuccess"}
成功提示：给出操作完成或正向结果，对应「Yanzhi Callout Success」样式。
:::

::: {custom-style="YanzhiCalloutWarningTitle"}
注意
:::

::: {custom-style="YanzhiCalloutWarning"}
警告提示：提醒可能遇到的问题，对应「Yanzhi Callout Warning」样式。
:::

::: {custom-style="YanzhiCalloutCautionTitle"}
小心
:::

::: {custom-style="YanzhiCalloutCaution"}
危险提示：强调高风险或不可逆操作，对应「Yanzhi Callout Caution」样式。
:::

## 折叠详情

::: {custom-style="YanzhiDetailsTitle"}
更多细节
:::

::: {custom-style="YanzhiDetailsBody"}
折叠内容在 Word 中展开为标题与正文两段，分别对应「Yanzhi Details Title」与「Yanzhi Details Body」样式。
:::
