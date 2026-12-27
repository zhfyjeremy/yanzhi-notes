# AGENTS.md

This file provides guidance to Codex (claude.ai/code) when working with code in this repository.

## 项目

砚知(Yanzhi Notes):Tauri 2 桌面端本地离线知识库编辑器,仅 Windows/macOS。**产品事实源是 `docs/PRD-本地离线知识库编辑器.md`**,功能范围、方言规范(§10)、禁止清单(§11)、视觉规范(§12)以 PRD 为准,冲突时先停下来问。**开工前先读 `docs/STATUS.md`**(当前进度、待办、踩坑清单),每阶段收尾时更新它。文档索引见 `docs/README.md`。

## 更新日志维护

`src/changelog.ts` 是应用内更新日志的唯一数据源。按 `feature` / `improvement` / `fix` 分类,**只写主要用户可感知的变更,少而精**:

- **写什么**:重要新功能(`feature`,如首页目录、图标与 Emoji 图集这类主打能力)、关键交互/视觉改版、明显的性能提升、重要 Bug 修复。
- **不写什么 / 合并写**:小样式微调(字号/圆角/间距/光标粗细等)、细碎的交互补丁、同一功能的反复调参与细节打磨——**不要每改一次就刷一条**,同一主题合并成一条概括;纯重构、注释、内部测试、CI-only 与文档-only 不写。
- **写法**:新条目插到当前开发版 `items` 下,**文案一句话说清用户价值**(不写实现原理、不堆技术括号说明,单条一般不超过 50~70 字);当前开发版优化项保持克制(优先合并,全版条目一般控制在 ~10 条上下)。发布后需精简历史琐碎条目时同样按此原则合并。
- 发布打 tag 前同步三处版本号(`package.json` / `src-tauri/tauri.conf.json` / `src-tauri/Cargo.toml`),把当前开发版整理成带日期的发布条目,并保留或新增下一条当前开发版。

## 提交与推送代码

用户说「推送代码」「提交并推送」「push 代码」等意图时,视为**已授权直接执行提交并推送,无需反复确认**(若明确有未通过测试或用户交代「先别提交」的半成品,先说明再处理):

1. **提交范围**:暂存项目源码、Rust 与文档改动(用明确路径 `git add src docs src-tauri`);**不要把 `.workbuddy/` 本地助手工作目录**或根目录无关临时文件扫进提交。
2. **提交信息**:沿用仓库现有的 Conventional Commits 风格(`feat:` / `fix:` / `refactor:` 等);当前未提交的关联改动合并为一个清晰提交(用户要求拆分除外)。不 `--amend` 已推送提交,不 `--no-verify`。
3. **双远程同分支推送**(先用 `git branch --show-current` 取当前分支,通常是 `master`):
   - `origin` = **Gitee** (`https://gitee.com/zhfyjeremy/yanzhi-notes.git`):`git push origin <branch>`
   - `github` = **GitHub** (`https://github.com/zhfyjeremy/yanzhi-notes.git`):**优先走当前环境默认代理直接推**(`git -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=20 push github <branch>`,加低速度超时参数避免干等 5 分钟);若直连环境无代理变量或代理报 `502`/`CONNECT tunnel` 失败,再尝试去掉代理变量直连(`env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy -u ALL_PROXY -u all_proxy git -c http.connectTimeout=20 push github <branch>`)。两者都超时通常说明**用户本机代理软件未开启**或 GitHub 链路受限,如实告知用户开启代理软件后再补推即可,不要反复重试卡死。
4. **结果汇报**:明确报告 commit hash 以及两个远程各自推送成功与否。若 Gitee 成功而 GitHub 失败,不回滚已推提交,说明失败原因并给出 GitHub 重推命令。绝不使用 `--force` 强推(除非用户明确要求)。

## 常用命令

```bash
pnpm tauri dev      # 开发模式(首次 Rust 编译拉 ~400 crate,较慢)
pnpm tauri build    # 打包
pnpm dev            # 仅前端(Vite,端口 1420)
pnpm build          # tsc + vite build,类型检查以此为准
pnpm test           # vitest 全量
pnpm vitest run src/editor/markdown/__tests__/roundtrip.test.ts   # 单文件
pnpm vitest run -t "lists"                                         # 按名过滤
```

测试跑在 jsdom(prosemirror DOMParser 需要 DOM),配置在 `vitest.config.ts`。

### 验证范围(按风险收敛,不要默认全量)

**小改动不要跑全量测试** —— 全量 `pnpm test` 要 ~80s,`pnpm build` 要 ~40s,为局部改动付这个时间不划算。按下表选:

| 改动类型 | 该跑什么 | 不该跑 |
| --- | --- | --- |
| 纯文案 / 注释 / 文档 / 局部样式 | 什么都不用跑 | 全量 test、build |
| 单一模块的 UI / 逻辑行为 | 该模块自己的测试文件(`pnpm vitest run <file>`) | 全量 test |
| 类型签名 / 新增导出 | `pnpm build`(类型检查以此为准) | 全量 test |
| 编辑器解析 / 序列化 | **必须**跑全量 fixtures | — |
| 跨模块重构 / 共享工具函数改动 | 相关测试 + `pnpm build` | — |
| 构建链路 / Rust 后端 | `pnpm build` + `cargo check` | — |

判据:改的东西**能不能影响别的模块的测试结果**。影响不到,就只跑它自己那一个文件;拿不准就跑相关的那几个文件。**只有真的改了共享行为才升级到全量**,而不是「顺手跑一下不亏」—— 全量跑多了会掩盖真正该看的失败信号,也拖慢每一轮迭代。

例外:改 Rust 代码时 `cargo check` 首次要编译 ~400 crate(半小时起),只在真的改了 Rust 时跑,纯前端改动不要碰它。

## 技术栈锁定(PRD §12,勿擅自升级/替换)

- React 18(不升 19)、TypeScript、Vite、Tauri 2
- 编辑器 Tiptap/ProseMirror;md 解析 markdown-it(**不换 remark**)
- Tailwind v4 + shadcn/ui(radix 底座);图标 lucide-react;不引入 framer-motion
- React 侧不写死色值:唯一色源是 `src/index.css` 的 design tokens(默认苔绿主色 + 偏暖灰阶,12 预设含语雀系蓝「砚蓝」,`:root`/`.dark` 双值),组件一律用 CSS 变量;信息窗视觉遵循下方「UI 设计规范」

## UI 设计规范(macOS 系统设置风格)

设置、更新日志、关于等辅助窗与信息面板统一采用 **macOS 系统设置(Sequoia)式**视觉:无边框分组列表、填充面区分层级、宽松留白、克制强调色。**禁止「边框套边框」**:不要给卡片/列表项再套 `border` + `ring` + 内嵌带边框子卡片。

- **分组列表**:分组容器用无边框圆角填充面 `bg-settings-group rounded-xl overflow-hidden`,行间用发丝线 `divide-settings-separator divide-y`;行内边距 `px-4 py-2.5`、最小行高 `min-h-11`;分区标题 `text-[12px] font-medium text-muted-foreground` 放在卡片上方,说明文字 `text-[11px] text-muted-foreground/80` 放在卡片下方。分组内不要再嵌套带边框卡片。
- **控件**:输入框/下拉/数字步进统一无边框填充底 `bg-settings-control`(hover `bg-settings-control-hover`),聚焦用 `ring-2 ring-ring/35`;下拉用 `SelectControl`(自绘 ChevronDown);行内次要按钮用 `variant="secondary"`,不要用 `outline` 边框按钮;开关沿用 `Switch`。
- **选择器**:少量枚举用 Apple 分段控件(轨道 `bg-settings-group rounded-xl p-1`,选中块 `bg-editor shadow-sm`);带说明的语义单选用列表行 + 右侧主色 Check;视觉卡片/色块/主题预览用无边框填充块 `bg-settings-group rounded-xl`,选中加 `bg-selection ring-2 ring-primary/35`(或主色环 + `ring-offset-settings-group`),不要给每块再描 border。
- **侧栏**:`bg-sidebar`,不加 `border-r`;选中项中性浅填充 `bg-foreground/[0.07] font-medium` + 图标 `text-primary`,不用 ring/阴影卡片。
- **窗口页头**:标题 `text-[22px] font-semibold tracking-[-0.02em]`,下方一行 13px muted 描述;**不加 `border-b` 分隔线**;独立窗口不要「圆角图标块 + 顶栏」模板,关于页用居中大图标 Hero。
- **留白/字号**:设置内容区 `mx-auto max-w-[620px] px-8 py-8 space-y-7`(模板/外观 `max-w-[760px]`);正文 13px、辅助 11~12px;卡片圆角 `rounded-xl`。
- **颜色**:只用 `src/index.css` design tokens;信息窗分组/控件统一走 `--settings-group` / `--settings-group-hover` / `--settings-control` / `--settings-control-hover` / `--settings-separator`(已映射为 Tailwind `settings-*` 工具类),新增 token 必须同时给 `:root` 与 `.dark` 双值。
- **可达性**:改样式不得删改既有 `aria-label`、`role="radiogroup"/radio`、`aria-checked`、`aria-pressed`、`aria-current` 等语义属性。
- 适用范围:设置各分类、更新日志、关于及后续新增的信息/偏好类窗口;编辑正文与工作区壳层继续沿用既有 token 与语雀式排版。

## 编辑器架构(核心不变量)

**统一 Schema,单一序列化路径** —— 这是编辑器架构(PRD §4)的根基:

- `src/editor/extensions.ts`:唯一扩展集合(含 wikiLink mark、RawHtml、表格对齐、行内图片)。两种模式不存在专有节点类型
- `src/editor/markdown/`:md → HTML(markdown-it + 方言规则:`==高亮==`、`[[双链]]`、任务列表改造)→ PM doc(DOMParser);`serialize.ts` 是 **PM doc → md 的唯一出口**,规范化策略(块间空行/行尾空白/末尾单换行)写在其头注
- `src/editor/markdown/__tests__/fixtures/`:往返 fixtures(md → PM → md 逐字对拍 + 二次稳定)。**任何解析/序列化行为的修改都必须跑全量 fixtures,新边界用例加新 fixture**,不是靠手测

## 存储/网络约束(PRD 红线,摘要)

- 本地优先默认离线:未开 AI 时不得有业务网络请求;AI 仅 BYOK,见 PRD §7.8(AI-0 管道 + AI-1 写作首期)
- 文档 = 标准 Markdown + assets 相对路径(禁 base64);元数据只进 `.yanzhi/`
- 不做:协同、云同步、分享发布、单元格合并、Linux/Electron

## 环境备注

- Rust 走镜像(`src-tauri/.cargo/config.toml`);npm 网络慢,安装超时重试即可
- `pnpm tauri dev` 常驻后台;改 Rust 代码需重启 dev,前端改动走 HMR
