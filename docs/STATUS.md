# 项目状态(更新:2026-12-25)

> 开工前速览:看「下一步」直接干活;细节翻 `docs/PRD-本地离线知识库编辑器.md` 对应章节。文档索引见 `docs/README.md`。

## 现状一句话

> 2026-12-30:右侧 AI 面板升级为**流式生成 + 方言渲染 + 长文上下文预算**(`src-tauri/src/ai.rs`、`src/ai/client.ts`、`src/ai/AiChatPanel.tsx`、`src/ai/ChatMarkdown.tsx`、`src/ai/chat-render.ts`、`src/ai/context-budget.ts`、`src/ai/dialect.ts`、`src/ai/useAiSession.ts`、`src/ai/chat-context.ts`、`src/ai/actions.ts`):① Rust 新增 `ai_chat_stream`(OPENAI/Anthropic 双协议 SSE 逐块解析,经 `ai-stream` 事件增量回传并返回 `finishReason`;服务端忽略 `stream` 返回普通 JSON 时自动兜底),前端 `aiChatStream` 浏览器 mock 同构;② 面板气泡改按砚知方言渲染(`mdToHtml` + 白名单净化,高亮/Callout/公式 KaTeX/双链 chip/表格/任务列表,流式期间保留 Mermaid 源码、结束后异步出图),增量实时写入气泡,支持停止保留已生成部分、重试、重新生成,输出被 max tokens 截断时给「继续」提示;③ 新增上下文预算 `context-budget.ts`,**一律按 tokens 计、不硬限字数**:正文按设置的「上下文窗口」分配(设置里可选 32k/64k/128k/256k,默认 128k;先扣输出预留 2048 与 system/提问开销 800,历史最多占可用 25% 且封顶 8k,其余全给正文;256k 下 15 万字长文可整篇发送),中文 1 字≈1 token,英文 1 词≈1.3 token 且超长连写按 4 字符≈1 token 兜底,超预算做「保留首尾 + 中段均匀节选」(保完整行、按码点计数),历史单条超长裁首尾、已写入正文的消息不再重复发送;面板去掉「将发送 ≈X tokens」与 token 徽标等发送量展示,只在发生节选时提示原文字数与可调大上下文窗口;④ 新增 `dialect.ts` 方言提示前置到 system(仅回写正文类请求),`useAiSession` 全部动作改走流式;⑤ 同日晚打磨:等待/生成状态改为纯文字流光(思考中…→深度思考中…→生成中…,不套气泡);自动滚动只在贴底时跟随、上翻出现「回到底部」;生成中仍可继续输入、发送/停止统一为同尺寸图标按钮、Esc 停止、完成后焦点回输入框;新对话 6 秒内可撤销;错误气泡默认折叠 3 行并可展开/复制报错;流式正文与思考增量 40ms 合并刷新;Rust 与前端解析 `reasoning_content`/`reasoning`/Anthropic `thinking_delta`,以可折叠的「已深度思考(用时 N 秒)」展示(流式展开、结束折叠);空正文兜底为可重试错误(区分输出预算被思考占满),停止时统一剥离模型外层 Markdown 围栏。`tsc --noEmit`、AI 全部单测 68/68、`cargo test`(ai 5 条)、`vite build` 通过。

> 2026-12-29:Word 导出新增「Word 模板示例」(`src-tauri/src/export.rs`、`src-tauri/tauri.conf.json`、`src/kb/SettingsPage.tsx`、`src/kb/backend.ts`、`src/kb/types.ts`、`scripts/gen_word_template_samples.py`、`scripts/word-template-sample.md`、`src-tauri/resources/*-template-sample.docx`):设置 → 导出 → Word 导出新增「Word 模板示例」行(按钮「导出示例」),按当前「代码块配色」选取对应内置模板(抽出 `builtin_theme_prefix`:无主题→`yanzhi-plain`、跟随主题按 `codeTheme` 映射、其余→`yanzhi`,与 `export_docx` 共用),保存对话框导出中文样式展示样张(标题/正文/标题层级/引用/列表/表格/代码块/行内代码/链接/脚注/四种 Callout/Details;由本机 Pandoc 3+ 以各内置模板生成 8 份资源并打包,运行时不依赖 Pandoc),在 Word 里改完样式后即可「选择」为自定义 reference doc;行内显示导出成功/失败提示(切换代码块配色时清空)。`cargo check`、相关 Rust 单测、`tsc` 通过;changelog 新增一条 improvement。

> 2026-12-28:修复行内代码「先敲两个反引号 → 回退光标填内容 → 光标移到闭合反引号右侧按回车」不生效:新增 `InlineCodeEnter` 扩展(`src/editor/extensions/inline-code.ts`,priority 200 先于标题 Enter 绑定),在 Enter 时把光标前完整的 `` `…` `` 归一为 code mark 并清 storedMarks,再走核心 Enter 顺序拆行(列表/引用/标题容器内行为不变);新增 `inline-code-enter.test.ts` 4 用例(行尾/行中/普通文本/空反引号);同步在 `CodeBlockCard` 的 Enter 兜底:输入 ``` 或 ```lang 后直接回车转成对应代码块(保留父级三连回车退出与代码块内换行),新增 `code-fence-enter.test.ts` 3 用例;相关 15 测试与 `pnpm build` 通过。

> 2026-12-28:设置其余分类统一审查与收口(`SettingsPage.tsx`、`AiSettingsPanel.tsx`):编辑器页由 5 个分区(4 个单行开关/滑条)收敛为「代码块主题 / 编辑偏好」2 个分区,各行说明下移到行内 hint;导出页「Word 代码块配色」由 Pandoc 分区移入「Word 导出」(原「Word 模板」)分区,与当前模板/reference doc 同组;AI 页统一三套打架的步骤编号——进度胶囊改为「1. Key / 2. 模型 / 3. 测试」、状态卡「第 3 步 · 测试连接」与 Field 编号 1 连接账号 / 2 选择模型对齐,Row/Field 行距与字重拉齐全局设置规范;顺手修正存储页缩进与图片页标点。存储/图片/搜索三页结构合理未动。`settings.test.ts` 25/25、`tsc` 与六页浏览器走查通过;纯顺序/文案微调不写 changelog。

> 2026-12-28:设置「通用」页收敛(`SettingsPage.tsx`):「启动」与「关闭与后台」合并为「启动与退出」一个无边框分组面(两行语义单选 + 开关行发丝线分隔,`OptionCards` 新增 `embedded` 模式),关闭说明拆到分区 hint 与开关行 hint 各一句、不再把全局自动保存提示挂在后台开关下;侧栏「通用」图标 `SlidersHorizontal` → `Settings` 齿轮。纯文案与布局微调不写 changelog,`tsc` 与浏览器截图走查通过。

> 2026-12-28:优化内置主色预设(`src/settings.ts`):默认苔绿由 `hsl(152 62% 36%)` 柔和化为 `hsl(154 46% 40%)`(降饱和、提明度,白字对比 3.70、链接 4.87 保 AA),深色侧同步 `154 50% 52%`;黛青同样由 `187 72% 34%` 调为 `187 56% 40%`;暖橙色相 27°→20° 与琥珀 38° 拉开(原只差 11°,现分别为 16°/18° 均匀间隔);琥珀浅色链接显式压深至 `hsl(38 86% 34%)` 补齐 AA(原 4.12)。`settings.test.ts` 同步苔绿断言(25/25 通过),浅/深两态色板走查通过。随后修复 `accentVars` 遗漏 `opts.linkDark` 的问题:`--link` 改为 `opts?.linkDark ?? linkLight`,12 套深色链接色按设计意图比深色主色亮一档,在深色编辑纸面上全部过 WCAG AA(最低紫罗兰 4.95),`settings.test.ts` 补深色链接断言,CDP 确认运行时深色 `--link` 为 `hsl(154 50% 60%)`。changelog 并入「界面视觉精简」条目。

> 2026-12-28:优化台面配色与书写纸色(`src/settings.ts`):「冷石」改为中性无彩灰消除与「青雾」雷同,「墨台」浅色压至 84% 撑住命名;6 套预设 `light.editor` 拉开为 97~100% 极浅纸色(暖玉暖纸/青雾冷纸/苔灰浅绿纸/墨台旧纸,月白保持纯白),`applyTheme` 卡片模式不再 `removeProperty("--editor")` 而是统一 `setProperty("--editor", desk.editor)`,让卡片与平铺都随台面成套换纸色。`settings.test.ts` 补纸色区分度/明度下界与卡片模式生效断言(25/25 通过),`tsc` 与浅/深两态、卡片/平铺浏览器走查通过;changelog 并入「界面视觉精简」条目。

> 2026-12-28:设置「外观」页分区按影响范围重排为「主题 → 界面风格 → 主色 → 台面背景 → 正文排版」(`SettingsPage.tsx`),正文排版内行序改为「宽度(含固定宽度) → 字体 → 字号 → 行高 → 段间距」;台面背景评估结论为**保留**(唯一能调大面积底色色温的维度,与主色正交),仅优化说明文案;顺手修复滚动到底部时末分区导航不高亮的问题。纯顺序与文案微调不写 changelog,`settings.test.ts` 24/24、`tsc` 与 CDP 走查通过。

> 2026-12-28:设置「模板」页按 macOS 系统设置风格重设计(`TemplateManager.tsx`):由双列卡片改为「当前知识库 / 从常用骨架开始(仅空库) / 模板列表」三个无边框分组列表,发丝行分隔,库名与模板数同行、打开文件夹降为次要按钮;列表行整行点击编辑,行尾弱化显示编辑/复制/删除,结构标记改无边框胶囊,删除确认内联为文字+按钮不另起嵌套块,搜索框与编辑态名称输入统一 `bg-settings-control` 无边框填充 + 聚焦 ring,编辑器面去阴影。`templates.ts` 内置骨架由 3 个扩充为 6 个(会议纪要/周报/阅读笔记/项目计划/决策记录/灵感速记),补齐引导提示、表格、Callout、任务与双链示例,摘要改为优先展示前 3 个 H2 章节概览;空态骨架列表点选即创建并进入编辑。`templates.test.ts` 同步更新至 13 用例,模板单测、`tsc`、`vite build` 与浏览器空态/列表态截图走查通过;changelog 并入一条 improvement。随后编辑态默认高度由 `min(24rem,48vh)` 加大到 `min(34rem,58vh)`,并新增「全屏编辑」按钮(独立 Radix Dialog 铺满窗口,保留编辑/预览、保存与 Esc 退出全屏;以 `EditState.seed` 同步挂载初值,切换全屏/预览不丢未保存内容且不误判 dirty),CDP 交互走查确认未编辑进入全屏仍为「已保存」、编辑后切换内容保留且按钮转「保存」。随后修复内置骨架仅空库可见的问题:新增 `showSkeletons` 状态,空库默认展开、有模板时由「模板列表」标题行「内置模板」按钮随时展开/收起,点选骨架即创建(同名自动加序号)并直接进入编辑,骨架区自动收起;CDP 走查会议纪要 → 周报 → 会议纪要 2 全链路通过。

> 2026-12-27:设置/更新日志/关于窗口视觉改版为 macOS 系统设置风格:新增 `--settings-group`/`--settings-group-hover`/`--settings-control`/`--settings-control-hover`/`--settings-separator` 五个无边框分组与控件 tokens(`:root`/`.dark` 双值 + `@theme inline` 映射);`SettingsPage` 侧栏加宽至 208px、去掉侧栏分隔线,内容区页头去底边线、大标题 22px,`Group` 改为无边框圆角填充面 + 发丝分隔线,启动方式/主题改为列表与分段控件,外观各选择器(界面风格/代码主题/台面/主色)改为无边框填充块 + 主色环选中,下拉统一为无边框 `SelectControl`,数字步进/输入框/按钮去边框;`AiSettingsPanel` 与 `TemplateManager` 同步去边框填充化;`ChangelogWindow` 去掉顶栏/吸顶底边线,搜索与筛选改 Apple 分段控件;`AboutWindow` 去掉顶栏,改为居中大图标 + 无边框分组列表;`ShortcutsWindow` 去掉标题底边线/主色晕/点线引线,全局与固定快捷键统一为无边框分组面 + 无边框键帽,固定条目改两列分组列表。平铺(flat)工作区按同一规范精修:面板/状态栏硬边框换为发丝线 `--settings-separator`;标签栏改无边框胶囊分段(去两侧边线与底部主色线);目录树选中改中性浅填充(主色只留图标)、hover 减淡;搜索聚焦改 2px ring;浮条去边框改柔和投影。右侧面板(Tags/Toc/Backlinks/History)按同一规范收口:分区发丝线改用 `--settings-separator`、标题统一 12px medium、计数徽标去 ring 改中性填充、大纲选中去左侧主色条改中性浅填充 + 主色文字并按 H1/H2 加层级、标签 chips/反向链接卡片/空态去边框改填充面、大纲搜索框改无边框填充 + 2px ring。`pnpm build`、设置/更新日志相关 29 测试与浏览器四页面视觉走查通过。同步将该风格写入 `AGENTS.md`「UI 设计规范(macOS 系统设置风格)」,并修正 PRD §12 视觉规范中过时的 token 文件名(`tokens.css`→`src/index.css`)、圆角/间距口径与新增信息窗视觉条目。

> 2026-12-27:修正 macOS Dock 图标比其它应用明显偏大:原 `icon.icns` 为全出血(主体占画布 98.8%,仅留 6px),而 macOS 图标网格规范为 1024 画布内 824×824 主体(四周约 100px 透明留白,Chrome/Typora/VS Code 实测填充 0.83 左右);现按 824/1024 居中留白重生成 `src-tauri/icons/icon.icns`(填充 0.795,与参考应用一致),`icon.png`/`icon.ico` 与欢迎页/关于页内嵌 logo 保持原全出血不动(避免 in-app 圆角阴影与尺寸错位)。注意:后续重生成 icns 需用留白后的 1024 源图,不要直接拿全出血 `icon-source.png` 覆盖。

> 2026-12-27:「更新日志」与「关于」从设置中移出,改为各自独立的 Tauri 辅助窗口:菜单栏「帮助 → 更新日志」与「关于砚知」经 `open_aux_window` 打开 `changelog`/`about` 独立窗口(前端 hash 路由 `#/changelog`、`#/about`,尺寸与最小尺寸在 Rust 尺寸表登记;浏览器 dev 用 `window.open` 回退);`SettingsPage`/`SettingsWindow`/`SettingsDialog` 的 tab 与 `VALID_TABS` 已移除 changelog/about,不再作为设置分类。帮助菜单「更新日志」补 `NativeIcon::ListView` 图标(与快捷键说明/使用文档/关于一致);关于窗口内「查看更新日志」同样打开独立窗口。窗口尺寸整体略放大:设置 860×640、更新日志 760×720、关于 620×700(最小尺寸同步上调)。`pnpm build` 与 `cargo check` 通过。

> 2026-12-26:表格新增单元格垂直对齐(顶部/垂直居中/底部):表格工具条水平对齐按钮右侧新增垂直对齐下拉(当前状态图标 + 三选项菜单,参考飞书/语雀式图标与文案),表格右键菜单「对齐方式」旁同步新增「垂直对齐」子菜单;按选中列整列设置(含表头):单格光标即光标列,鼠标多列选区对全部选中列生效;菜单打开时冻结选中列避免焦点变化改错列,右键落在多列选区内同样作用于全部选中列;设置后菜单关闭时回焦编辑器并同步选区,光标留在原单元格原位置;单元格改用自定义 NodeView 原地同步属性,避免改对齐时 ProseMirror 重建 td/th 弄丢光标;表格右键菜单在落点位于既有文本选区或多选单元格内时保留原选区(不再收成落点光标),对齐仍作用于选中列;菜单打开期间用与选区同色的 decoration(`.yz-menu-selection`,复用 AI 选区高亮样式)保留选中视觉,关闭时清除并回焦编辑器;悬停「删除行/删除列/删除表格」时用 node decoration(`.yz-delete-target`,浅红底 `--delete-preview: #fdf5f6`)预览目标行/列/整张表,移开或关闭菜单即清除。单元格新增 `vAlign` 视图属性(`middle`/`bottom`,顶部归一为 null 由 CSS 默认承担),渲染为 `style="vertical-align: …"`,不进 Markdown;偏好按表格稳定 key 持久化到 `.yanzhi/meta.json` 的 `docs[rel].tableVAligns`(各列 `"middle"|"bottom"|null` 数组,列数不匹配自动忽略),打开/切回文档、源码态返回与首篇挂载时恢复。相关 `table-utils`/`table-resize`/`meta` 测试新增 3 组,往返 fixtures 与表格相关 5 文件 98 测试、`pnpm build` 通过;changelog 并入表格条目。

> 2026-12-26:修复正文敲出的空行保存后丢失:标准 Markdown 没有空段落语法,原先中间空段落序列化时被连续空行规范化压缩掉;现在序列化把非文末的空段落写成独立 `<p></p>` 块,`md-instance.ts` 的 `html_block` 渲染规则将其还原为空段落,往返与二次稳定由新增 fixture `empty-paragraph.md` 及 2 条用例锁定;文末空段落(光标停在文末/TrailingNode 兜底)仍不落盘,避免每篇文档尾部多出 `<p></p>`。fixtures 32 测试与 cursor-map/heading/empty-list/tab-indent/markdown-paste 相关 6 文件 58 测试通过;changelog 补 fix。

> 2026-12-25:欢迎页两处体验优化:标语去掉 `max-w-md` 限制并加 `sm:whitespace-nowrap`,桌面宽度下一行显示;最近打开取消每组 5 条截断(改为展示后端已有的全部记录,每组最多 10 条),整页改为固定视口 flex 布局,品牌与三个入口 `shrink-0`,「最近打开」标题固定、列表容器 `min-h-0 flex-1 overflow-y-auto overscroll-contain` 区域内独立滚动(极矮窗口才回退到整页滚动),底部说明常驻;无最近记录时顶部仍双轴居中。recent 5/5、tsc、vite build 通过,changelog 并入「界面视觉精简」条目。

> 2026-12-25:新增离线彩色 Emoji 表情库。`src/lib/emoji-data.ts` 内置 1337 个经典 Emoji(Unicode ≤ 13.1、带 FE0F 彩色序列、排除肤色组件与国旗以保证 Windows/macOS 不缺字形;由 `scripts/generate-emoji-data.py` 离线生成自 emojibase-data,预拼中文/英文/拼音全拼/首字母/别名搜索词,运行时零依赖)。共享面板 `src/components/emoji-picker-panel.tsx` 纯文本渲染(系统彩色 Emoji 字体栈 Segoe UI Emoji / Apple Color Emoji)、原生滚动 + 底部分类锚点跳转 + 最近使用(localStorage)。① 文档/文件夹图标:`meta.icon` 支持 `emoji:<char>` 前缀,`tree-icons.tsx` 的 `isTreeIconId`/`treeIconComponent`(带组件缓存)/`treeIconLabel` 已兼容,标题左侧、目录树、标签页同步显示;`IconPickerDialog` 改为「表情 / 图标」双 Tab + 搜索框右侧「移除」。② 正文插入:工具栏链接后新增表情 Popover(复用选区快照 `withMenuSelection`);斜杠新增顶层「表情 Emoji」命令(顺带把 `date-time` 子菜单 match 从 `group==="插入"` 收紧为 `DATE_TIME_COMMANDS.includes`,避免误吞其它插入命令),经 `setSlashEmojiPicker` 弹层插入 Unicode 字符,不改 Schema/serialize/文件名。全量 markdown fixtures(含新增 emoji.md)+ 相关测试、tsc、构建均通过。

> 2026-12-25:「更改图标」弹窗 Windows 卡顿优化(`IconPickerDialog.tsx` + `tree-icons.tsx`):原先虽已做 `<use>` sprite + 虚拟滚动,但两个根因仍在——① `TreeIconSprite` 渲染的是 Lucide `<svg id="...">`,`<use>` 引用 `<svg>` 会带 `width/height=100%` 视口继承,每个 `<use>` 都要做 Shadow DOM 视口换算;② JS 虚拟滚动(`onScroll` rAF `setScrollTop` + 仅 ±1 行 overscan)导致滚动时每帧 React 重渲染、不断卸载再挂载 `<use>`(反复克隆 SVG Shadow Tree)。现改为:① `TreeIconSprite` 提取 Lucide `icon.node` 纯图形数组(`path/rect/circle` 的 tag+attrs),以 `<defs>` 下纯 `<g>` 存储(并 `memo` 化),宿主 `<svg>` 显式声明 `fill`/`stroke="currentColor"`/`strokeLinecap`/`strokeLinejoin`/`strokeWidth` 供 `<g>` 内 path 继承;线条/彩色线/面性图标统一共用 `SHAPE_BY_BASE` 一份 `<g>` 定义;② 去掉 JS 虚拟滚动/绝对定位/transform/scroll 监听,全量流式分组网格渲染 124 个轻量 `<use>`,每组加原生 `content-visibility: auto` + `contain-intrinsic-size: auto 160px` 让浏览器跳过屏幕外分组排版绘制(滚动零 React 工作);③ `DialogContent` 传 `data-[state=open]:zoom-in-100 data-[state=closed]:zoom-out-100` 去掉缩放动画只留淡入。新增 `icon-picker-dialog.test.tsx`(校验 `<g>` 结构、无嵌套 svg、`<use>` 可解析、宿主 stroke 属性与点击选择);相关 4 测试 + tsc + build 通过;changelog 补条目。另前一轮正文光标 `--caret` 加深 + 源码光标 2px 已在代码中。

> 2026-12-25:Tab 缩进卡顿优化(根因在代码高亮插件而非 Tab 键本身):审计发现 `TabIndent` 本身已是优先级 1000 单次事务消化,普通段落 Tab 本就不触发 Shiki;真正热点在**代码块内按 Tab/打字**——`code-highlight.ts` 原 `buildDecorations` 每次都会遍历并调用 Shiki 重分词**全篇所有代码块**,外加每次事务 `touchesCodeBlock` + 两次 `countCodeBlocks` + `view.update` 的 `collectDocLangs` 共 4 次全文 `descendants` 扫描;以及多行 Shift+Tab 在 `outdentSelection` 里逐行重读 `block.textContent` 拼字符串(O(N²))。现修复:① 模块级 `WeakMap<PMNode, {lang, highlighter, lines}>` 分词缓存(利用 PM 不可变结构共享,未改动代码块 Node 引用不变直接命中缓存,跳过 Shiki 分词;lang 或 highlighter 变化自动失效);② 用 `touchesCodeRange(oldDoc, newDoc, tr)` 只按 `tr.mapping` 变更区间(±1 余量并夹紧到 `[0, content.size]`,防越界抛错——曾因此越界导致测试报错)判断代码块是否受影响,普通段落编辑跳过高亮重建;插件 state 增加 `codeTouched` 标记,`view.update` 在普通段落编辑时不再 `collectDocLangs` 全文扫描;③ `collectIndentTargets` 顺带返回 `lineText`,代码块 Shift+Tab 直接复用消除 O(N²)。新增 `code-highlight-incremental.test.ts`(真实 Shiki spy `codeToTokensBase`:两个代码块在第一个按 Tab 只分词 1 次且第二块装饰保留)。相关 4 个高亮/Tab 文件 17 测试 + 导出/剪贴板 24 测试、`tsc`、vite build 通过;changelog 补 improvement。

> 2026-12-25:骨架屏丰富 + 缓存切换去骨架 + 打开链路性能审计修复:① 新增共享 `src/components/doc-skeleton.tsx`(图标+标题、多段正文、代码卡轮廓、引用块轮廓,token 色 + `yz-veil-breathe` 错峰慢呼吸),`DocLoadingVeil` 与开库 `WorkspaceLoading` 共用;② 骨架屏只留给真正慢读盘(>160ms `delayedReadingVeil`)和大文档解析(≥2 万字 `contentLoading`),**缓存/普通小文档带恢复点切换也不再盖骨架屏、不再隐藏正文**:普通切换从 2 rAF 固定等待改为 1 rAF 直接 `setContent`,`restoreCursor` 同步恢复选区与 `scrollTop` 后后台轻量补写(`target<=8` 顶部零循环直接同步收尾;非顶部 MIN_SETTLE 6→3、REQUIRED_STABLE 3→2、上限 90→24 帧),`revealContent` 加幂等 `revealed` 立即触发 `onContentReady`;③ 性能修复 a:`useEditor` 的 `content: mdToHtml(markdown)` 原先每次组件渲染都全文重算、`extensions`/`editorProps` 每次新引用导致 Tiptap `compareOptions` 每次渲染判不等而调 `editor.setOptions(view.setProps+updateState)`,现分别用 ref 初值缓存与 `useMemo`(`editorProps` 用 `EditorOptions["editorProps"]` 保类型,闭包全部走 ref);b:`useKb.presentDoc` 把全文 FlexSearch tokenize 与双链索引更新从 `queueMicrotask`(仍在浏览器 paint 前执行,注释原意是让出首帧但实现没让开)改为 `setTimeout(...,0)` 宏任务,并去掉 `pathRef.current !== rel` 早退(索引按 rel 键各自更新,避免快速连开两篇时前一篇索引被跳过)。测试:restore-cursor 新增缓存切换无骨架用例(7/7),连同编辑器 5 个挂载/交互测试与 `useKb.test` 共 34 测试、`tsc`、`vite build` 通过;changelog 补 2 条 improvement。

> 2026-12-25:首次打开/切换文档 loading 闪烁优化(「丝滑温柔」过渡):根因有三层——① `contentReading`(`kb.docLoading`)在本地小文件读盘几十毫秒时也 0 延迟亮 78% 半透明遮罩+`animate-spin` 转圈,一闪而过;② 首次挂载恢复滚动时把 `contentSurfaceRef` 设为 `visibility:hidden` 等待 `restoreCursor`(6+3 帧到上限 90 帧,约 200ms~1.5s),小于 2 万字文档不显示 loading,屏幕呈裸白面板再瞬间弹出;③ 换文有恢复点时正文保持可见就播 `yz-doc-enter`(210ms fade + translateY 9px),随后 `restoreCursor` 在可见正文中补写滚动造成二次跳动感。现改为:读盘 loading 经 `useDelayedFlag(160ms, 240ms)` 延迟亮起+最短停留(快速读盘完全不显示);新增 `DocLoadingVeil` 不透明纸面过渡层(`bg-editor` + 1.8s `yz-veil-breathe` 慢呼吸骨架线,无转圈、不透出底层旧文重排),首次挂载和换文凡需恢复滚动都先盖纸面、在遮罩下完成 `setContent`/钉住滚动并恢复 `visibility` 后,再让遮罩做 200ms 纯 opacity 交叉淡出;淡出开始即摘掉 `role="status"`/改 `aria-hidden` 并 `pointer-events-none`(不阻碍交互与测试查询);无需恢复的普通换文用 `.yz-doc-fade`(260ms 纯 opacity 无位移)淡入。开库首屏 `WorkspaceLoading` 同步换为慢呼吸骨架线与纸面布局(保留 `role="status"`/`aria-busy`)。`restore-cursor` 补 2 用例,相关 4 文件 11 测试、tsc、vite build 通过;changelog 补 improvement。

> 2026-12-25:平铺(uiStyle="flat")模式精修(卡片模式不动):① 删掉误伤相邻面板的无条件 `.shell-panel + .shell-panel{border-left-width:0}`(原导致正文与右侧大纲之间无分隔线),保留仅 resizer 两侧边框合并;② `.shell-panel` 去 `border-bottom-width`、`.shell-status` 改 `border-width:1px 0 0 0` + `var(--border)` 色,消除状态栏上方 2px 双线;③ `SidebarResizer` 常态线从 `--border-subtle` 提到 `--border` 与面板分隔线同色调;④ `--chrome-radius` 从 8px 收到 6px(0.375rem),回收站常态去边框改透明 hover 浅底,目录树当前行保留既定「去左色条、浅底色选中」并调成 8% 主色;⑤ `DocTabs` 增加 `chrome-tabs`/`chrome-tab`/`chrome-tab-active` 挂点,平铺下激活 tab 去 `bg-selection` 色块与圆角,只留贴底 2px 主色细线(卡片模式标签样式不变);⑥ `SettingsPage` 平铺描述/缩略图与 `DocTree` 注释同步为「轻底选中」消除过时文案不一致。sidebar-resizer + doc-tabs-drag + doc-tree-rename + settings 共 38 测试与 tsc 通过,changelog 补条目。

> 2026-12-25:欢迎页按用户偏好改为 Apple 式「无外盒、无边线」布局(用户明确不喜欢盒子套盒子):整页 `bg-background` 纯色台面(去掉 `.welcome-shell` 挂载与背景光晕)、居中品牌头(64px 图标 + 32px 无衬线标题,胶囊徽章移为底部纯文字说明)、三动作同权裸排在台面上(无外盒/分割线/图标底块,hover 才浮现 `bg-raised` 圆角柔底,保留 PRD 5.0.1 等权约束)、最近打开无卡片无分隔线、双栏 `space-y` 扁平行 + hover 柔底 + 删除 X hover 显隐;错误/非空目录确认框改为无边框浅底。清理 `index.css` 中 `.welcome-shell`/`.welcome-panel`/`.welcome-action`/`.welcome-recent-card` 死样式与关键帧。recent 4/4、tsc、vite build 过,changelog 同步。(上一版卡片式欢迎页曾漏 `items-center` 导致居左,本次用 `m-auto` 双轴居中根治。)

> 2026-12-25:UI 精修按用户使用的「卡片」风格落地(平铺模式不动):① 修掉 `index.css` 原本未限定 `flat` 的相邻面板去右边框规则(卡片模式下左栏右边框/中央左边框曾缺失),新增 `:root[data-ui-style="card"]` 精修块——`.app-shell` 台面 `color-mix(--workspace 96%, --foreground 4%)` 微沉衬出白卡(解决月白台面与白卡同色发寡)、`.shell-panel` 圆角 12px + `--border` 清晰边框 + 接触阴影、状态栏/胶囊工具栏阴影降噪;② 文档标题 `.yz-doc-title` 字号从 2.55 倍降到 2 倍(约 40.8px→32px) + `text-wrap:pretty` + tracking -0.02em 防长标题孤字(如「骤」单字成行),标题图标缩到 size-7/容器 size-10,单文件标题同步;③ `DocTabs` 激活 tab 去 `shadow-sm`(保留主色底色+底部色条既有形态);④ 右栏 `w-[272px]`→`w-64`(256px),大纲当前项改主色左条+`bg-selection`,空「无标题」置灰斜体;⑤ 引用块 3px 粗边改 2px 细边、文字从 `--muted-foreground` 提到 80% foreground 混合色;⑥ 欢迎页 `WelcomePage` 重构为两张纸面(三动作同权联排分割线+底部三勾选说明 / 双栏发丝线最近打开、hover 才显删除 X、去掉并排 Chevron 和 40px 图标方块与 animate-ping、字号不再低于 12px),修 `parentLabel` Windows `/C:/...` 前导斜杠。卡片样式只挂 `:root[data-ui-style="card"]` CSS 挂点(`shell-panel`/`welcome-panel`),不散落条件 class。新增 recent 路径用例;相关 5 文件 19 测试、tsc、vite build 通过;changelog 补 4 条 improvement。

> 2026-12-25:正文左右外侧留白(`.editor-column` 之外的滚动区空白)点击也可按高度聚焦对应行头/行尾——`focusEditorFromBlankArea` 从正文列容器上移到 `data-editor-scroll` 滚动区(原只覆盖列内 `px-16` padding),补充源码态跳过(不聚焦隐藏 PM 树)、`posAtCoords` 异常兜底与缝隙落点按上下半区取文首/文末(不再一律跳文末);正文 DOM/链接/按钮点击仍走 PM 默认。新增 `blank-area-focus.test.tsx` 5/5,changelog 补 improvement,tsc + vite build 通过。

> 2026-12-27:更新日志页面去边框化改版:去掉「卡片套卡片」的发布卡与条目卡,改为时间线式版本列表(当前版主色圆点、分组标题细线、条目纯文本 + 类型色点),筛选改为无边框胶囊,顶部搜索/筛选吸顶加毛玻璃;设置侧栏不再保留「更新日志 / 关于」入口(设置页仍保留这两个 tab 供菜单跳转);原生菜单栏「帮助」新增「更新日志」入口(菜单 action `changelog` → 打开设置并直落 changelog 分类,Windows 同样放在帮助菜单;关于仍在应用菜单/帮助菜单)。

> 2026-12-27:正文右键菜单补正常「粘贴」:此前只有「粘贴为纯文本」,复制富文本(网页/Word/微信)后无法带格式粘贴。现新增「粘贴」项,读取剪贴板 HTML 走 ProseMirror `view.pasteHTML`(经过 `transformPastedHTML` 清洗、保留加粗/斜体/列表/表格等格式),无 HTML 时回退 `view.pasteText`;纯文本粘贴合成 paste 事件以兼容 wiki 链接粘贴等 `handlePaste` 逻辑。Tauri 侧新增 `read_clipboard_html` 命令(arboard 读取 NSPasteboard/CF_HTML,Windows 剥离 CF_HTML 头),浏览器 mock 走 `navigator.clipboard.read()`;原「粘贴为纯文本」保留。新增右键粘贴富文本回归用例,`pnpm build` 与 `cargo check` 通过。

> 2026-12-25:知识库新增「目录页」:主区域整页目录(只读视图、不占标签页),按文件夹层级摊开全部文档,行内显示自定义图标/置顶标记/标签,支持按名称或标签筛选,点击直接打开文档;入口=左栏搜索框下方的伪目录行「首页」(带文档总数,搜索时隐藏,批量选择时隐藏;激活显示「返回文档」)、知识库身份下拉菜单首项「目录页」、无文档空状态的「浏览目录」(原左栏顶部目录图标入口因顶栏图标过多已移除)。首页打开时编辑器只隐藏不卸载(保留光标/滚动/撤销栈),标签栏与目录树取消当前高亮,右侧面板与状态栏字数隐藏;打开任意文档/搜索/新建/导入/图谱跳转/前进后退/进入专注模式都会自动收起首页。新增 `KbCatalogPage` + 5 用例(`KbCatalogPage.test.tsx`),changelog 补 feature。随后视觉改成语雀式目录视图:扁平行 + 虚线引导线,第一级文件夹默认展开、嵌套默认折叠(本地 `toggled`,搜索时强制展开),去掉分区边框与文件夹标题;右侧显示时间——Rust `TreeNode` 新增 `createdAt`/`updatedAt`(unix ms,`scan_dir` 取元数据),文档用 `updatedAt`、文件夹用 `createdAt`,格式 `MM-DD HH:mm`。之后改名为「首页」:入口文案「首页」(House 图标),页面头部改知识库图标 + 名称 + 统计(文档/文件夹/标签/最近更新),新增使用说明区(未筛选时显示,讲清目录/本地 Markdown/筛选用法);空状态入口同步改为「进入首页」;知识库身份菜单不再重复「首页」项(首页与知识库平级,只保留左栏搜索框下方的入口行)。

> 2026-12-25:单文件外部修改改为「先提示、不静默重载」:本地无未保存修改时,监听事件读盘确认内容真的变了 → 顶部提示条「原始文件内容发生变化，是否重新加载？」(「确定」加载磁盘版本 / 「忽略」保留当前内容),不再像原来那样直接 reload 覆盖;提示条期间若用户已开始编辑,点「确定」转既有冲突弹窗(保留我的/载入磁盘版本)避免丢本地修改;本地有修改时仍直接弹冲突弹窗。`useSingleFile` 新增 `externalUpdate` / `confirmExternalReload` / `dismissExternalUpdate`,save/saveAs/reload/openFile/close 等重置点同步清理;`SingleFileWorkspace` 复用 missing 条位置渲染 warning tokens 提示条;新增 `useSingleFile-external` 4 用例;changelog 补 improvement 条目;docs/single-file-mode.md 同步。

> 2026-12-25:修单文件模式外部修改不同步:根因有两层——① Rust `watch_single_file` 发射 `yz-single-file-event` 时 payload 用的是 canonicalize 后的 `target`(Windows 带 `\\?\` 前缀),而前端 `useSingleFile` 的 `pathRef` 存的是打开时的原始路径,`path !== pathRef.current` 在 Windows 上永远成立不了,事件被直接丢弃;现改为发射原始 `path`。② Rust 侧事件匹配 `p == &target` 直接比字符串,Windows 大小写/`\\?\` 前缀、macOS `/var` 符号链接都可能不匹配;新增 `event_targets_file`:父目录各自 canonicalize 后比较 + 文件名按平台规则(Windows 大小写不敏感)比较,临时文件/其它目录同名文件不命中。新增 Rust 用例 `event_targets_file_matches_canonical_and_plain_paths`;changelog 同步补 fix 条目。

> 2026-12-24:设置新增「更新日志」分类,数据源在 `src/changelog.ts`,按新功能/优化/问题修复展示,支持关键词与类型筛选,默认展开最新版并折叠历史版,关于页支持直跳;生产模式拦截 WebView 原生右键菜单,开发模式保留 Reload/DevTools;光标在 codeBlock 内按 Cmd/Ctrl+A 改为只选代码内容(空块也保持局部语境,不落全局全选),真实 keydown 路径覆盖。AGENTS 固化“用户可感知改动同步写 changelog”规则。changelog 数据/过滤守卫 5/5,代码块 select-all + language 专项 10/10,`pnpm build` 通过。

> 2026-12-23:正文左右/上下留白区右键不再落到系统默认菜单:EditorContextMenu 的 trigger 从「仅正文内容」上移到整个正文滚动区(YanzhiEditor 抽出 docScrollArea,含标题区与上下留白),留白区右键弹同一套文档菜单,落点解析不到时不动光标、不收起既有选区;表格单元格菜单仍在最内层,preventDefault 后外层不重复弹;源码态/无编辑器不接管(trigger 不挂载),右键保持系统默认,菜单动作不会误打到隐藏的富文档 PM 树;EditorContextMenu 新增 disabled 透传,pnpm build 与相关用例通过。

> 2026-12-23:修正文右键嵌套子菜单两处交互:Radix nested Sub 在指针打开后可能把编辑器残留焦点判成 focusOutside,先卸载 SubContent,叶子项收不到 click/onSelect,一级菜单残留;简单全局 preventDefault 又会让“移到下一项”不关闭上一个二级菜单。现 ContextMenuSubContent 只在“焦点仍在当前 Sub 内 / 焦点是编辑器且指针仍在当前 Sub 或刚打开”时拦截,焦点目标一旦是其它菜单项立即放行关闭;新增 2 条回归测试(三级 AI 点击、立即切到下一项关闭二级),pnpm build 通过。

> 2026-12-23:正文「自适应」列宽小幅放宽:内容宽度 40rem → 42rem(普通窗口),窗口 ≥1600px 时 48rem → 52rem(大屏);左右留白与固定宽度模式不变,窄窗口仍按容器收缩。纯样式调整,按验证范围不跑全量测试。

> 2026-12-23:单文件「存入知识库…」支持选择库内具体文件夹:新增 SingleSaveToKbDialog,左右分区先选知识库再选目标文件夹(含库根/嵌套层级),底部预览“文件名 + 目标位置”;Rust save_single_to_kb 增加 folderRel,文档去重与 assets 复制都按目标文件夹执行并拒绝越界路径;浏览器 mock 同步。新增 Rust 用例覆盖嵌套文件夹、资源同层落盘与路径越界;pnpm build、cargo check、cargo test 专项、浏览器 mock 端到端(选择 tech → 成功提示 tech/ai-test-doc.md)通过。

> 2026-12-23:修复选区触发 AI 后文字选中状态消失:选区气泡的快捷 AI 按钮补 mousedown preventDefault,避免点击先抢走编辑器焦点;新增 AiSelectionHighlight ProseMirror decoration,running/result/error 期间按 session.range 持续高亮原选区(焦点进浮层也不会消失),idle/取消/关闭结果自动清除。样式沿用 --selection token,不写入 Markdown;新增插件用例,目标文件 pnpm build 通过。

> 2026-11-30:去单文件模式顶部重复的「源码」按钮:SingleFileWorkspace 身份栏里放了一个 SourceModeToggle,而底部 StatusBar 本就传了 sourceMode/onToggleSource,两处同功能同快捷键;知识库模式只在状态栏有一处,现统一口径只留状态栏(SourceModeToggle 全项目仅剩 StatusBar 一处使用)。纯删减,tsc 通过,无测试依赖顶部按钮。同日修单文件模式「导出 Word / PDF 点击没反应」:① PDF 入口把知识库版 onExportPdf(首行 `!kb.currentPath` 直接 return)传给了 SingleFileWorkspace,单文件专属的 exportSinglePdf 早已写好且原生菜单在用,只是 React 入口接错线;② DOCX 的 startDocxExport 本就支持单文件,但单文件渲染分支漏了 PandocSetupDialog / DocxExportErrorDialog —— 未装 Pandoc 时 setPandocSetup 后无弹窗、失败也静默,表现即「没反应」。顺带修 DOCX 单文件资源解析三处:assetRoot 用 lastIndexOf("/") 算父目录在 Windows 反斜杠路径下得 null → 改用 parentPath(single.assetBasePath);resolveAssetPath 硬套知识库的「路径段 == assets」规则,单文件的「<文件名>.assets/」永远匹配不上、图片全降级为链接 → 抽成 isExportAssetRel(rel, layout),单文件与编辑器渲染同口径(文档目录下相对引用都算;assetRelPosix 已折叠 ..,后端另有 resource_path 前缀校验);另存为换名后 PM 树仍是旧引用 → useSingleFile 暴露 mapAssetSrc 供 DOCX 换算;未命名缓冲区的锚点改走 assetBasePath(缓存空壳 .md),未保存也能嵌图。asset-src 新增 3 用例;相关 3 文件 24 测试与 pnpm build 通过。同日单文件模式去掉「导出 Markdown」(单文件本身就是 md,换位置用「另存为…」):删 exportSingleMd 与 SingleFileWorkspace 的 onExportMd 透传(右键菜单按回调存在性渲染,自然消失);原生菜单「导出 Markdown…」照「导入 Markdown…」同款处理 —— lib.rs 把 export_md 句柄存进 ViewMenuHandles、初始 `!single`、apply_view_flags_to_menu 单文件态置灰,前端 action 兜底改为 toast 提示用另存为。docs/single-file-mode.md 同步;pnpm build + cargo check 通过。同日修「导出 HTML/PDF 的引用块与链接是蓝色、不跟随主色预设(默认苔绿)」:导出复用的 inlineStyles(clipboard.ts)把引用块左边框和 `a` 色写死成 COPY_COLORS.blue(复制用的固定色),而编辑器走 `--primary`/`--link`(settings.ts 的 applyTheme 按预设写到 documentElement)。现 inlineStyles 加可选 `accent: { primary, link }`:引用块边框跟主色并补同色 4% 底 + 右侧圆角(对齐 editor.css)、链接跟 `--link`;不传仍是复制用固定蓝。export-html 新增 resolveExportAccent:优先用调用方传的**浅色变体**(导出页固定浅色,深色模式下不把亮色落到白底;App 用新抽的 settings.accentVarsOf(accent, customAccent, false) 算,applyTheme 同一函数),未传则读文档当前 `--primary`/`--link` 计算值;自定义主色不带 `--link`,沿用编辑器当前链接色。HTML 两入口 + runPdfExport 统一传 accent。同日顺手:导出页左侧大纲当前项(字色 + 左条)与附件卡图标本走 PAGE_STYLE 写死的 `--page-blue`,改为 `--page-accent` 并在 buildExportHtml 里用解析出的主色追加 `:root` 覆盖(编辑器两处同用 --primary)。新增用例:clipboard 2、export-html 2、settings 1;相关 3 文件 44 测试、pnpm build 与 tsc 通过。同日修「导出 PDF 把代码块横向滚动条印出来」:`@media print { pre { white-space: pre-wrap; overflow: visible } }` 本意是打印折行不出条,但 inlineStyles 给每个 pre 写了**行内** `white-space: pre / overflow-x: auto`,行内样式压过样式表里的普通声明,于是打印时仍不折行、WebView2 PrintToPdf 把滚动条印进 PDF;现这两条加 `!important`(与同块 .yz-layout/.yz-toc 同理),并补 `overflow-wrap: anywhere` 兜超长无空格串、`.yz-mmd-svg { overflow: visible }` 防 mermaid 图同样印出条。导出 HTML 本身 `pre` 就是 `overflow-x: auto`,可正常横滚,未改。新增 export-html 用例 1;文件 15 测试通过。同日 PDF 导出遮罩去掉副标题「正在排版文档,请稍候」,只留一行「正在导出 PDF…」(DOCX 遮罩的副标题带「完成后会显示导出报告」信息,暂留)。同日目录树文档右键新增「创建副本」:同目录落「<标题> 副本」(重名走后端 dedupe 追加 (2)(3)),正文取编辑器当前内容(先 `beforeSwitchRef` 收 300ms 去抖稿,右键非当前文档时读磁盘);副本与原文同目录,./assets 相对引用原样可用、不迁资源;图标继承原文(setTreeIcon 回写,所以 duplicateDoc 必须声明在 setTreeIcon 之后 —— deps 渲染期求值会撞 TDZ),标签/快照不继承。实现 = useKb.duplicateDoc 复用既有 createDoc(自带 meta 排序/索引/刷新树/打开),**不动 Rust**;DocTree 照 onCopyWikiRef 穿三层,菜单项放在「重命名」之后。PRD §239 菜单清单已补。新增 useKb 3 用例,doc-tree 两测试补 prop;相关 4 文件 13 测试、tsc、pnpm build 通过。同日修「目录树拖动排序失效」:根因是 d622c00 为让原生文件拖入拿到真实路径把 `tauri.conf.json` 的 `dragDropEnabled` 翻成 true,而 WebView2 / WKWebView 一旦开启原生拖放就吞掉页内所有 dragover / drop —— 目录树排序、文档标签页排序(都是 HTML5 DnD)全部失效(本文件早有记录 L492 / L586:内部拖拽依赖 DOM 拖放事件)。取舍:保留原生拖放(真实路径是刚要的功能),把目录树与标签页的拖拽改成 **pointer 事件**驱动 —— 几何快照 / 落点判定 / 提交逻辑原样复用(beginDrag / computeHint / commitNavDrop / endDrag),只换事件源:行上 pointerdown 记起点,window 上 pointermove 越 4px 阈值才算拖,pointerup 提交,Esc / pointercancel 取消;自带上下边缘自动滚屏(HTML5 时代靠浏览器)、拖影(portal 到 body 的 pill)、松手后的 click 用「压掉紧随一次 click + 下次 pointerdown 清零」拦掉(不能用 once 监听 —— Esc 取消后若无 click 会吞掉用户下一次点击)。两个坑:① TreeRow 根元素本身是 `role=button`,排除行内控件时 closest 要与 currentTarget 比较;② endDrag 原读 pendingRelease state,window 监听是挂载期闭包,改读同步 ref,否则松手后预览会在 tree 刷新前收尾(两段动画)。**未修**:编辑器内部节点拖动(PM 内置 HTML5 拖拽)在原生拖放下同样失效,若需要可改回 `dragDropEnabled:false` 并恢复 md 拖入兜底。doc-tree-drag-flip 改为 pointer 驱动 + 新增 3 用例,新增 doc-tabs-drag 3 用例;相关 4 文件 17 测试、src/kb 全目录(export-html 一例并发超时,单跑通过)、tsc、pnpm build 通过。真机反馈「不够丝滑、有抖动」后对照 HTML5 版补了四件事:① 落点 / 滚屏 / 重渲染**按帧合并**(pointermove 在高回报率鼠标下可达 1kHz,逐事件算落点会让整树重渲染 + FLIP 反复 cancel;现在 pointermove 只记坐标 + 同步写拖影 transform,每帧一次 rAF 做滚屏 + computeHint);② 落点切换 5px 迟滞(hintChangedAtRef),消掉停在 before/after 分界线上时槽上下跳;③ 边缘滚屏阈值 28→16px、限速 ≤8px/帧(原版一靠近底部四分之一就滚,内容在指针下持续滑动 → 行每帧重新动画);④ HTML5 拖拽期间浏览器会抑制 `:hover` 并全程显示拖拽光标,pointer 版没有 —— 拖拽时 body 挂 `yz-pointer-dragging`(index.css:全局 `cursor: grabbing !important` + 禁选中),nav / 条带 `pointer-events: none` 压掉行 hover 闪烁和 cursor-pointer 盖掉抓手的光标闪烁;指针捕获改挂 nav / 条带(被拖行一进预览树就被移除,挂它身上捕获会失效;窗口外松手丢 pointerup 时下次按下视为取消重来)。测试加 `nextFrame()` 等一帧再断言。**随后踩坑(真机)**:把捕获改挂 nav 时是在 pointerdown 里就 setPointerCapture —— 指针捕获会把随后的 click **重定向到捕获元素**,行上的 onClick 收不到,文件夹 / 文档全部点不开(jsdom 测不出:它没有 Pointer Capture API)。修法:捕获只在 onMove 越过阈值、真正拖起来之后才挂,stopPointerDrag 时 hasPointerCapture → releasePointerCapture;测试装了有状态的 capture stub,断言普通点击 0 次捕获、拖起来后捕获 / 释放各 1 次。

> 2026-11-29:修单文件模式「刚打开 md 就显示未保存、关闭还弹确认」:根因是 StarterKit(Tiptap 3)内置 TrailingNode 在首次 focus 事务上 appendTransaction 补尾部空段落,Tiptap 据此 emit update,YanzhiEditor.onUpdate 不看主事务就 300ms 去抖回灌 onMarkdownChange,而 useSingleFile 的回灌回调无条件标脏(知识库模式同一链路只是被 2s 自动保存掩盖,表现为每次打开都无意义写一次盘)。两层修:① YanzhiEditor.onUpdate 主事务 `!docChanged` 直接忽略(focus/blur/选区等元事务 + 插件规范化不算用户编辑);② useSingleFile.onMarkdownChange 以内容为准——经资源映射换算后与已保存版一致就不标脏,若已脏则恢复干净(顺带覆盖「改了又改回去」不再提示保存)。新增 open-no-false-dirty 3 用例、useSingleFile-dirty 2 用例(修前均失败);editor+kb 71 文件 426 测试与 pnpm build 通过。

> 2026-11-28:修单文件模式源码态点击大纲定位错误:SingleFileWorkspace 没把 sourceOutlineController 接到 TocPanel,源码态仍用隐藏 PM 树算标题/坐标(对 display:none 编辑器设选区),点击无效或跳错;现与知识库模式同口径接上 CodeMirror 侧控制器。顺带:控制器新增 subscribe,源码变化即时刷新大纲列表(新输入的标题马上出现)。TocPanel/source-mode 测试 13/13、pnpm build 通过。同日单文件「清理未引用图片…」(讨论后定:不自动删文件,撤回必须永远完整):「更多」菜单新增入口,弹窗列出「<文件名>.assets/」里未被正文引用的文件,确认后删除,删空后目录一并移除;未命名缓冲区不提供。Rust 新增 list_single_assets/delete_single_assets(单段文件名校验 + canonicalize 后必须仍在目录内),backend/hook 同步,新增用例 1 条,cargo check 通过。同日单文件「打开的文件被删除/移动」补可见反馈:目录监听 → 读不到 → missing 的链路原本就有,但只有状态栏一行「文件已丢失」、⌘S 静默失败;现编辑器顶部加非阻塞提示条(说明 + 「另存为…」),且文件丢失时 save() 读盘失败直接转 saveAs(文档口径「保存引导走另存为」),「保存并继续」的取消提示改为「尚未另存为新位置」。新增用例 1 条。同日单文件模式新增「未命名缓冲区」:「新建 Markdown 文件…」不再先弹保存框落空文件,而是立即开一个无路径的缓冲区开始写;⌘S/「保存…」转为系统保存框选存储位置,落盘后成普通单文件(进最近打开、开始监听外部改动);关闭/切换/切回知识库/退出时有未保存修改同样询问(「保存」先选位置,「不保存」直接丢弃;挂后台「不保存」清空缓冲区);未命名时标题「未命名文档」、路径位「尚未保存到磁盘」、按钮「保存…」;插入图片/附件**无需先保存**(新建时在应用缓存落一个空壳 .md 作资源锚点,资源先写它旁边;保存选好位置后迁移到「<文件名>.assets/」并改写正文引用)。**单文件资源目录改为 Typora 式「<文件名>.assets/」每篇自带 + 可读文件名「<原始名>-<短哈希>」**(Rust save_asset/import_asset 加可选 assets_dir/name_hint,知识库模式不传、行为不变;另存为换名/换目录也迁移资源并改写引用;编辑器节点不动,读取/导出/保存按「旧→新引用」映射换算,不重载不丢光标);backend 新增 importSingleAssetFromPath;未命名时跳过「允许创建 assets 目录」二次确认,因为写的是应用缓存),「存入知识库」仍需先保存;未命名暂不写崩溃草稿(单槽按路径,避免覆盖其它文件草稿)。useSingleFile 的 active 与 filePath 解耦,saveAs 允许无路径、save 无路径转 saveAs、新增 newUntitled(同步重置状态避免闪回);新增 useSingleFile-untitled 6 用例(含未命名直接插图 + 保存迁移 + 另存为换名迁移),cargo check 通过,docs/single-file-mode.md 同步。kb 模块 164 测试与 pnpm build 通过。同日状态栏整排交互按钮补 cursor-pointer 手型(Tailwind v4 preflight 下按钮默认箭头):字数统计、源码切换、专注、打字机、未识别条目、AI 取消;左栏回收站此前已有。pnpm build 通过。同日「没有打开的文档」空状态页按 frontend-design 重做:去掉灰色图标方块 + 居中英雄段 + 底部卡片的通用空状态壳,改为左对齐起始栏(m-auto 垂直居中、溢出可滚),最近文档升为主内容(发丝分隔、行悬停外扩 8px、目录右对齐、title 显示全名),整页只留「新建文档」一处主色;文案精简为「新建一篇,或从最近打开的文档继续」。只用既有 tokens,pnpm build 通过。同日回收站弹窗按 frontend-design 做视觉重整:去掉「外框套卡片」的双层边框,列表贴边铺满、行间发丝分隔、选中行主色左色条(与目录树平铺风格同语言);搜索改填充式无边框 + 安静的「全选 N 项」;图标内联(文件夹主色/文档弱化),文件夹篇数右对齐不再用「·」拼 meta;文案改用户视角(「回收站是空的」+ 指引、「没有找到「x」」+ 清除搜索、「恢复 N 项」),去掉「顶层条目」系统话术;破坏性操作仍隔离在页脚左侧与确认条。只用既有 design tokens,kb 模块 160 测试与 pnpm build 通过。同日目录树拖拽加动效并修抖动/卡死:落点从细线提示升级为「预占位槽」——拖拽预览树移除被拖行、在 before/after 落点插入占位槽(按被拖条目真实样式渲染:图标 + 标题 + 同高,虚线主色框),周边行 FLIP 上下滑 180ms 让位。抖动/卡死根因是落点判定读「正在动画中的行」的实时矩形(行一动判定就变、判定一变布局又动 → 自激),现改为拖起时快照行几何(导航内容坐标),判定只看「快照 + 指针」,与预览布局解耦(预览增删的行都不参与判定,数学上落点不变);FLIP 测量前取消上一轮未播完动画,避免基线被中途位置污染。落点判定上移到 nav 统一处理(行/槽/空白同一口径),松手后预览保持到 tree 刷新再收尾(600ms 兜底);into 拖入文件夹仍走原有高亮,置顶行保留细线兜底;prefers-reduced-motion 与 jsdom(无 matchMedia/animate)守卫。同日二轮打磨:①FLIP 的 First 改为「提交新落点前」(dragover 内、React 渲染前)捕获当前视觉位置(含未播完动画位移),连续拖动不再「瞬移到上一轮终点再重新起步」,松手收尾同样从预览位置起步;动画 200ms。②行 hover 统一走 bg-hover token(比 bg-raised/60 明显),所有树行加 cursor-pointer 手型;拖拽期间不出现 hover 底色(仅保留「移入文件夹」的落点高亮)。③修「拖动时没有过渡动画」:computeHint 每次 dragover 都返回新对象,setDropHint 无条件调用 → 每次 mousemove 重渲染 → layout effect 每帧 cancel 上一轮动画,动画永远播不完;现落点(path+zone)不变就不 setState。新增 doc-tree-drag-flip 回归(落点变化才建动画;同落点连续 dragover 不建动画、不 cancel),kb 模块 160 测试与 pnpm build 通过。新增 dropHintAt 纯函数 + 5 用例,kb 模块 159 测试与 pnpm build 通过。同日修复代码块多一行空内容:CommonMark 规定闭合围栏前的换行属于代码内容,markdown-it 输出的 <pre><code> 因此带尾换行,PM 解析成一个空尾行(行号列与视觉各多一行);CodeBlockCard parseHTML 现用 getContent 在解析时剥尾换行,与 serialize.ts 落盘口径一致,代码内空行与缩进代码块不受影响。新增 code-parse.test.ts 6 用例,tab-indent 一条断言不再依赖解析残留的尾换行;全量 pnpm test 482/482 与 pnpm build 通过。同日去除知识库状态栏右下角与左上角重复的路径展示;完整路径统一由左上角知识库菜单提供「复制知识库路径 / 在文件管理器中显示」，单文件模式同理只保留头部路径。同日重写「开始使用.md」为「先做这 3 件事」+ 写/整理/连接/备份/可选 AI + 常用操作速查,TS 与 Rust 同步。仅影响新建知识库,已建库的「开始使用.md」属于用户数据不回写。同日去掉对话框 footer 的黑色上边线,改为更轻的 muted 底色。失效双链弹窗重做为断链图标 + 目标名 chip + 无分隔 footer,聚焦主恢复动作「搜索同名文档」。新增统一 ConfirmDialog(图标色块 + 标题说明 + 无分隔 footer),迁移 AI 配置、非空/已是知识库、外部修改、单文件未保存/草稿/assets/存入知识库、外链图片导出等二次确认;全局 Dialog 改圆角 2xl、17px 标题、无灰底 footer。修复重命名/移动后双链引用文档若开在其它 tab 时仍显示旧链接:rename/move 现在会让被联动改写文档的 docCache 失效,切回时从磁盘重读;补 useKb 回归测试。修复右键菜单「新建子文件夹」后重命名框失焦:右键菜单关闭时不再把焦点还给触发行(仅该动作抑制一次回焦),加号下拉路径不受影响。启动时系统「打开方式」带来的 Markdown 现在先保持 WorkspaceLoading,等 pending 文件消费并打开完成后再进入单文件,不再先闪欢迎页。单文件模式新增「新建 Markdown 文件…」:原生文件菜单与「单文件 ▾」菜单均可选择保存位置,创建空白文件并立即打开。智谱服务商 Base URL 改为 https://open.bigmodel.cn/api/v1,旧 /api/paas/v4 配置读取时自动迁移。修复智谱 /api/v1 模型列表:兼容 models[].slug 新 schema 与 {code,msg,success:false} 错误体;对话补全仍走 paas/v4/chat/completions(本应用只支持 Chat Completions)。同时拒绝把 URL 当 API Key 保存,并自动清理误写成 URL 的 .ai-key 缓存,避免鉴权失败被误报为“无模型”。

**MVP / V2 / V3 功能已齐(含 BYOK AI-0/1/2 + AI-3 卡片)**。2026-11-26:修复 Windows PDF 大纲书签全部跳到第一页顶部:根因是导出 HTML 由 DOMParser 生成、未挂载,Chromium 的 getComputedStyle(heading).position 返回空串而非 "static",旧判断因此没给标题加 position:relative,Windows PrintToPdf 把所有绝对定位的隐形标记排到第一页左上角;现改为显式给标题设置定位容器,并在 Windows 侧用 pdf-extract OutputDev 逐字符反查标记 y 坐标写 `/XYZ`,macOS 仍走原有 page/top 标记链路。2026-11-22:主色预设从 6 色扩到 12 色(新增雾蓝/靛蓝/梅紫/玫瑰/琥珀/石墨,原青碧更名黛青),默认主色改为苔绿(当日由黛青改定;存量用户保留已存偏好,仅缺失字段回默认);预设覆盖变量补 --link,正文链接色跟随主色(浅色比主色深一档保 AA,深色提亮一档;高明度深色预设主按钮用深字保对比),--selection 本就走 color-mix(--primary) 自动跟随;设置页主色选择器从 3 列卡片改为一行 12 个色块方块,悬停 title 显示名称、点击即选中,方块下保留「当前:X · 默认」说明与自定义主色入口;PRD §8/§12 与 settings 测试同步更新。同日:Word DOCX 导出语法高亮改为跟随设置的代码块主题——新增 6 个 Pandoc syntax-highlighting 主题文件(github-light/dark、one-dark-pro、monokai、dracula、night-owl,槽位色取自 index.css 各 data-code-theme 块,映射与 yanzhi-highlight.theme 一致),DocxExportRequest 加 codeTheme 字段由前端传入,Rust 按主题选资源文件(未知回砚知主题);已用 pandoc 3.10 实测 dracula 主题产物 styles.xml 命中主题色。同日追加五项:①Word 参考模板按主题生成 6 个变体(SourceCode 底色=主题 code-bg,VerbatimChar=code-emb),设置提供「Word 代码块配色」三态(默认无主题,可选跟随当前主题/砚知默认),Rust 侧 highlight/reference 成对按主题解析(用户显式 reference 仍优先);②光标恢复修复:保存点越界不再夹到文末(避免打开文档光标落底、滚动被选区滚进视口顶掉),滚动补写窗口 30→90 帧;③设置→导出新增「附带文件名标题」开关(HTML/PDF,exportDocTitle 默认开,export-html includeDocTitle 贯通四处导出);④单文件模式编辑器右键导出补齐 Markdown/离线 HTML(原来只有 Word/PDF);⑤目录树批量选择模式右键菜单顶部新增批量分区:移动到(N 篇)/移入回收站(N 篇),走既有 onBatchMove/onBatchTrash。2026-11-21:再加空标题 IME 守卫:composition 开始时记录空 heading,结束后若文本被 WKWebView 映射回同级 paragraph 则恢复原层级,避免首输入标题退回正文。修复空文档占位符误入新表格:整篇空判断收敛为「单个空段落」,避免全是空单元格的表格被 isNodeEmpty(doc) 递归判空后在每个 cell 显示「开始写作…」。同步修复同一 PM 实例切换文档后 undo 栈残留,导致新文档 Cmd/Ctrl+Z 回退到其他文件内容的问题;换文与源码↔排版切换会重置对应无效 history。修复系统菜单预定义 Undo/Redo 只走 WebView 原生撤销、无法回滚工具栏 PM command 的问题——⌘/Ctrl+Z 与 ⌘/Ctrl+Shift+Z 改为原生菜单转发前端,排版态调用 PM history,源码态转发 CodeMirror history,普通输入框仍走原生撤销。标题 H1–H6 徽标改按标题盒垂直居中,修复 badge 自身 em 定位造成的偏上;查找匹配改为按外层编辑滚动容器定位,输入搜索/上一个/下一个都会把目标滚动到视口中线;编辑器查找条改为浮层覆盖,打开时不再挤压/顶下正文;文档标签栏恢复单一原始形态,但激活标签增加主色底色/下划线以增强区分,且不显示外框;开库恢复历史标签页时自动把当前 tab 滚入可视区,并展开当前文档所在目录后定位到目录树行;知识库编辑区对齐语雀布局,移除工具栏上方独立导航/面包屑行,标题移入正文同一滚动列并增加上下呼吸间距,标题与正文一起滚动;首行清空后 Backspace 可删除空首块,Undo 历史深度保持 100 步;标题左侧新增无底色无边框的大号可点击文档图标,可直接打开图标选择器并同步目录树/标签页;工具栏调整为 44px,内部工具条 36px 且上下留边距,按钮点击区收敛到 32px;同步修复 flat 主题固定 `2.25rem` 覆盖导致新高度不生效;工具栏标题下拉选中态改为背景色高亮,不再显示对勾;修复 PDF 大纲书签三段链路:标记不再被 `overflow:hidden` 从打印文本层裁掉;macOS A4 重绘前把目标页与标题 y 坐标写入标记,书签用 `/XYZ` 把对应标题滚动到窗口顶部,同时避免裁剪文本层重复导致页码/位置错乱,并默认折叠各级书签容器;PDF outline 子节点补齐 `First`/`Last`,`Prev`/`Next` 改按同父节点连接,避免二级及以下标题在阅读器侧栏不可达。2026-11-20:四种导出(Markdown / 离线 HTML / PDF / Word)统一**补文档标题**——正文没有同名 H1 时在产物顶部加一个标题,让导出文件脱离砚知后仍自解释;口径收敛到 `src/export/doc-title.ts`(正文已有同名 H1 就不重复加;标题里的 `#` 全转义,防 Markdown 的 ATX 标记与行尾闭合序列吃掉);HTML/PDF 用 `.yz-doc-title` 横幅(标题是文档名,**不进大纲**),Word 走 Pandoc `meta.title` 渲染成 Title 样式段落。同步修复导出 PDF 的灰底:`@media print` 块被排在了基础 `body` 规则之前,同优先级下后写的 `background: var(--page-bg)` 赢了,导致打印仍是暖灰底 —— 把打印块移到样式末尾即可。另外:HTML 导出新增**左侧大纲侧栏**——导出页改为「大纲 + 正文」两栏,大纲由正文 H1~H6 自动生成(标题带 `sec-N` 锚点、点击跳转、滚动高亮当前标题、层级缩进,可折叠;窄屏移到正文上方并默认折叠,打印/PDF 版隐藏只留正文);无标题文档不生成大纲,正文仍按 848px 居中。2026-11-19:修复裸 URL 自动链接把「URL 后紧跟的逗号+括号」整段吞进链接(输入/粘贴路径改用 linkify-it,与 md-open 同引擎一致截断);设置 → 编辑器新增内置离线代码块主题(跟随砚知/GitHub/One Dark Pro/Monokai/Dracula/Night Owl),fenced 代码块、Markdown 源码 fenced 区、Raw HTML 源码态与 HTML/PDF 导出同步;行内 code/`` 标记与 Mermaid 图表预览不受主题影响(修复深色代码主题下行内代码被染成深底黑字;Mermaid 源码编辑区单独使用代码主题,图表区跟随应用浅/深色),不写入 Markdown;2026-11-18:代码块高亮改走 Shiki 官方语言注册表(vue/svelte 等全部内置语法仍懒加载),语言选择器支持自定义输入;Raw HTML 源码态复用 HTML Shiki 高亮与标签/属性 token。Raw HTML 块新增 **点击渲染内容 → 该块切源码态**(光标落到点到的字符上),点别处/失焦/Esc 回渲染视图;2026-11-17:Raw HTML 块改为直接安全渲染,无块内预览/源码切换按钮(历史能力已移除)。HTML 导出已按编辑器卡片形态渲染代码高亮、Mermaid、KaTeX 公式、Callout、Details、附件卡与 Raw HTML 安全预览,并在导出文件内嵌公式字体。Markdown 源码模式的代码块 token 与底色已复用排版视图 Shiki 的 --code-* / --code-bg 色槽。2026-11-14:格式工具栏在 Windows 上不再冒出横竖滚动条;源码模式开关在状态栏左下、单文件路径行和菜单「显示 → 源码模式」(面包屑右侧入口已去掉),⌘/Ctrl+/ 仍可用;更改图标弹窗在 Windows 上延后挂载网格、先关窗再写 meta,减轻打开/点选卡顿;2026-11-15 进一步改为 7 列大图标 + 固定行高虚拟滚动,关闭时正常卸载 Radix 遮罩,目录树本地覆盖与 meta/标签页刷新错峰,并定位到 Win32 菜单重建导致的整窗抖动(见下)。DOCX 语义导出代码完成(PM doc → Pandoc AST,可选外部 Pandoc + 外链图片受控嵌入;行内代码导出内容已修复不丢字,真机验收待做)。PDF 导出已改为主窗口内离屏子 WebView 直出:复用自包含 HTML,不创建/弹出独立 OS 窗口;Windows WebView2 PrintToPdf 无弹窗生成文件并真机冒烟通过。2026-11-16 macOS 修复隐藏 WKWebView 加载挂起(不再 hide,仅屏外 + 禁 inactive scheduling),并将 createPDF 连续画布矢量重绘为 A4/16mm 边距;同时绕开 rfd save 在 Tauri async command 中的挂起问题,HTML/PDF 保存面板改用 NSSavePanel 直调。分页不再硬切标题/段落/列表项/代码块/表格/卡片,并修复 WKWebView 200 英寸内部 chunk 与 A4 边界交错导致的错序/重叠;87 页合成长文在 chunk 临界页连续无漏行,真实文档 9 页抽检通过。导出中提示只说明“正在排版文档”,成功提示常驻并支持「在文件管理器中显示/关闭」。DOCX 测试已覆盖生成后回读正文,标题/列表/表格/代码/Mermaid/双链/提示块/折叠块/附件/公式内容均逐项断言。2026-11-13:知识库新增浏览器式文档标签页(Phase 1+2:打开/激活/关闭/关闭其它/关闭左侧/关闭右侧、拖拽排序、被遮挡 tab 激活后自动滚到可见、中键关闭、右键菜单、⌘/Ctrl+W 关闭、Ctrl+Tab 与 Shift+[ ] 前后切换、⌘/Ctrl+Alt+数字直切;tab 使用目录树自定义图标;右键与原生文件菜单的三种导出格式收进「导出」二级菜单;`.yanzhi/workspace.json` 持久化;单个编辑器实例复用,切换前强制保存,失败阻断,重命名/移动/删除自动同步 tab;正文双链默认当前 tab,⌘/Ctrl 或中键打开/切换 tab);设置 → 外观 → 正文排版新增正文列宽,默认自适应,可固定 600–1200px(标题/正文/源码/工具栏/帮助同列,窄窗口仍自动收缩);外观默认正文行高从 1.75 收紧为 1.6(导出/复制 HTML 的默认排版同步);排版视图普通文本/代码块与 Markdown 源码视图的 Tab 缩进宽度可在设置 → 编辑器调整为 1–8 字符,Shift+Tab 可缩回光标前缩进或行首缩进(列表升降级、表格切换单元格语义保留);Markdown 普通文本中的 `=`、`===>`、`======>` 不再被误识别为高亮或反斜杠转义,`==高亮==` 方言保持可用;开库/首启装载期改为工作区 loading,不再先闪现未命名空文档;2026-11-12:新增全文档 Markdown 源码模式(工具栏 + ⌘/Ctrl+/,基于懒加载 CodeMirror 6 + Lezer Markdown/GFM 的 HBuilder/Typora 式彩色主题(H1–H6 分级配色、链接下划线、代码块轻底色与按语言懒加载的真实 parser 多色 token 着色(C/C++/CSS/HTML/Java/JS/JSON/Python/Rust/Go/Shell/Bash/SQL/TS/XML/YAML,未识别语言通用回退));与排版视图同内容列/纵向滚动容器、无边框,编辑器高度自适应且不单独纵向滚动,排版/源码双向按滚动比例恢复当前阅读位置(首次源码 chunk 懒加载时等待可滚动布局出现后再恢复),源码编辑自动保存,长行在正文列内软折行且不出横向滚动条,右侧大纲在源码态按 CodeMirror 行定位、点击可跳转并联动高亮,代码块使用浏览器原生 selection 保证在彩色代码块背景上可见可选);裸 URL/外部编辑器转义 scheme(`https\\://`)打开即解析为链接;目录树内置图标与右键更改图标上线；2026-11-11:整段 http(s) 图片地址粘贴即转外链图片；未知扩展名 URL 由用户粘贴触发单次图片解码识别。2026-11-03:关闭窗口保持后台;单实例托盘;AI 结构 + 卡片(代码解释改写 / Mermaid 生成修正 / 公式)。签名/公证与 IME 真机回归仍待。2026-11-17:修复新建文档后立即输入正文、再改标题按 Enter 时正文被清空的问题(编辑器 300ms 去抖稿与同文档改名重载的竞态);Markdown 源码粘贴(含 VS Code 源码 HTML 与 PM 源码副本 HTML)改为直接解析进排版视图;HTML 注释以轻量注记可见保留、独立线上 img 转原生图片卡片。

## 里程碑(PRD §11.4 工期表)

### M1 编辑器内核 ✅ 已完成(d19d44e)

统一 Schema、YanzhiEditor 组件(md 进/md 出单路径)、格式工具栏、H1~H6 快捷键(⌘/Ctrl+1~6,重复当前层级回正文)、斜杠菜单(含日期/时间 6 种静态纯文本格式,本机时区、不自动更新)、md 往返 fixtures 14/14。
基础轮子:阶段 0 往返管线(e828162)、块编辑模式移除(PRD v1.5,9eb6d7d)、macOS 右键菜单汉化(Info.plist)。
2026-11-01 交互补充:空白文档的正文区域撑满可视编辑列;点击留白可聚焦。2026-11-03:左右白边按点击高度落到最近一行(不滚文末),上方→文首、下方→文末;正文/链接/按钮仍走 ProseMirror 默认。

### M2 卡片与面板 ✅ 已完成(11134d1)

| 子项 | 状态 | 说明 |
| --- | --- | --- |
| TOC 大纲面板 | ✅ | 滚动高亮联动、点击跳转、可折叠 |
| 代码块卡片 | ✅ | hover 语言切换/复制、行号列;`src/editor/extensions/code-block-card.tsx` |
| Shiki 语法高亮 | ✅ | `src/editor/extensions/code-highlight.ts` + `shiki-langs.ts`:PM decoration + css-variables 语义槽位 → `--code-*` token;2026-11-18 起语言候选/懒加载统一走 Shiki 官方注册表(vue/svelte/astro 等可用),别名归一,选择器允许自定义语言;HTML/Vue 等 markup 用 TextMate scope 拆标签名/属性名。代码主题通过正文表面的 data-code-theme 切换 design tokens(内置离线,不联网;行内 code 走独立 --inline-code-bg,避免被深色代码主题染黑);Raw HTML 源码态复用同一 HTML tokenizer,并按行补换行保证高亮层与 textarea 对齐 |
| 表格编辑工具条 | ✅ | 光标入表浮现:行/列增删下拉 + 整列对齐 + 删表;`table-utils.ts` + `toolbar/TableToolbar.tsx` + 表格基础样式;**列宽拖拽**(`Table.resizable`,colwidth 会话级,GFM 无列宽语法,重开回均分);**单元格悬停复制**(设置/表工具条复制图标同源 `tableCellCopy`,默认关,`TableCellCopy` 浮层);**单元格右键**(`TableContextMenu`,按点中的行/列插删行列、对齐、删表,右键分「行操作」「列操作」「单元格」三组:行/列用数量框+勾选插入,「单元格」下「复制内容」复制当前格纯文本;2026-11-19 修复设置对齐后恢复光标被放到单元格开头、继续中文输入插到旧文本前的问题,改为按右键落点取位并夹回当前格;另加 `table-ime-caret.ts`,WKWebView composition 结束后若居中单元格选区提前,按提交文本把光标修回文本末尾;悬停复制开关只留工具条/设置,2026-11-06;前一日换 Radix 多级菜单并统一 `context-menu`/`dropdown-menu` 视觉) |
| 粘贴清洗 | ✅ | `paste-clean.ts`(transformPastedHTML):样式/脚本/私有 XML 丢弃、追踪参数剥离、合并表格降级纯文本、外部任务列表转 taskItem、外部颜色吸附预设色;2026-11-17 起Markdown 源码(纯文本、VS Code 源码 HTML 或 PM 源码副本 HTML)经 `markdown-paste.ts` 统一解析进排版视图(语义富文本仍走 HTML 清洗,代码块内原样) |
| 图片卡片 UI | ✅ | 选中图片浮层(宽度档位/对齐/放大 lightbox)+ **左右手柄拖拽改宽**(20%–100%);width/align 会话级不进 md |
| 文字颜色(语雀式色卡) | ✅ | §10 方言 `<font color>`:色卡 8 色 + 默认清除(`extensions/font-color.ts` + 工具栏 Palette 下拉);粘贴吸附(黑白灰摘除/彩色吸附最近预设色);序列化公共 mark 外提 |


2026-11-19 验证:`pnpm test` **413/413**、`pnpm build` 通过;新增官方语言表/自定义语言、vue/html token、Raw HTML iframe 点击与源码高亮对齐、内置代码主题与导出主题、行内 code 与 Mermaid 图表预览不受代码主题影响回归;同日追加表格默认对齐统一(表头不再默认居中,新增 `table-align-default.test.ts` 7/7)与左栏宽度可拖拽(新增 `sidebar-resizer.test.ts` 9/9)。
注:PRD 把「[[双链]]+跳转/前进后退」也列在 M2,但跳转依赖知识库文件系统,**挪到 M3 与目录树一起做**。

### M3 知识库与系统 🔨 进行中

| 子项 | 状态 | 说明 |
| --- | --- | --- |
| fs 命令层(Rust) | ✅ | `src-tauri/src/kb.rs`:扫描/读/原子写/新建(重名 ` (n)`)/重命名/移入回收站/meta 读写/最近打开(recent.json 含 lastDoc);tauri-plugin-dialog |
| 后端双实现 | ✅ | `src/kb/backend.ts`:tauri(invoke)/ browser(localStorage mock)同构,`pnpm dev` 纯浏览器可开发 UI |
| 首启欢迎页 | ✅ | PRD 5.0.1:一句话产品 + 三行说明 + 新建/打开同权重 + 最近打开 + 非空目录「仍要在此创建」确认 |
| 目录树左栏 | ✅ | 共 124 个内置 Lucide 图标(普通图标 60 个 + 彩色线条图标 40 个 + 无底色面性彩色图标 24 个,无底色/内边距且不缩小图形,彩色仅取 design tokens 并浅深自适应),右键「更改图标」弹窗可搜索,所有分组同页展示为紧凑 14 列网格,可恢复默认;偏好 ID 存 `.yanzhi/meta.json` 的 docs/folders 对应 key,重命名/移动随既有 meta key 迁移,未知 ID 回退默认,不进 Markdown;递归渲染/折叠/当前文档高亮;行操作语雀式两级:文件夹 hover「+」下拉(新建文档/子文件夹),重命名/移入回收站进右键菜单;文件夹内新建文档会展开父夹、打开并在目录树高亮新文档,不自动进入重命名(模板弹窗确认后同口径);文档右键可复制双链引用(唯一名裸写/重名路径写法,不兼容字符禁用;整段纯文本双链粘贴会立即解析成 wikiLink,而非等重开文档);重命名 = 行内编辑;文件夹改名重写当前路径与前进/后退历史;拖拽排序见「排序与折叠」;E2E `folder.js` |
| 文档打开与自动保存 | ✅ | openDoc(切换前冲刷)+ 2s 去抖落盘(临时文件+原子替换);状态栏保存状态 + 库路径 |
| 标题 ↔ 文件名 | ✅ | 标题输入框(语雀式,正文上方)= 文件名去 .md;改名 debounce 800ms → rename_entry + 树刷新 |
| 字数统计 | ✅ | 状态栏:全文常显,有选区显「选区/全文」;中文按字西文按词(`word-count.ts` + 6 用例) |
| icon 悬停提示 | ✅ | `src/components/hint.tsx`(radix Tooltip 400ms,替代原生 title 的 1-3s 不可控延迟);icon 类全量接入(工具栏/树/查找条/图片工具条/状态栏/导航按钮/**右键删除项**——文件夹含篇数提示),并注入 aria-label;文本截断类(长路径/长标题)保留原生 title |
| 左侧目录收起 | ✅ 2026-12-30 | 与「右侧面板」对称的独立显隐:`settings.showLeftSidebar`(默认 true,持久化),「显示 → 左侧目录」勾选项(Windows 自绘 / macOS 原生菜单同步)、`⌘/Ctrl+Shift+L` 快捷键(可改键)、左栏头部 `PanelLeftClose` 收起按钮;收起后左栏与拖动条一起隐藏,标签栏最左侧出现 `PanelLeft` 唤回按钮;专注模式退出后保持此前左栏显隐,单文件模式该项置灰 |
| 专注模式 | ✅ | ⌘/Ctrl+Shift+F 或状态栏按钮,隐藏左右栏突出正文;子项打字机滚动(`settings.typewriterMode`,默认关,仅专注态生效) |
| 复制为纯文本/HTML | ✅ | 工具栏复制下拉;tauri 走 clipboard-manager 插件原生写富文本(writeHtml + 纯文本回退),browser 走 navigator.clipboard;复制 HTML 注入内联样式(`clipboard.ts` inlineStyles:表格边框/代码底色/标题字号等,目标环境无 token 体系用固定浅色值) |
| [[双链]] 跳转 | ✅ | `[[` 检索菜单(重名强制路径写法 §517)/手打 `[[x]]` inputrule 即时成链/单击跳转(语雀式)/失效 toast;前进后退:⌘[ ⌘] 或 Alt+←/→ + 标题行按钮;mock E2E 全通(`wiki.js`) |
| 重命名联动更新引用 | ✅ | rename 时全库替换 `[[旧名]]`(裸名/路径/别名;文件夹仅 [[…]] 区间内段级替换);Rust `kb.rs` 与 mock `wiki-refs.ts` 同构;改名 toast「已更新 N 处」;当前文档被改写自动重载 |
| 文档内查找/替换 | ✅ | ⌘F 浮条即时高亮(不区分大小写)/Enter 步进/⌥⌘F 替换行(当前/全部,可撤销);`find-replace.ts` PM plugin + `toolbar/FindReplaceBar.tsx`;E2E 全通(`find.js`) |
| assets 落盘 | ✅ | 粘贴/拖拽/文件选择(斜杠菜单+工具栏)→ 内容哈希 FNV-1a 16hex 命名 → 文档所在 `assets/` → `./assets/x.png` 相对路径;2026-11-11 起自动压缩不输出 WebP(无透明 → JPG q85,有透明 → PNG,SVG/GIF/编码失败保留原图,WebP 源图强制转 JPG/PNG);渲染经 assetProtocol(tauri)/dataURL(mock),md 真源不污染;`asset-src.ts` 解析注册表;**移动文档时 Rust/mock 同步复制被引用资源并改写路径(9.3.4)**;2026-11-11 追加整段 `.png/.jpg/.jpeg/.gif/.webp/.svg/.avif/.bmp/.ico` http(s) 地址直接转外链图片;未知扩展名 URL 先保留链接,再由用户主动粘贴触发一次 no-referrer Image 解码识别,成功替换为图片/失败保持链接(10s 超时,代码块不接管);粘贴清洗会修复 `img src` 被 `[url](url)` 包住的富文本形态 |
| 全局搜索 | ✅ | `search.ts`:FlexSearch 三路索引(标题8/路径4/正文1 加权,位次×权重自算排序),CJK bigram+单字、西文整词;160ms 去抖下拉 + `<mark>` 片段高亮 + ↑↓/Enter;点击打开文档;正文命中才联动⌘F 定位(标题/路径-only 命中只打开不触发文档内查找);空态「重建索引」+ 树菜单入口;增量更新(保存/新建/改名/删除) |
| 外部监听 | ✅ | Rust notify v8 + 400ms 静默窗去抖 → `kb-fs-event`;前端自写抑制窗 1.5s;无 dirty 静默重载,有 dirty 弹窗「保留我的/载入磁盘版本」 |
| 回收站 UI | ✅ | `TrashDialog.tsx`:列表(文件夹含篇数)+ 单条/批量恢复/**单条彻底删除/清空**(确认条,destructive 样式);批量恢复遇同名冲突默认恢复为新名称,避免静默覆盖;原路径冲突三选一(覆盖/新名称/取消),KbConflictError 跨端同构。回收站永久保留、无自动清理。入口 = 左栏底部文字项 |
| 排序与折叠 | ✅ | `meta.ts`:sortIndex 持久化(`.yanzhi/meta.json`,300ms 去抖),指针拖拽排序(2026-11-30 起用 pointer 事件替代 HTML5 DnD,原因见踩坑;before/after 同组改序,into = **移动到文件夹**,文件夹 25/50/25),禁拖自身子树;**跨组 before/after = 移动 + 按落位排序**(orderedPaths 传入 moveEntry 走 `applySiblingOrder`,into 落尾 `moveMetaToTail`);折叠状态持久化。**移动 = Rust `move_entry`**(改父目录、名字不变、同名冲突报错、幂等)+ mock 同构:meta 键/折叠键前缀迁移、路径写法 `[[双链]]` 前缀改写(裸名不动)、当前文档/前进后退历史重写;`dragDropEnabled` 现为 true(原生文件拖入要拿真实路径),页内 HTML5 拖放随之失效,目录树 / 标签页拖拽已改 pointer 事件(踩坑清单) |
| 导入导出 | ✅ | 导入 md(文件选择 → `![...](...)` 非 http/data/绝对路径图片迁移进 assets + 引用改写);导出当前文档 md / 离线 HTML(`export-html.ts`:图片转 dataURL + 内联样式,语雀式 780px 页面);mock 走 DOM input/blob 下载同构 |
| 反向链接面板 | ✅ | `backlinks.ts`(WikiRefIndex 出链索引,与搜索索引同点位增量维护)+ `BacklinksPanel.tsx`(右栏大纲下方分区);裸名/路径/别名三写法归一按目标聚合(解析与点击跳转同构 `resolveWikiTarget`),同源多引用计 ×N;来源入回收站 → 灰态「已删除」,点击引导去回收站(5.1.1-3);点击正常行 = 打开来源 + 查找条带词定位;Rust 新增 `read_all_trash_docs`;右栏改共享 aside,TOC 折叠从竖条改为分区头 chevron |
| 设置与主题 | ✅ | §8 设置基座:Rust `get_settings`/`set_settings` + `src/settings.ts`/`useSettings`;外观(含界面风格卡片/平铺)/阅读参数/卡片边框/图片压缩/搜索重建/打字机等齐全;入口 = 原生菜单设置(`⌘,`)与设置独立窗(左栏齿轮已移除) |
| 未识别条目认领 | ✅ | 5.2.1:`meta.ts` 纯函数 + `OrphanMetaDialog.tsx`:支持逐条认领/丢弃、多选同名批量认领、批量丢弃;认领选择器同名优先,丢弃带确认;入口 = 左栏底部条件渲染「未识别条目 N」+ 状态栏轻提示;失联扫描点 = 开库 / 外部监听树刷新后 / 整理动作后。失效双链保留「搜索同名文档」引导 |

### 设置窗口化 + 关于页(Typora 式,2026-10-30)✅ 代码完成(菜单/独立窗可按需真机抽检)

用户需求:设置开独立窗口、左右分类布局、加启动选项、主色长方形带名字、菜单可定制、关于页介绍项目;追加:显示菜单控制右侧面板/工具栏。

| 项 | 状态 | 说明 |
| --- | --- | --- |
| 设置独立窗口 | ✅ 代码完成 | Tauri:`open_aux_window` 命令建/聚焦 label=`settings` 窗口(url `index.html#/settings[?tab=]`,780×560);`main.tsx` 按 hash 分流到 `SettingsWindow`(不挂主 App)。浏览器 dev/E2E 回落 Dialog(`SettingsDialog` 薄壳,同一 `SettingsPage` 组件)。capabilities `windows` 加 `settings` |
| 左右分类布局 | ✅ E2E 过 | `SettingsPage`:左导航(通用/外观/编辑器/图片/搜索/关于,icon+文字)+ 右内容(`settings4.js` ①) |
| 启动选项 | ✅ E2E 过 | 新增 `AppSettings.launch`(last/welcome,默认 last=5.0.4-1 行为);useKb 首启读设置门控自动直开;PRD §8 已同步补【通用设置】 |
| 主色长方形色板 | ✅ E2E 过 | 3 列卡片:色块(h-7 圆角矩形)+ 名称,选中 ring;六色名:语雀蓝(标默认)/紫罗兰/苔绿/青碧/暖橙/绯红(`settings4.js` ③) |
| 菜单全量中文化 | ✅ 代码完成,图标待肉眼验 | 弃用「默认菜单+insert」,改 `Menu::with_items` 全量重建:砚知/文件/编辑/显示/窗口/帮助。系统预定义项由 macOS 提供原生快捷键与行为;自定义动作项改用 `IconMenuItem + NativeIcon` 显示左侧原生模板图标。设置紧邻「关于砚知」下方,使用 `NativeIcon::Advanced` 真实齿轮并右侧显示 `⌘,`(`PreferencesGeneral` 实际是开关图,已弃用);可勾选分区保留系统勾选标记 |
| 关于页 | ✅ E2E 过 | 设置「关于」分类:品牌块 + slogan「一方砚,存所知」+ <100 字释义 + 本地优先/开放格式/数据自持三行 + 版本(`src/version.ts` 读 package.json);菜单「关于砚知」= 设置窗直落 about tab(已开窗时 `yz-settings-tab` 广播切页)。欢迎页副标题加同款 slogan |
| 设置跨窗同步 | ✅ | 设置窗自持 useSettings(读写同一 settings.json),改动 `yz-settings` 广播 → 主窗即时应用(收端 parse 后比对防环);「重建索引」动主窗状态,经 `yz-settings-action` 事件回主窗执行 |
| 显示菜单勾选项 | ✅ E2E 过(布局态) | 右侧面板(总开关)/ **四个分区独立勾选(大纲/反向链接/标签/历史版本,2026-10-31 用户需求;总开关关时分区项置灰)**/ 工具栏/专注模式为 `CheckMenuItem`;状态源在前端(panel/toolbar/四分区持久化进 settings,focus 会话级),Rust `ViewFlags` 只镜像,点击 → `kb-menu{action:"view",key,value}` → 前端应用 → `set_view_state` 回写重建菜单翻勾。⌘F 查找条不受工具栏开关影响(按需浮出)。**专注模式强制收工具栏与标题栏导航按钮**(临时态覆盖 showToolbar 偏好,与收左右栏同一语义;标题输入保留 = 文档身份/改名入口,⌘[ ⌘] 仍可用;E2E `settings4.js` ⑧)。四分区全关时右栏显示空态提示「分区均已隐藏」;右栏 aside 加 `aria-label="右侧面板"`(E2E/无障碍标识)。E2E:`showToolbar/showRightPanel=false` 预置 → 重启格式条与右栏隐藏、目录树不受影响(`settings4.js` ⑥);分区开关渲染链路 `panel-sections.js` 4/4 |
| 帮助菜单 + 快捷键窗 | ✅ E2E 过(页面体) | 帮助 → 快捷键说明;`open_aux_window` 通用 label(settings/shortcuts),快捷键窗 460×600 不可缩放,hash 路由 `#/shortcuts`。全局快捷键可直接录制、冲突检测、恢复默认并跨窗同步;格式/块级/查找条保留固定说明并与实现逐项对账(2026-11-11 补充 ⌘/Ctrl+1–6 标题快捷键)。E2E 覆盖录制与主窗实际触发 |
| 起始文档错误快捷键修正 | ✅ | 真机反馈:`STARTER_MD` 写「Ctrl/Cmd+E 切换代码块语言」不实——⌘E 实为行内代码(StarterKit Mod-e),代码块卡片无快捷键、语言只在其顶栏下拉。已改模板文案;**已建知识库的 `开始使用.md` 是用户数据不回写**,旧库那行需手改 |

验证:130/130 单测(+launch/显示项解析)、`settings4.js` 13/13、pnpm build、cargo check 过。**待真机**:菜单栏条目、⌘W/⌘Q、设置独立窗口打开/聚焦/关于直落、设置窗改主色主窗即时变、显示菜单勾选翻勾。

### PRD §5 对账补齐(MVP 收尾,2026-10-30)✅ 代码完成(原生菜单可按需真机抽检)

逐项对账 PRD 第 5 章后的补齐项(此前 STATUS「MVP 已全覆盖」表述不准确,现已补齐):

| 项 | PRD | 状态 |
| --- | --- | --- |
| 原生菜单「文件 → 新建/打开/最近打开」 | 5.0.4-2 | ✅ Rust `build_app_menu` + `kb-menu` → App;非空/已是库确认走 Dialog。菜单无法 E2E,条目可按需真机抽检 |
| 新建选到已含 `.yanzhi` 的目录 | 5.0.2-3 | ✅ Rust 已有检测 → 新增 `KbIsYanzhiError` → 欢迎页确认卡改「打开该知识库」引导(菜单触发走 App Dialog 同款) |
| 选择器默认定位 Documents | 5.0.2-2 | ✅ `pick_folder` best-effort set_directory(失败静默) |
| 欢迎页「了解存储方式」展开示意树 | 5.0.1-4 | ✅ E2E 过(`gaps.js`) |
| 当前文档树行自动滚入可视区 | 5.1 | ✅ `data-path` + `scrollIntoView(nearest)`;E2E 过:视口外开 58 篇 → scrollTop 995 行可见;切回第 1 篇不乱滚(`gaps2.js`) |
| 拖拽 ESC 取消 | 5.1 | ✅ 指针拖拽在 window 上监听 keydown Escape → finalizeDrag 取消(2026-11-30 起不再依赖原生 dragend) |
| TOC 大纲面板 | 5.4-1 | ✅ 核对为已有实现(`src/editor/panel/TocPanel.tsx`),此前审计 grep 截断误报缺失 |
| bug:「仍要在此创建」再撞 NOT_EMPTY | — | ✅ `onForceCreate={kb.createKbAt}` 漏传 force,真 bug(E2E 未覆盖非空路径),已改 `(root) => kb.createKbAt(root, true)` |

## V3 自定义文档模板(2026-10-31)✅ 代码完成,用户真机已验证

| 子项 | PRD | 状态 | 说明 |
| --- | --- | --- | --- |
| 模板存储与命令 | 7.5 | ✅ 代码完成 | 模板 = `.yanzhi/templates/*.md`,文件名即模板名;Rust `list_templates`(目录缺失 = 空列表不报错,只列 .md 去扩展名,名称序)/`read_template`(名字防逃逸,非 UTF-8 lossy 同 read_doc)/`write_template`(目录缺失则建)/`delete_template`(模板非正文,不进回收站)/`open_templates_dir`(不存在则创建 + 系统 open,抽 `spawn_open` 与 open_path 共用);`create_doc` 加 `content` 可选参(缺省仍建空文件)。mock 同构:`MockFs.templates`,并**顺手修 mock createDoc 不同构**(此前误写 `# title`,真机 Rust 一直是空文件,9.2) |
| 新建时选择器 | 7.5 | ✅ 代码完成 | App `handleCreateDoc` 拦截 4 个新建入口:`listTemplates` 空 → 零打扰直建(现状不变);非空 → `TemplatePicker`(语雀式:名称输入(打开即全选)+ listbox「空白文档 + 模板」;Enter/创建/双击确认,Esc 取消;底部「管理模板…」互通);模板读取失败回退空白不挡新建 |
| 应用内模板管理 | 7.5 | ✅ 代码完成 | 设置新增独立「模板」分类(通用不再承载模板):卡片列表显示所属库、数量、摘要与表格/任务/Callout/双链结构标记;支持搜索、新建、编辑、复制、删除(二次确认)、打开文件夹。编辑态 720px、内嵌正式 YanzhiEditor,支持编辑/预览切换、脏状态、`Cmd/Ctrl+S` 保存、保存后留在编辑态、未保存取消/切分类确认;确认「继续编辑/丢弃修改」期间隐藏底部「取消/保存」,避免重复入口与无效点击。空态提供会议纪要/周报/阅读笔记三个本地点击创建骨架;支持「从当前文档保存」(设置窗经事件回主窗读取最新正文,命名冲突自动追加编号)。新建选择器同步改为卡片视觉。已知边界:编辑器 onMarkdownChange 去抖 300ms,极速保存由编辑器 doc 现读兜底 |
| 首行 H1 剥离 | 7.5 | ✅ | `templates.ts templateToContent`:模板首行恰为 `# ` 开头时剥离该行 + 紧邻空行——砚知标题由文件名承担(9.2,空白新建正文无 H1),模板建出的同构;H2 以下骨架原样。索引用真实正文(模板可带 [[双链]],反链/搜索立即生效);`#无空格`/H2 开头/无 H1 均原样(单测 8 用例锁定) |
| 设置入口 | 7.5 | ✅ | 设置 → 模板独立分类;模板属于当前知识库 `.yanzhi/templates/`,页面明确展示库与数量。「打开文件夹」保留给习惯文件系统的用户 |

验证:templates 单测 12/12;模板工作台 E2E 9/9(独立分类、卡片摘要/结构、内容搜索、复制、脏状态与 Cmd+S、预览、内置骨架、从当前文档保存、新建选择器卡片)。追加回归:取消编辑出现确认时底部「取消/保存」为 0,继续编辑后恢复,丢弃修改回列表且不写盘。用户 2026-10-31 真机确认基础模板链路正常。

## V3 文档关系图谱(2026-10-31)✅ 代码完成,用户真机已验证

| 子项 | PRD | 状态 | 说明 |
| --- | --- | --- | --- |
| 图谱窗口 | 7.x | ✅ 代码完成 | aux window 复用 `open_aux_window`(label `graph`,1080×760,hash 路由 `#/graph`,显示菜单「文档图谱」入口);`GraphWindow.tsx` + `main.tsx` lazy 分流(**React.lazy 隔离 d3 进独立 chunk**,主 bundle 零污染);capabilities windows 加 `graph` |
| 力导向布局 | 7.x | ✅ | d3-force + SVG:link(90/0.3)/charge(-260)/collide(nodeR+8)/x/y 定心(**不用 forceCenter**,与 x/y 叠加会把图压紧);**alphaDecay 0.05 加速收敛**——默认 ~300 tick(≈5s)才触发 "end",自动 fitView 等不起(首版实录:截图窗口内 end 未触发、canvas 无 transform,图偏挤偏右被观感审计抓到);度数 = 出+入(同源同目标去重),nodeR = 5+√degree×2.4 |
| 数据链 | 7.x | ✅ | getRecent(root/lastDoc)→ readAllDocs 全文 → parseWikiOut 出链 → resolveWikiTarget 归一(与编辑器点击跳转同一解析);失效目标不画边、自链跳过;current = lastDoc 打开时快照(高亮外环 + 标签加粗) |
| 交互 | 7.x | ✅ | 拖拽节点(drag,dragMoved 布尔区分拖拽/点击)、滚轮缩放(zoom filter 排除节点上 mousedown 让给 drag)、k<0.7 隐藏标签;fitView 包围盒自适应(`sim.on("end")` + fitted 标志只首次,**d3-dispatch 无 once 选项**)+「适应窗口/重新读取」按钮;StrictMode 双挂载需 canvas 清场防 join 重复 |
| 跨窗打开 | 7.x | ✅ | 点击节点 → tauri `emit("yz-graph-open", rel)` / 浏览器 CustomEvent(E2E 断言);主窗 App.tsx listen → kb.openDoc + `setFocus()` 拉回前台 |

验证:E2E `graph.js` 12/12(渲染/高亮环/点击事件/无链文案/空态/刷新)、d3 独立 chunk、截图观感过;用户 2026-10-31 真机确认图谱窗、节点交互与跨窗打开正常。

## V3 批量操作 / 快捷键 / 主题 / 资源清理(2026-10-31)✅ 本轮完成

| 子项 | PRD | 状态 | 说明 |
| --- | --- | --- | --- |
| 批量文档操作 | 7.2 | ✅ | 默认树行无勾选框;标题栏「进入批量选择」显式切换模式,模式内整行勾选,支持 Shift 连选、`Cmd/Ctrl+A` 全选可见文档、Esc 退出;文档右键批量选择、文件夹右键选择全部文档;顶部紧凑 `⋯` 菜单提供移动、加/减标签、查找替换与前缀/后缀改名、移入回收站(确认后执行,`removeEntries`)。改名有目标预览、空名/重名/重复目标预检;移动和改名沿用双链联动。2026-11-06:批量顶栏去掉厚色底/描边与搜索对齐;勾选座与文件图标同高;选择态优先于当前文档胶囊,避免左色条/ring 挤在勾选旁 |
| 回收站批量恢复 | 7.2 | ✅ | 管理型 Dialog(560px):列表只显示最上层可恢复条目,搜索可命中文件夹子项;整行点击/复选框/Shift 范围/`Cmd+A` 统一多选,批量恢复默认 `rename` 冲突策略;单条恢复与彻底删除收进行级 `⋯` 菜单,清空与彻底删除均需确认 |
| 未识别 meta 批量认领 | 7.2 | ✅ | 多选后按「同类型 + 同名」自动匹配未被占用的目标;匹配不到的原样保留;另支持批量丢弃偏好 |
| 快捷键自定义 | 7.3 | ✅ | `src/shortcuts.ts`:跨平台 `Mod/Alt/Shift + KeyboardEvent.code` 存储;专注模式、前进/后退、查找/替换、斜杠菜单均可录制,冲突检测、恢复默认;帮助窗直接编辑并跨窗同步 |
| 有限主题定制 | 7.6 | ✅ | 自定义 `#rrggbb` 主色(按浅/深生成五 token)、系统默认/宋体/楷体、13–22px 字号、1.3–2.2 行高、0.2–1.6em 段间距;设置即时预览,不写 Markdown |
| 移动文档 assets 迁移 | 9.3.4 | ✅ | Rust/mock 同构:移动文档时复制其仍引用的 assets 到目标文件夹并改写相对路径;源资源保留,避免误删其它文档共用资源 |
| 未引用资源清理 | 7 V3 可选项 | ✅ | 设置 → 存储扫描全库 Markdown(含回收站,防恢复后丢图);只列各层 `assets/` 冗余文件,二次确认后删除;Rust 再校验路径必须位于 `assets/` |

验证:vitest **182/182**、cargo **6/6**、`pnpm build` 过;浏览器真实交互 `remaining-v3.js` **19/19**(选择模式默认无勾选/Shift 连选/Cmd+A/Esc、主题参数、快捷键录制/实际触发、批量移动/标签/改名、批量恢复/多选/认领、Toast 层级、assets 迁移与清理)。

## 全主题视觉优化(2026-10-31)✅

- 新增语义化 surface tokens:`workspace / sidebar / editor / raised / hover / selection / border-subtle`;主色预设和自定义主色通过 `selection` 自动混色,不再把 `accent` 同时用于悬停、选中和品牌强调。
- 三栏改为「深墨外壳 + 宣纸编辑面」:左右栏与编辑面有明确色差,浅色和深色主题共用同一语义层级。
- 目录当前项改为轻浮起导航胶囊(raised + 低强度主色描边 + 主色文件图标),去掉偏表格化的左色条;批量选择仍保持轻量选中底,不产生暗红大色块。
- 正文列用 `EDITOR_COLUMN_MAX`(窗口窄于 1600px 为 `max-w-3xl`,更宽时 `max-w-4xl`,2026-11-06);格式工具栏卡片模式为居中胶囊,平铺模式底部分隔线仍通栏,按钮与正文同列对齐(不再贴面板左缘);窄纸张按外层容器宽分层隐藏低频操作,极端宽度内滚兜底;表格上下文工具条独立为浮层。
- 标签/大纲/反向链接/历史分区统一标题层级、间距和计数样式;状态栏重排为左侧字数/专注、右侧保存状态/路径。
- 设置窗口同步使用新 surface 与 selection token;自定义主题和深浅色切换统一生效。
- 设置窗口左侧导航与主界面目录选中态统一:轻浮起胶囊 + 低强度主色描边 + 主色图标,去掉左色条。
- 左栏底部移除重复设置齿轮(统一走原生应用菜单与 `⌘,`);回收站改为独立工具胶囊,按最上层条目显示中性数量徽标。
- 左栏标签筛选并入搜索框:标签按钮打开带文档数量、标签内搜索和键盘选择的浮层;筛选生效后才显示可关闭 chip,移除原先像静态分区标题的「# 标签」行。
- 右侧当前文档标签移除常驻输入框:仅保留标签行末端的 ghost `+` chip 打开添加浮层,支持全库标签搜索/复用、使用数量、新建、方向键/Enter 和逗号分号批量输入;已有 chip 的筛选与移除操作分离并扩大删除命中区。
- 历史版本右栏改为按「今天/昨天/日期」分组的时间线:自动快照空心点、手动快照主色实心点,显示时间、字数与相对上一版变化;空态改为虚线卡片。历史对话框同步 `hover/raised/editor/border-subtle` token 与更松弛的 diff 行距。
- 回收站弹窗重构为 560px 管理型 Dialog:顶部搜索 + 全选,顶层条目卡片列表,行级 `⋯` 菜单,底部「清空」与「恢复所选」分离;空态与确认态使用同一主题层级。
- 左侧文档树重构为知识库导航:头部改为库身份卡(图标 + 库名 + 知识库标签),文件夹/文档行 differentiated(文件夹 taller + 主色图标座,文档轻图标座),子级增加连续缩进导轨;当前文档保持 raised 胶囊,置顶态改为圆形主色徽标,拖拽 before/after 提示降饱和,空态改虚线卡片。
- 文档标题左侧的后退/前进按钮改为轻量导航胶囊,收在正文列左边界内侧;窄卡片下不再贴住纸张左缘,标题仍与正文列对齐。

验证:浅色、深色、自定义朱红主色三套截图检查通过;现有 WCAG 对比度审计 **ALL PASS**(正文/表格/代码/Callout/公式/附件/左右栏);`pnpm build` 通过;交互回归 `remaining-v3.js` **19/19**(含无设置齿轮、回收站数量胶囊、标签浮层搜索/筛选/chip);回收站管理流专项回归 **8/8**。

## 设置页信息架构与操作优化(2026-11-01)✅

- 左侧导航按「偏好 / 内容 / 软件」分组:通用、外观、编辑器归偏好;模板、存储、图片、搜索归内容;关于单独归软件,减少 8 个平级分类的心智负担。
- 每个设置页增加标题与一句职责说明;非模板内容列从 `384px` 放宽到 `512px`,行内控件不再拥挤。
- 通用页启动选项改为卡片式单选,直接说明“路径失效回欢迎页 / 手动选择知识库”的差异;数据边界区分应用设置与本库数据。
- 外观页主题改为三张卡片(跟随系统/浅色/深色),附使用场景说明;正文排版新增“恢复默认”一键还原。
- 界面风格双套可切换(`uiStyle`:卡片默认 / 平铺):设置外观页带迷你预览;`data-ui-style` 挂 `<html>`,壳层用 `shell-main`/`shell-panel`/`shell-status` 挂点;平铺=贴边线框、无圆角阴影、台面光晕关闭。红框级 chrome 同步切换:`chrome-search`/`chrome-tree-row(-active)`/`chrome-trash`/`chrome-toolbar`/`chrome-nav`/`chrome-float`——平铺下搜索去抬升、选中改左色条、回收站扁平、格式工具栏通栏、前进后退去胶囊、选区/表格/图片浮条改中等圆角薄边。
- 台面背景 6 预设(`desk`:月白默认并与编辑区同色/暖玉/青雾/冷石/苔灰/墨台;旧 `cloud` 迁移月白);界面风格默认改为平铺。`applyTheme` 写入 `--workspace`/`--sidebar`/`--surface-hover`/`--code-bg`(代码块/行内 code 底色随台面),平铺时侧栏与台面同色。
- 存储页快照上限/间隔改为带单位的步进器,支持一键恢复默认;资源清理文案改为“资源维护”,强调删除不可恢复。
- 编辑器、图片、搜索页统一 section header + hint 层级;搜索页明确“索引只在本机构建,不上传文档内容”。
- 保留模板独立页的宽版布局与未保存切换确认,模板专项回归不受影响。
- 桌面文案省略号规范:命令后的 `…` 仅表示还会打开文件/文件夹选择器、保存对话框或需要继续输入的管理窗口;纯打开窗口、直接执行和仅弹安全确认的动作不加 `…`。2026-11-01 已去掉「关于砚知」「快捷键说明」「文档图谱」「取消」「清理 n 个」「恢复」「彻底删除」等不合理省略号,搜索占位与加载态保留。
  专项回归 3/3:模板取消确认层无重复按钮、资源清理确认按钮、回收站恢复/彻底删除菜单均无省略号。

验证:`pnpm build` 通过、Vitest **182/182**、设置专项 E2E **9/9**(导航分组、启动/主题卡片、排版恢复、快照步进、边框/图片开关、搜索重建入口、关于页)、模板工作台回归 **9/9**。
追加验证:目录树综合交互 **19/19**;文件夹新建/嵌套/右键新建/重命名/删除链路通过;拖拽排序、拖入文件夹、跨组拖回、双链路径改写与重启持久化通过;5 层嵌套无横向溢出。

## 欢迎页与三栏工作台(2026-11-01)✅

- 应用图标定稿为用户提供设计稿的「现状版」:保留原蓝色砚台表达,按蓝色主体实际边界全出血裁切,左右/上下中心边缘无白边,圆角外背景透明;源文件 `src-tauri/icons/icon-source.png`,已生成 macOS `.icns`、Windows `.ico`、桌面 PNG 与 Store 图标,欢迎页品牌区复用 512px 生成图。概念稿与「砚台现状 / 墨黑」对比稿保留在 `docs/icon-concepts/`。
- 2026-11-06:应用/安装包 logo 仍是「MD 纸张 + 蓝笔托盘」(`icon-source.png`)。蓝圆角文档卡只做文件图标,窗口和快捷方式继续用应用 logo。Tauri 的 `fileAssociations` 没有独立图标字段。Windows:NSIS 在 `APP_ASSOCIATE` 之后改 `Software\Classes\Markdown\DefaultIcon` 指向 `file-icon.ico`(`windows/file-icon.nsh`);已安装程序启动时若关联命令指向 `yanzhi-notes.exe`,会把图标写到该 exe 旁边(`file_icon.rs`)。macOS:`src-tauri/Info.plist` 覆盖 `CFBundleDocumentTypes`,给 `.md` / `.markdown` 加上 `CFBundleTypeIconFile=file-icon`,图标文件是 `Contents/Resources/file-icon.icns`。
- 欢迎页改为单栏宣纸引导卡:「新建知识库 / 打开知识库 / 打开 Markdown 文件」三个真实动作同等权重;单文件编辑不再藏在次级虚线卡中。
- 存储事实从可点击感卡片降级为分隔线下的纯文本说明(本地文件夹 / 标准 .md / 复制即备份),避免和动作卡混淆;移除右侧「我的知识库」目录结构示意,释放首屏空间。
- 最近打开从纵向路径列表改为横向卡片(最多各 5 个),显示名称与父目录,并分为「知识库 / Markdown 文件」两组。
- 2026-11-19:最近打开的每张知识库 / Markdown 卡片右上角新增删除按钮,仅移除本机记录、不删除原文件夹或文件;移除 `last` 对应知识库时清空启动 fallback 与其 `lastDoc`,下次启动回欢迎页手选,原生菜单最近列表同步刷新。
- 首屏加入 CSS 三段轻动效:品牌图标落定、三个入口卡错峰浮起、最近打开卡片级联入场;`prefers-reduced-motion` 下全部禁用,不引入动画库。
- 最近打开改为独立圆角轻面板:分组标签、数量、紧凑卡片、右侧方向箭头与 hover 反馈;卡片高度统一 64px,多记录时首页内滚动。
- 欢迎页使用固定视口高度作为滚动容器;最近打开、确认卡等内容变多时可纵向滚动,内容少时仍保持垂直居中,不产生横向溢出。
- 主工作台改为墨色 workspace 外壳 + 三张圆角浮起面板:左栏 `sidebar`、中央 `editor` 纸张、右栏 `sidebar`,统一轻边框与低强度阴影;状态栏独立为底部圆角轻面板。
- 欢迎页动效保持轻量、CSS-only;`prefers-reduced-motion` 下禁用,不引入 framer-motion。

验证:`pnpm build` 通过、Vitest **183/183**、综合交互回归 `remaining-v3.js` **19/19**;2026-11-19 删除最近记录专项 `src/kb/__tests__/recent.test.tsx` **3/3**、`pnpm build` 与 `cargo check` 通过;1200×800 与 1440×900 下三栏等高、左右栏无横向溢出、状态栏可见,专注模式只剩中央纸张且无溢出。2026-11-01 追加 1000×620 + 20 条最近记录(界面各展示 5 条)验证:欢迎页可滚到底/回顶部且无横向溢出;重构后回归确认 3 个主入口、单文件打开/关闭、最近 Markdown 记录与无横向溢出,存储示意不再出现。动效专项验证普通模式 3 个入口 + 10 张最近卡片错峰入场,reduced-motion 下动画名均为 none;最近知识库/Markdown 卡片可正常进入对应工作区。

## 内置使用文档与首启示例(2026-11-01)✅

- 新建知识库的「开始使用.md」升级为可编辑真实示例:本地存储边界、常用行内格式、任务/表格/引用、双链与标签、斜杠插入、图片/附件相对路径、代码块、**可选 AI 助手(BYOK/入口/结果确认)**、底层 Markdown 源码对照与继续探索入口;Rust 真机与 browser mock 同步(**已建库的「开始使用.md」是用户数据不回写**)。
- 帮助菜单「使用文档」:「快速上手」(同 STARTER_MD)与「Markdown 能力示例」(含与 AI 关系一节);820×620 离线帮助窗,排版 / 源码可切换。
- Markdown 能力示例覆盖基础格式、HTML 预设色、标题、任务、四种 Callout、表格、代码、行内/块级公式、多行公式、Mermaid 流程图与时序图、折叠块、图片、附件、双链和兼容边界;帮助窗直接 KaTeX 渲染公式、Mermaid 渲染 SVG,并保留源码对照。
- 帮助窗内容内置在应用内,不发起网络请求;markdown-it 静态渲染补充 Callout/Details/Math/Mermaid 样式,与编辑器 token 层级一致。

验证:浏览器回归通过——帮助窗 `?tab=quick-start` 直开、排版/源码切换、Markdown 示例表格/Callout/代码块渲染正常;能力示例专项验证行内公式 ×3、块级公式 ×2、Mermaid SVG ×2、折叠块交互、预设色、任务与四种 Callout。mock 首启「开始使用.md」展示存储说明、任务、表格与代码块。`pnpm test` **183/183**、`cargo test` **6/6**、`pnpm build` 与 `pnpm tauri build --no-bundle` 通过;知识库综合回归 `remaining-v3.js` **19/19**。原生帮助子菜单需真机肉眼最终确认。

## CI 双端打包(2026-11-01)✅

- 新增 `.github/workflows/desktop-release.yml`:支持 `workflow_dispatch` 手动打包与 `v*` tag 自动发布。
- macOS `macos-15` 构建 `universal-apple-darwin`,产出未签名 Universal `.dmg`。构建时设 `TAURI_BUNDLER_DMG_IGNORE_CI=true`,否则 Actions 的 `CI=true` 会跳过安装盘排版,打开后只能直接运行应用。Windows `windows-latest` 构建 `x86_64-pc-windows-msvc`,`--bundles nsis`,再由 `scripts/package-windows-portable.ps1` 把同一份 `yanzhi-notes.exe` 和资源打成免安装 zip。`dist-windows/` 同时有 NSIS 安装器与 `yanzhi-notes-windows-x64.zip`。
- 2026-11-14 增加 Windows 免安装包,NSIS 保留。zip 内布局与安装目录一致(exe 旁 `file-icon.ico` 与 `resources/`)。不注册文件关联、不安装 WebView2;配置仍在 `%APPDATA%\com.yanzhi.notes`。真机解压运行待验。
- 双平台并行构建,产物分别上传 Actions artifacts;tag 触发时合并产物并自动创建 GitHub Release。当前未接入代码签名与公证,正式分发仍需补 Apple Developer ID、公证与 Windows 代码签名密钥。
- 2026-11-03 修复 Windows MSI 在 GitHub Actions 的 WiX `LGHT0311`:中文 `productName` 搭配默认 `en-US` 会落到 code page 1252,现设 `bundle.windows.wix.language = zh-CN`;同时将 workflow actions 升级到 Node.js 24 runtime;待重新触发 Actions 验证。

## 单文件轻编辑模式(2026-11-01)✅ P0/P1 代码完成

- 产品口径固化到 `docs/single-file-mode.md`,PRD §2.1/§2.2 已补充:单文件模式直接打开 `.md`/`.markdown`,手动保存回原路径,不创建 `.yanzhi/`、不建索引、不启用标签/反链/历史/回收站/图谱等知识库专属能力。
- P0:欢迎页轻量入口、原生菜单打开/保存/另存为/关闭、独立最近文件列表、单文件中央纸张 UI、路径胶囊、状态栏、手动保存、关闭确认、外部改动弹窗、只读/丢失状态、原子替换写入。
- P1:图片/附件写入前确认创建同目录 `assets/`(当前会话有效);崩溃恢复草稿存应用缓存并在重开时提示;「存入知识库」复制当前文件与引用资源;拖拽 Markdown 打开;系统「打开方式」把砚知列为候选但不抢占默认关联。
- Tauri 新增单文件选择/读写/另存为/目录监听/最近记录/草稿/转存命令;macOS `RunEvent::Opened` 与启动参数进入同一打开通道。
- 欢迎页最近打开分为「知识库 / 单文件」两组;单文件模式保留可选大纲、格式工具栏、查找替换、主题、排版、导出 md/HTML。
- 工作区切换闭环:单文件存入知识库后弹「继续编辑单文件 / 保存并打开知识库」,打开后自动定位新文档;取消选择文件时留在当前知识库。
- 工作区入口归位到左栏顶部库身份卡菜单:「返回欢迎页 / 打开 Markdown 文件 / 打开其它知识库 / 新建知识库」;左栏底部移除工作区按钮,只保留回收站与库内工具,避免混层。
- 2026-11-05:单文件顶栏去掉右上「打开知识库 ▾」;最近库直开 / 浏览其它位置 / 新建并入「单文件 ▾」,路径只读,标题旁仍为大纲/保存/更多。
- 修复工作区切换后的旧 Tiptap 实例泄漏:App 按 `kb / single` 标记 editor 归属,卸载中的实例不再进入右栏大纲/状态栏;`TocPanel` 对 `editor.view` 不可用时直接跳过滚动定位与跳转。

验证:`pnpm test` **183/183**、`cargo test` **6/6**、`pnpm build` 通过、`pnpm tauri build --no-bundle` 通过(fileAssociations 配置有效);知识库综合回归 `remaining-v3.js` **19/19**。浏览器单文件回归覆盖轻量入口、左右栏降级、手动保存、未保存关闭确认、最近文件重开、崩溃草稿恢复、拖拽打开、assets 确认与资源随文档转存知识库;追加验证「存入后保存原文件并打开知识库 → 自动定位新文档 → 回首页 → 从知识库进入单文件」闭环。系统「打开方式」与 macOS Opened 事件需打包版真机最终确认。

## Raw HTML 渲染(2026-11-09;2026-11-17 移除块内切换;2026-11-18 加点击进源码)✅ 代码完成

2026-11-17 起效仿 Typora:块级未知 HTML 在隔离 iframe 中无缝直接安全渲染,不再提供块内预览/源码切换,也不添加卡片边框/底色;HTML 注释在排版视图以轻量注记显示、源码模式可编辑且原文往返保留;独立块级线上 `<img>` 直接转原生图片卡片。渲染禁脚本/表单/嵌入对象/危险协议,移除事件属性;允许 http(s) 远程图片自动加载(图片统一 no-referrer,避免掘金等图床 Referer ACL 拒绝 localhost 来源),本地相对图片经 assets 解析;按内容 intrinsic width 等比缩放,宽浮动布局不被正文列折行。原文仍走 rawHtml 原样序列化,往返不变。

2026-11-18 追加 **点击渲染内容 → 该块切源码态**(Typora 式):点 iframe 里渲染出来的文字/元素(监听挂在 frame document,内部 click 不冒泡到父文档) → 该块换成带 Shiki HTML 高亮的源码编辑层并聚焦,光标落到**点到的那个字符**上;点别处/失焦/Esc → 回到渲染视图(改动即生效重渲)。位置映射走 `extensions/raw-html-source-map.ts`:源码与 iframe 正文用同一套规范化(跳标签/注释/script-style、解实体、连续空白折叠)得到可见文本,再按「同文本节点出现次序」消歧换算回源码下标;点到图片等无文字元素时按标签序号粗定位。源码改动写回 `rawHtml.content` 属性,序列化仍原样写出(往返稳定)。注意:div 开/闭布局边界(`layout`)与 HTML 注释(`comment`)不参与本交互,改它们仍走全文档 Markdown 源码模式。

## DOCX 语义导出(PRD 5.6,2026-11-09)🔨 代码完成,真机待验

目标:像 Typora 一样保持编辑器语义,链路固定 **PM doc → Pandoc AST → DOCX**,不把 Markdown 交给 Pandoc 二次解析。

| 子项 | 状态 | 说明 |
| --- | --- | --- |
| AST 转换器 | ✅ | `src/export/pandoc-ast.ts`:标题/列表/任务状态(☐/☒)/引用/表格对齐与会话列宽/代码/行内与块级公式/图片/附件/双链/任意文字颜色/Callout/Details/RawHtml/Mermaid;**2026-11-20 起写 `meta.title`**(渲染成顶部 Title 样式段落,正文已有同名 H1 时不写,见「导出补文档标题」)。公式多行包 `gathered` 交给 Pandoc 转 OMML;未知节点/mark/资源显式 warning,不静默丢 |
| 资源策略 | ✅ | 本地图片/附件只解析库内或单文件旁 `assets`,拒绝绝对路径与任意目录穿越;外链图片先收集并按设置确认。Mermaid 固定浅色主题渲染,按根节点 viewBox 等比生成 PNG(不误取内部节点宽高),失败保留源码并清理 Mermaid 12 留在 body 的错误 SVG 容器;SVG 含外链资源时拒绝渲染,避免绕过外链确认 |
| Pandoc command | ✅ | `src-tauri/src/export.rs`:Pandoc 3+ 检测/路径配置、stdin 传 AST、固定参数(仅 reference doc、语法主题、resource-path)、临时文件成功后替换;大文档 stdin 写入独立线程防 stderr 管道死锁。2026-11-14 Windows 调用加 `CREATE_NO_WINDOW`,避免每次导出闪 cmd 黑窗 |
| 外链图片下载 | ✅ | 仅导出后请求文档中收集到的 http/https 图片 URL;无 Cookie/遥测,15s 超时,重定向 ≤5 且逐跳复检,DNS 解析结果 pin 到公网地址并强制直连(不走系统代理),禁 localhost/内网/组播/凭据,单图 25MB、总量 100MB,Content-Type 仅 image/*;失败降级 Link 并进入报告 |
| 样式资源 | ✅ | 内置 `resources/yanzhi-reference.docx`(中文正文单倍行高、Callout/Details/居中图/代码底色)与 `yanzhi-highlight.theme`(由代码 token 色系生成);设置页可选择用户本地 reference doc |
| 入口/设置 | ✅ | 原生菜单与编辑器右键均含「导出 Word (.docx)」;设置新增「导出」页(Pandoc 检测/路径/安装说明、reference doc、外链策略 ask/always/never);选择保存位置点击 Save 后立即显示全屏 loading 且至少展示 300ms;成功始终 toast「DOCX 导出成功」,有 warning/降级再弹资源统计与降级报告(报告不因焦点被抢走而立刻关掉) |
| 自动化验证 | ✅ | `pnpm test` **319/319**(含全部 Markdown fixtures → PM → Pandoc AST → Pandoc DOCX),`cargo test` **13/13**(内网 URL 防护/AST 图片替换/Pandoc 实写 DOCX),`pnpm build`、`pnpm tauri build --no-bundle` 通过;浏览器 UI 已验设置页与右键入口 |
| 手工验收 | ⏳ | 样本见 `docs/DOCX-导出测试文档.md`。macOS/Windows 真机走原生保存对话框导出、外链图片真实网络成功/失败、用户自定义 reference doc、中文路径与空格路径、Windows Pandoc 常见路径 |

## V2 导出与主题(6.4 批次,2026-10-31)✅ 全部完成

| 子项 | PRD | 状态 | 说明 |
| --- | --- | --- | --- |
| 窗口记忆 | 6.4-3 | ✅ 真机已验 | **tauri-plugin-window-state**(Rust 端注册即可,前端零改动,npm 包不装):主窗大小/位置关闭时自动落盘 app_config_dir、启动恢复,多屏/DPI/越界夹回由插件处理。主窗 `visible:false`(2026-11-03):先隐藏、restore 后再 show,避免「默认位置闪一下再跳到记忆位」。`skip_initial_state("settings"/"shortcuts"/…)`——辅助窗不恢复旧状态。库/文档/面板折叠记忆此前已有,本项是最后一块拼图 |
| PDF 导出 | 6.4-1 | ✅ 代码完成 | 2026-11-15 重新接入主窗口内离屏子 WebView 直出,复用自包含 HTML 且无独立 OS 窗口:Windows WebView2 PrintToPdf 真机冒烟通过。2026-11-16 macOS 修复 `PageLoadFinished` 超时:不再 hide WKWebView(屏外足够),并禁用 inactive scheduling;`createPDF` 结果被 CoreGraphics 矢量重绘为 A4/16mm 边距,打印布局满宽白底;分页前会把跨 A4 边界的原子块推到下一页,并把 WKWebView 内部 200 英寸 chunk 还原为全局连续画布后再切 A4。另修复 macOS rfd save 挂起:HTML/PDF 保存路径改为 NSSavePanel 直调。87 页合成长文在 chunk 临界页连续无漏行,真实文档 9 页抽检通过。早期浏览器打印与 `printOperation/NSPrintSaveJob` 方案保留为撤销记录,不再使用 |
| 双主题打磨 | 6.4-2 | ✅ 代码完成 | **自动化 WCAG 对比度审计**代替凭感觉调色:E2E 内取 computed fg/bg(向上爬祖先链做半透明 alpha 合成 + opacity 链乘积),正文 4.5:1 / 大字与 UI 3.0:1 双阈值,覆盖 26 项目标(callout×4 标题+正文/表格/引用/代码四类 token/公式/折叠/附件/任务/双链/栏栏)浅深两轮,脚本 `/tmp/yanzhi-drive/audit-contrast.js`。修复(全在 token 层,组件零改动):① 新增 `--link` token(浅 hsl(204 89% 36%)/深 62%)——文内链接与 UI 主色语义分离,主色保持鲜亮用于按钮/选中,正文链接深一档保长文 AA,`editor.css` 链接(含双链)统一引用;② `--muted-foreground` 浅色 46%→44%(引用块顺带达标);③ callout 浅色话语色四色加深到 27-44%(深色侧本来就 5.6+ 不动);④ `--code-cm` 浅 42%/深 58%。结果 26/26 深浅全 PASS(浅色最低 4.71、深色最低 4.76);截图 theme-light/dark.png 观感确认无退化。测试 157/157 + build 过 |

窗口记忆验证:改窗口大小/位置 → ⌘Q 退出 → 重开恢复(2026-10-31 真机过)。

## V2 双链增强(6.3 批次,2026-10-31)✅ 已提交(b983837)并真机验证

| 子项 | PRD | 状态 | 说明 |
| --- | --- | --- | --- |
| 反链引用片段 | 6.3-1 | ✅ 代码完成 | parseWikiOut 逐行扫描 + heading 栈(层级截断)产出章节路径(「安装 / macOS」,文首 null);code fence 门控 heading(fence 内 [[链接]] 仍计数,保持基础版语义)。OutLink 增 `label`(别名优先)/`heading`/`snippet`(引用前后各 24 字带省略号,含 [[…]] 原文)。面板每引用一行(替代原 count 聚合,同源多引用展开):来源名 + heading 右侧小字 + 两行片段,[[…]] 段 primary 高亮;已删除灰态保留 |
| 文档置顶 | 6.3-3 | ✅ 代码完成 | `meta.docs.pinned`(DocMeta 字段早预留)+ sortTree 第一关键字(仅文档,置顶组内仍按 sortIndex/名称;**不越级** = 只作用于所在层级,子层置顶不影响根层);右键「置顶/取消置顶」,置顶行名称旁 Pin 图标;置顶行禁拖、不作 before/after 落点(永远最上,落位无意义);setDocPinned 幂等,false 不留脏键 |
| 文档标签 | 6.3-2 | ✅ 代码完成 | 纯 meta(`tags: string[]` 不进正文,§10 无标签方言);搜索索引把 tags 以 `#tag` 拼进正文尾部参与 content 匹配(raws 片段仍取原文,命中位置不漂移);右栏 TagsPanel(折叠头 + chips:点击 = 左栏按标签过滤树(带标签文档保留,空文件夹隐藏,过滤态全树禁拖)、× = 移除;底部输入框回车批量添加,逗号/分号拆分——**onAdd 批量单调用**,避免连续多次展开同一渲染的 currentTags 互相覆盖的闭包竞态);树搜索框下标签筛选下拉(全库标签);setTags 原位更新搜索索引 |

验证:vitest 157/157(backlinks 重写:heading 栈/fence 门控/片段截断;meta +8 用例:置顶序含组内 sortIndex/不越级/setDocPinned 幂等/setDocTags 去重保序/allTagsOf/filterTreeByTag 空文件夹隐藏)、`pnpm build` 过、E2E `v23.js` 12/12(反链两行展开+章节位置+高亮、置顶右键→最上+重载持久+取消恢复、标签批量添加→chip 过滤树只剩目标→清除恢复→搜索「#tag 词」命中→meta localStorage 持久化)。真机已验(2026-10-31 用户确认「OK 了」,b983837 提交)。截图 `/tmp/yanzhi-drive/v23-final.png`(分析服务当日故障未跑成,观感以 E2E DOM 断言为准)

## V2 特殊卡片(批次二,2026-10-31)✅ 全部完成并真机验证

| 子项 | PRD | 状态 | 说明 |
| --- | --- | --- | --- |
| Mermaid 图表卡 | 6.1.4/§10 | ✅ | **复用 codeBlock**(```mermaid 围栏即存储,解析/序列化零改动,PM 原生编辑 IME/撤销免费;比 mathBlock 式 atom 少一套 md-it 规则);NodeView 特判 language=mermaid:预览态(默认,SVG 渲染,contentDOM display:none 留在 DOM)/源码态(行号+可编辑)双视图,源码态下方 **live 实时预览**(200ms 防抖);单击选中整卡、双击进源码;空卡占位。渲染运行时 `extensions/mermaid.ts`:动态 import 懒加载(mermaid 12.2,主 bundle 未污染,cytoscape/elk/mermaid.core 独立 chunk)、**串行队列**(内部全局单例并发互踩)、主题跟随(浅 neutral/深 dark,initialize 可重复调,MutationObserver 监 html class 切深色即时重渲)、securityLevel strict;语法错误显示错误态不崩。斜杠菜单「Mermaid 图表」(Workflow icon)插默认流程图模板;语言下拉加 mermaid 项。fixture `mermaid.md` 往返+二稳;E2E `mermaid.js` 14/14(含全程无外部请求断言,离线 ✅)。导出 HTML 中与公式同口径 = 源码形态(均不渲染,PRD 5.6 未要求)。真机(2026-10-31)渲染/深色/错误态已验 |
| 文档历史快照 | 6.2/§8 | ✅ | **索引即文件名**:`.yanzhi/history/<rel 去 .md>/<unix_ms>-[a\|m]-<fnv16>.md`(a=自动/m=手动,哈希与 save_asset 同式),无独立索引文件 → 列表与磁盘零漂移;同库同 name 的文档/文件夹并存走 merge-move(id 含时间+哈希无覆盖)。**节流在前端**(settings 有 snapshotIntervalMin/snapshotKeep,内存态最新快照):间隔不足或与最近一份内容相同则跳过,挂在 flushSave 成功后;手动「打快照」不受限。**存储在后端**:Rust `list_history/read_history/save_snapshot`(写后按 keep 清最旧,`read_history` 的 id 先过格式校验防路径逃逸)+ `move_history_dir/remove_history_dir` 挂进 rename/move/恢复/彻底删除/清空;mock 同构(Record<rel, Record<id, 内容>>)。面板 = 右栏第三分区(时间倒序,时间+N 字+自动/手动 badge),对话框 = 只读查看/对比当前(自写行级 LCS diff,`diff.ts` 前后缀裁剪+DP,100 万单元格兜底)+「恢复此版本」(恢复前先为当前内容自动存一份)。顺带修真 bug:**getMarkdownNow 在自动保存落盘后返回陈旧内容**(markdown state 停在 openDoc 版本,导出/复制同中招)——flushSave 不能 setMarkdown(markdown prop 变化会整体重载编辑器丢光标),新增 `savedMdRef` 全落点同步兜底。单测 cargo 4/4 + vitest 144/144;E2E `history.js` 11/11(interval=0 全链路:空态/手动/自动/keep 清理/对比高亮/恢复/改名跟随/重载)。真机(2026-10-31)打快照/恢复已验。**已知缺口:调小 keep 不回溯清理,要等下一次快照写入才裁剪** |
| 折叠摘要块 | 6.1.2/§10 | ✅ | 专用 `details` 节点(同 callout 模式):md-it core 规则 `yz_details` 把 `<details><summary>` 的 html_block retag 为 open/close 对(仅认空属性/open;其它属性/未闭合/引用内一律不转,保持 rawHtml 原文,§4.6)。**open = 持久化的默认展开/收起**(PRD「可设置默认展开/收起」),点 chevron 直接写 attr;summary 纯文本属性(实体解码后存 attr,渲染器自动转义)。NodeView:头部 contentEditable=false(chevron + 非受控 input,IME 安全,Enter=展开并退出);折叠时 contentDOM 仅 display:none 不卸载。renderHTML 输出原生 `<details><summary>`(内容洞包 div)→ 导出 HTML/复制即 GitHub 可折叠形态。粘贴归一化:`normalizeDetails` 原生 details → div[data-details](白名单豁免防 unwrap)。斜杠菜单「折叠块」。fixture `details.md` 7 形态(特殊字符/空内容/嵌套内层 rawHtml/未知属性/引用内/未闭合);E2E `details.js` 11/11(插入/摘要编辑/折叠展开落盘/重载还原/粘贴归一化)。真机(2026-10-31)折叠/展开持久化与粘贴已验 |
| 附件卡片 | 6.1.5 | ✅ | **存储 = 标准链接**(§10 无附件专用方言,卡片是砚知渲染增强):md-it core 规则 `yz_attachment` 把「独立段落恰为 `[名](./assets/x.ext)` 单链接」retag 为 atom 节点,行内混排/非 assets 相对路径/外链/带 title/空名称一律保持普通链接不误伤。斜杠菜单「附件」→ Rust `pick_files` 多选 → `import_asset` 哈希落盘(与图片同式)→ 插卡;点击卡片 `open_path` 唤系统打开(macOS `open`/Windows `start`,复用 resolve canonicalize 防路径逃逸;不存在 → toast「文件不存在或已被移动」);mock 三态 ok/missing/unsupported。**顺手修两既有缺口**:①Link 的 title 静默丢弃——StarterKit 内置 Link 无 title attr,改 `link:false` + `Link.extend` 补 attr + 序列化 `"title"`(新依赖 `@tiptap/extension-link` 3.32.2,StarterKit 内置包 pnpm 严格解析不显式安装不能 import);②md-it 默认 `normalizeLink` 百分号编码非 ASCII 目标(中文路径落盘被改写)→ 覆写恒等。fixture `attachment.md` 9 形态;E2E `attachment.js` 8/8(mock 链路:手写开即卡/混排不转/toast/菜单插入 filechooser 注入/哈希落盘/重载还原/无百分号编码)。真机(2026-10-31)插入/落盘/系统打开已验 |

## V2 特殊卡片(批次一,2026-10-30)✅ Callout+公式已完成

| 子项 | PRD | 状态 | 说明 |
| --- | --- | --- | --- |
| Callout 提示块 | 6.1.1/§10 | ✅ | `> [!INFO] 标题` 方言(md-it core 规则 retag,仅 INFO/SUCCESS/WARNING/CAUTION 四类,未知类型保持普通引用)+ `extensions/callout.tsx`(NodeView:标题 input(IME 安全 uncontrolled)+ hover 类型切换下拉);序列化标记行**必须写在 `> ` 前缀内**(push prefixStack 再 write);token `--callout-{type}(-bg)` 浅深两套;斜杠菜单 4 项;fixture `callout.md` 10 形态;E2E `callout.js` 7/7 |
| 行内公式 `$…$` | 6.1.3/§10 | ✅ | md-it inline 规则(before escape,`$$` 让块级):`$` 紧贴非空白才触发、不跨行;latex 走 `encodeURIComponent` 进 `data-latex` 属性(避免 HTML 转义歧义);`mathInline` atom inline 节点 + KaTeX renderToString NodeView,双击进源码编辑;input rule `$E=mc^2$ ` 打完即转 |
| 独立公式块 `$$…$$` | 6.1.3/§10 | ✅ | md-it core 规则:整段 `$$…$$` retag 为 div;**latex 从 inline token 原始 content 提取而非 children**(`\frac` 等反斜杠命令会被 CommonMark 转义规则吃掉);序列化统一 `$$/latex/$$` 三行(单行 `$$E$$` 归一化);`mathBlock` atom block 节点 + hover 编辑按钮;空行打 `$$` input rule 即转卡片;斜杠菜单「公式/行内公式」;fixture `math.md`(多行/引用内/紧贴边界/金额不触发);E2E `math.js` 9/9 + `math-font.js`(KaTeX 字体全同源加载,无外部请求) |
| 插入即编辑的焦点 race | — | ✅ 已绕开 | 空 latex 自动进编辑态的设计与插入命令的 `chain().focus()` 抢焦点(时序不稳,E2E/probe 两行为);改为占位「空公式」+ 双击/hover 按钮进入,交互少一步 magic 但稳定 |
| 斜杠菜单可点击/二级分组 | — | ✅ 顺带修 | 菜单项原本只支持键盘 Enter(鼠标点击无响应);且 COMMANDS 数组序与分组渲染序不一致时 Enter 会执行错误命令(callout 插入到数组头后暴露)。修法统一键盘/点击/渲染三方口径,点击直接传 item 对象。2026-11-05:菜单视觉对齐 `chrome-float`/`raised`/紧凑 item;无搜索时标题、列表、日期时间、提示块、公式、AI 收进二级菜单,支持左右键/Escape 与 hover;有搜索时仍平铺命中叶子命令,`/h1` 等熟手路径保持一步执行。2026-11-06:二级菜单改用 `DropdownMenu`,贴边翻转和悬停桥交给 Radix;编辑器保持焦点,`/` 过滤不中断 |

验证:134/134 单测(新增 callout/math fixtures)、`pnpm build` 过、`callout.js` 7/7、`math.js` 9/9、`callout-style.js`(4 类型浅/深色各自区分)、`math-font.js`(离线字体)。E2E 脚本均在 `/tmp/yanzhi-drive/`。

## M4 打磨稳定化 🔨 进行中

| 子项 | 状态 | 说明 |
| --- | --- | --- |
| 异常恢复 | ✅ | 验收 4:read_doc/read_all_docs 非法 UTF-8 → lossy 呈现能打开能存(cargo test `read_doc_lossy_on_invalid_utf8`);meta `parseMeta` 字段异型(数组/数字/字符串)回空对象;mock `setLastDoc` 对损坏 recent.json 容错(原裸 parse 会炸打开链路);loadDoc 失败 → `docError` 状态 → App toast「无法打开」,openDoc/navBack/navForward 失败不动历史栈;已有底子:原子写 + `.tmp` 不入索引、meta/recent/settings 文件级容错、重建索引入口 |
| 千文档性能 | ✅(mock 链 + 真机) | 验收 3 全过(mock 链,1000 篇=950 扁平+5 组×10):索引构建 5ms(<5000)/ 搜索端到端(去抖后含渲染)8ms(<100)/ 树滚动最大帧间隔 28ms(<50);真机实测 1000 篇目录用户确认无问题。`search.bench.test.ts` 回归断言(千篇 build <5s、三类查询中位 <100ms,实测 build ~30ms、查询 ~1ms)。E2E:`/tmp/yanzhi-drive/perf1k.js`(注意:勿预置 recent,否则自动开库欢迎页不出现;搜索计时用 insertText+MutationObserver,勿逐字 type) |
| IME 回归 | ⬜ | Windows/macOS 中文长文输入无异常 + 跨段连续划选(验收 2,真机为主) |
| 安装包 | ✅ macOS(dmg)+Windows(nsis + 免安装 zip) | macOS:`砚知.app` / dmg 真机冒烟过(2026-10-30);Windows NSIS 已出包。2026-11-14 CI 同时上传 `yanzhi-notes-windows-x64.zip`(解压即用),真机待验。未签名/公证(本机可用,分发需后续补) |

## 交互打磨批次(2026-11-08)✅

| 子项 | 说明 |
| --- | --- |
| ⌘/Ctrl+P 聚焦全局搜索 | 新增全局快捷键项 `search`(默认 `Mod+KeyP`,可在快捷键说明窗改键/冲突检测);信号走模块级 handler(`src/kb/search-focus.ts`)跨 App→DocTree→SearchBox,避免逐层透传 ref。原先找文档只能鼠标点搜索框 |
| ⌘/Ctrl+⌥+↑/↓ 段落上下移动 | `src/editor/extensions/move-block.ts`:以光标所在最外层块(段落/标题/列表)为单位与相邻兄弟块交换位置,只改块顺序不改内容(序列化仍是标准 md,往返 fixtures 不受影响)。**踩坑**:Tiptap v3 命令约定是「命令改 props.tr、框架派发」,命令里自己 dispatch 会触发 "Applying a mismatched transaction";列表移到最后时 Tiptap `TrailingNode` 会补一个空段(标准行为,md 序列化会规范化掉) |
| 标题层级徽标 H1–H6 | `src/editor/extensions/heading-badge.ts`:光标落在标题里时,标题左侧留白显示 H 级别小签(Decoration.widget,只在视图层,不进 doc 不影响序列化)。绝对定位挂标题左侧,不占行内空间 → 标题文字不抖动 |
| HTML 导出左侧大纲(2026-11-20) | `src/kb/export-html.ts`:导出页从「单栏正文」改为「大纲 + 正文」两栏(`.yz-layout` flex,大纲 232px 粘顶 + 右侧正文 848px,间距 48px,整页最大 1180px)。大纲由正文 H1~H6 自动生成(`buildToc` 在取 `innerHTML` **之前**跑,给每个标题写 `sec-N` 锚点 id,再拼 `nav.yz-toc`);条目按层级缩进、点击跳锚点、滚动高亮当前标题(与编辑器右栏 `TocPanel` 同口径:取最后一个已滚过顶部 96px 的标题)。内联脚本 `TOC_SCRIPT` 负责折叠/高亮,零外部请求。**响应式**:≤900px 大纲移到正文上方并默认折叠(脚本加 `body.yz-toc-collapsed`);无标题文档不生成大纲,走 `.yz-layout-solo` 正文居中。**踩坑**:① 打印/导 PDF 必须显式隐藏大纲 —— CSS `@media print` 里 `.yz-toc{display:none}` + `.yz-layout{display:block}`;macOS `createPDF` 走的是**屏幕**媒体布局、不执行 `@media print`,所以 Rust 侧 `export.rs` 的打印布局覆盖脚本里也要补 `.yz-toc{display:none!important}` 与 `.yz-layout{display:block!important}`(否则大纲会被画进 PDF 且正文被挤到一半宽);② 锚点 id 必须用序号而非标题文本,同名标题会撞 id。回归:`export-html.test.ts` 5/5(全量 432/432) |
| 导出补文档标题(2026-11-20) | 四种导出(Markdown / 离线 HTML / PDF / Word)统一在产物顶部补**文档标题**,让文件脱离砚知后仍自解释。口径收敛到 `src/export/doc-title.ts`:`normalizeDocTitle`(去空白与 `.md` 后缀)、`mdHasTitleHeading` / `docHasTitleHeading`(正文已有同名 H1 就不重复加)、`withMdTitle`(拼 Markdown)。各格式落点:MD = 顶部 `# 标题`;HTML/PDF = `h1.yz-doc-title` 横幅(**标题是文档名,不算章节,故意不进大纲**);Word = Pandoc `meta.title` → reference.docx 的 Title 样式段落。**踩坑**:① 标题里的 `#` 有两处会被 Markdown 吃掉 —— 行首是 ATX 标记(`# C# 基础` 会变成 `C# 基础` 的 H1 变体)、行尾是 ATX 闭合序列(`# 笔记 #` 实际解析成「笔记」)—— 统一全量转义 `\#`;② 判定「有没有同名 H1」不能只抠行做正则,ATX 规则会吃掉行尾 `#`,判定会和真实渲染对不上,`mdHasTitleHeading` 改成走真实解析(`mdToHtml` + DOMParser);③ Pandoc 的 `title` metadata 只在 meta 里写一次,正文已有同名 H1 时不写,否则 Word 里会出现两个标题。回归:`doc-title.test.ts` 8/8 + `docx-title.test.ts` 2/2(真调本机 Pandoc 生成 DOCX 后解 zip 回读 `word/document.xml` 断言 `w:pStyle w:val="Title"`,无 zip 库,自己按本地文件头 + inflateRaw 解一个条目) |
| 标题 Enter 退出标题态(2026-11-19) | `# ` InputRule / 工具栏进入标题后,普通 Enter 的下一行统一回到 paragraph;空标题原地转正文,标题开头/中间/末尾均不继承 heading。**踩坑**:标题末尾的 Enter 曾「连跳两行」——chain 里多余的 `setParagraph()` 在新块已是 paragraph 时返回 false(`setBlockType` 判为无需变更),`chain.run()` 因此判失败,keydown 事件继续冒泡给 Tiptap 核心 keymap 的 Enter → 又拆一次,多出一个空段。修复:末尾分支只调 `splitBlock()`(其新建块已按父级默认块落为 paragraph),`setParagraph()` 只留给「标题中间」分支。回归:`heading-shortcuts.test.ts` 8/8 |
| 表格默认对齐统一(2026-11-19) | 新插入的表格曾「表头居中、内容居左」。**根因不在业务代码**:浏览器 UA 样式给 `th` 的默认值是居中、`td` 是左对齐;新表格两个单元格都不带 inline `text-align`,于是各吃各的 UA 默认值,而砚知 CSS 从没给表格单元格定过默认对齐。修复:① `editor.css` 的 `.yz-editor-doc th, .yz-editor-doc td` 显式加 `text-align: left`(显式对齐的列走 inline style,优先级更高,不受影响);② 导出 HTML(`export-html.ts` PAGE_STYLE)与复制 HTML(`clipboard.ts` inlineStyles)两条离站链路同样要显式左对齐 —— 它们的目标环境(浏览器/邮件/微信)一样吃 UA 的 th 居中。**连带踩坑**:Tiptap v3 内置 `align` 属性与砚知自有的 `textAlign` 都会渲染 `style="text-align: …"`,两份并存时「取消对齐」只清 `textAlign`,残留的 `align` 仍渲染出 text-align → 点了没反应;已在 `extensions.ts` 去掉内置 `align`(`withoutBuiltinAlign`),`textAlign` 是列级对齐的唯一真相。回归:`table-align-default.test.ts` 7/7 |
| 状态栏文档统计 | 点状态栏字数弹统计面板:字数/字符(不含空格)/段落/图片/表格/预计阅读(300 字/分);`countDocStats` 纯函数在 `word-count.ts` |
| 左栏宽度可拖拽(2026-11-19) | 目录树与正文之间加可拖拽分隔条(`src/kb/SidebarResizer.tsx`):常态 1px 细线并合并相邻面板边框,鼠标悬停加粗到 2px、染主色并带轻投影 + `cursor: col-resize`,拖动实时改左栏宽度(夹在 180–480px),右侧正文区随宽度变化平滑收缩;双击复位默认 248px,键盘 ←/→ 微调(Shift 加速)、Home/End 跳边界;宽度存 `settings.sidebarWidth`,重启恢复。**踩坑**:① 拖动中必须关掉左栏的 `width transition`,否则宽度变化被缓动拖住、出现「跟不上鼠标」的滞后;拖完恢复 transition,双击复位才有平滑动画。② 拖动起点要存快照(`startX` + 起始宽度)再按位移算,不能拿当前宽度累加,否则会漂移。③ `mousemove`/`mouseup` 要挂 window(否则拖出分隔条就断了),且判断「是否在拖」要用 ref 而不是 state —— state 更新要等一次渲染,拖动第一帧会漏。④ 拖动结束落盘读 ref 不能读 state 闭包(闭包里是旧值),宽度会存错。回归:`sidebar-resizer.test.ts` 9/9 |
| 图片「从文件替换」 | 图片工具条新增按钮:选图 → 落 assets(哈希命名)→ 改写 src,不用手敲路径;与破图占位(见下)配套 |
| 记忆每篇文档的光标/滚动 | `meta.docs[rel].cursor = {pos, scrollTop}`;会话内存 Map,滚动停止 600ms/切文档/失焦/pagehide 落 meta;首次挂载与切回文档都恢复(保存点越界时不恢复光标,避免被 PM 拉到文末)。**搜索结果跳转与双链跳转不恢复**(用户要看的是命中处) |
| 快捷键说明窗口重做(UI) | 按「工程规格表」方向重做:标题带(等宽 kicker + 主色晕)+ 键帽样式(等宽字 + 底部投影)+ 点线引线双列分组(多列自动均衡)+ 限宽 760 居中(窗口拉大不散)+ 录制态主色描边脉冲;浅深主题同一套 token。原生窗口 460×600 → 800×780 且**允许用户调整大小**(`lib.rs` open_aux_window) |

文档右键菜单(同批):`src/editor/toolbar/EditorContextMenu.tsx`(新)接管正文右键 —— **永远拦掉浏览器默认菜单**;分组:剪贴板(复制为纯文本/HTML、剪切、粘贴为纯文本)/ 格式(行内标记 + 标题 1~6 + 正文/引用/列表)/ 插入(图片/表格/代码块/公式/提示块/折叠块/Mermaid/分割线)/ AI 助手(复用 AI_ACTIONS,带选项的走二级菜单;未配置时给「去配置」)/ 文档(导出 Markdown / 离线 HTML)。表格单元格的右键仍走表格菜单(它在里层先 preventDefault → 外层不弹)。
**踩坑**:① 菜单弹出后浏览器会把 DOM 光标挪走(点菜单项时甚至挪到文末),编辑器实时选区不可信 → 右键瞬间锁定"作用范围",所有动作按锁定范围执行;② 右键可能落在既有选区内(要保留整段选区)但浏览器的右键 mousedown 会先把选区收成光标 → 在 capture 阶段先记一份选区;③ 落点取"点击处字符但夹在本块内":短行右侧空白处 posAtCoords 会落到相邻块,标题/列表会套错块。

图片加载失败兜底(同批):`image-card.tsx` 的 NodeView 加失败态 → Typora 式「破图图标 + 图片地址(md 原文)」占位,地址过长截断(原生 title 给全);改地址后自动重试。空地址直接按失败处理。

## 轻量交互增补(2026-11-09)✅

| 子项 | 说明 |
| --- | --- |
| 搜索一键清除 | 搜索框有内容时显示清除按钮;`Esc` 同样清空并收起结果,`⌘/Ctrl+P` 聚焦后可快速重新搜索 |
| 大纲自动跟随 | 长文档滚动时,右栏 TOC 高亮项自动滚入面板可视区,避免章节多时当前项移出视野 |
| 目录批量折叠 | 左栏「目录显示」菜单与树空白处右键均提供「全部展开 / 全部折叠」;遍历树后一次写入 meta,不逐目录触发持久化 |
| 定位真实文件 | 文档/文件夹右键新增「在文件管理器中显示」,走 `tauri-plugin-opener` 的 `revealItemInDir`;浏览器 mock 显示完整路径 toast |

验证:`pnpm test` **260/260**、`pnpm build` 通过;浏览器界面回归 9/9(搜索清除与 `Esc`、全展开/全折叠、文件夹右键菜单、30 章节长文档 TOC 自动跟随与 `aria-current`)。真机文件管理器定位依赖已装 `opener:default` 权限,待桌面打包版抽检。

## Typora / 语雀取长补短批次(2026-11-09)✅

| 子项 | 说明 |
| --- | --- |
| 文档面包屑 | 标题上方显示知识库/文件夹/文档;点击根或文件夹会退出专注态、清除标签筛选、批量展开祖先目录并滚动+短暂高亮目标行。纯路径派生,不写 Markdown/meta |
| 待办进度 | 状态栏有 `taskItem` 时显示「已完成/总数」;点击定位下一个未完成待办,统计弹窗同步展示 |
| 最近打开 | `⌘/Ctrl+P` 空搜索态展示当前库最近 12 篇文档;记录存应用设置 `recentDocs[root]`,不进入知识库 meta;改名/删除后的失效路径在展示时按当前树过滤 |
| 复制为 Markdown | 工具栏「复制为」与正文右键新增;有选区复制选区、空选区复制全文,复用 `docToMarkdown` 唯一序列化出口 |
| 代码语言搜索 | 代码卡语言选择改为可输入过滤的弹层;候选来自 Shiki 官方注册表(242 canonical,含 vue/svelte/astro 等),未内置名字可作为自定义语言写入 fence,最近 5 个语言置顶,记录存应用设置 `recentCodeLanguages`;键盘上下/Enter/Esc 可用 |
| 大纲快速定位 | 大纲头部新增局部搜索,支持标题筛选、↑↓选择、Enter 跳转、Esc 清空/收起;跳转后标题稳定贴近正文顶部并立即标记当前项 |

顺手修正:大纲点击原先只 `scrollIntoView` 到视口边缘,长文跳转常停在底边;现显式计算滚动容器偏移并在下一帧校正。

验证:`pnpm test` **267/267**(新增面包屑、Markdown 选区复制、待办统计、设置容错);`pnpm build` 通过;浏览器交互回归 11/11(面包屑两级定位、最近文档持久化、待办跳转、Markdown 剪贴板、语言过滤与设置持久化、大纲筛选及顶部跳转)。未改变 Markdown 方言或序列化规则。

## Windows 切换文档/源码时界面抖动(2026-11-15)✅ 已修

**现象**:切换文档、切源码模式、切专注模式等任何「对文档的操作」,整个界面抖一下,底部状态栏被顶上去再落回来。

**根因(Win32 菜单栏客户区高度跳变)**:原生菜单每次状态变化都整体重建(`build_app_menu` → `AppHandle::set_menu`)。Tauri v2 在 Windows 上分两步做:
1. `remove_menu()` → `SetMenu(hwnd, NULL)` + `DrawMenuBar(hwnd)` —— 菜单栏被摘掉,**客户区比平时高约 20px**;
2. `window.set_menu(new_menu)` → `SetMenu(hwnd, hmenu)` + `DrawMenuBar(hwnd)` —— 菜单栏挂回,客户区缩回。

两步落在事件循环的**两轮**里,WebView2 子窗连收两次 resize。CDP 实测:`innerHeight` 761 → 781 → 761,状态栏 `sbTop` 725 → 745 → 725,`outerHeight` 不变。菜单栏那 20px 被视口吞进来又吐出去,底部栏(贴底 flex 布局)跟着上下弹。

**修法**:菜单结构只建一次,后续只就地改状态位。
- Rust 新增 `MenuHandles`(`src-tauri/src/lib.rs`):建菜单时把各 `CheckMenuItem` / `MenuItem` / `IconMenuItem` / `Submenu` 句柄存进 Tauri state;
- `set_view_state` 不再重建菜单,改调 `apply_view_flags_to_menu` → `set_checked` / `set_enabled` / `set_text`。muda 在 Windows 上走 `CheckMenuItem` / `EnableMenuItem` / `SetItemText` + `DrawMenuBar`,**不碰 `SetMenu`,不摘挂菜单栏** → 客户区尺寸不变;
- 「打开最近文件夹 / 打开最近文件」子菜单:`refresh_recent_folders` / `refresh_recent_files` + `replace_submenu_items`(先 `remove_at(0)` 清空再 `append`),只动子菜单子项,顶层 HMENU 不动;
- `kb.rs` 的 `set_recent` / `set_recent_file` 改调 `refresh_recent_menus`(不再 `build_app_menu`)。

**前端配套**:`src/App.tsx` 回写 `set_view_state` 的 effect 依赖里 `kb.currentPath` 换成 `hasDoc`(= `single.active || !!kb.currentPath`)。菜单只关心「有没有打开文档」,在两篇**已打开**的文档之间切换时 `hasDoc` 不变 → 不必回写 → 连 IPC 都不发。`sourceEnabled` 同口径用 `hasDoc`。

**验证**:CDP(远端调试端口 9222)实测切文档 / `set_view_state` / 面板开关 / 源码模式 / 单文件模式 / 专注模式 / `set_recent`,视口尺寸全部 0 次跳变(改前每次都有 1 次 +20px 跳变);Win32 P/Invoke 直读原生菜单确认勾选态与置灰正确;`pnpm test` **336/336**(54 文件)过、`pnpm build` 过。

## 右键「更改图标」Windows 卡顿与遮罩残留(2026-11-15)✅ 已修

**现象与定位**:图标弹窗原先 14 列紧凑展示并全量挂载 124 个 Lucide SVG,滚动时 WebView2 需要维护过多 SVG;Dialog overlay 默认带 backdrop blur,滚动内容时 WebView2 反复合成模糊背景,是剩余掉帧的主要来源。选中后关窗、meta 写入、entryIcons revision、目录树/标签页刷新也可能叠在同一帧。forceMount 隐藏保留整个弹窗的方案有关闭态遮罩残留风险,已弃用。

**修法**:
- src/kb/IconPickerDialog.tsx:7 列、40px 按钮、20px 图标、更大列距,弹窗宽度 520px;
- 固定行高虚拟滚动:分组头 30px、图标行 48px,只渲染视口附近 ±1 行;虚拟行用 absolute + translateY 定位,不再滚动时改上下 spacer 高度;
- src/kb/tree-icons.tsx + IconPickerDialog:基础图标形状渲染成隐藏 SVG sprite,弹窗单元格用 use 引用;sprite 放在 Dialog 外层,首次打开后缓存复用,但 overlay/content 关闭时照常卸载;
- src/components/ui/dialog.tsx:DialogContent 新增 overlayClassName,图标选择器对自身 overlay 关闭 backdrop blur,避免 WebView2 滚动时反复模糊合成;
- src/kb/DocTree.tsx:选中后先本地覆盖目录树图标,120ms 后再写 meta/触发 iconRevision,标签页等 App 级刷新与关窗动画错峰。

**验证**:Windows WebView2 CDP:打开时仅渲染 32 个按钮/32 个 use,列表总高 1402px;保留 backdrop blur 时程序化滚动出现 110~125ms 长帧,关闭该弹窗 backdrop blur 后同路径采样 0 个 >32ms 长帧;选中后 overlay/content 均为 0,无遮罩残留。pnpm test 336/336(54 文件)、pnpm build 通过。

## 标题改名清空正文(2026-11-17)✅ 已修

**现象**:新建文档后先输入正文,再到标题输入框改名并按 Enter,正文消失。

**根因**:编辑器 `onUpdate` 有 300ms 去抖;标题改名只调用 `flushSave()`,可能此时最新稿还没进 `dirtyRef`。随后同文档 `currentPath` 变化,YanzhiEditor 把「path 变化」当成换文档,用旧的空 `markdown` prop 重载编辑器,把用户刚输入的内容覆盖掉。

**修法**:
- `useKb` 增加正文装载代次 `contentEpoch`,只在真正读取/呈现另一篇文档时递增;同文档改名/移动只改路径、不改代次;
- `renameEntry` / `moveEntry` 先调用编辑器注册的 `beforeSwitch` 冲刷函数,把未去抖稿推入 `dirtyRef`,再阻塞 `flushSave` 落盘;
- YanzhiEditor 用 `contentEpoch` 区分「真正换文档」与「同文档路径变化」;空文档互切仍可靠代次触发重载。
- 标题按 Enter 后失焦提交改名,并在下一帧聚焦正文编辑区;AI 起标题入口固定到标题行/正文列最右侧。

**验证**:`pnpm vitest run src/editor/__tests__/title-rename.test.ts src/kb/__tests__/useKb.test.ts` 通过;`pnpm exec tsc --noEmit` 通过。

## Markdown 源码粘贴(2026-11-17)✅ 已修

**现象**:把 Markdown 源码粘贴到排版视图,`#`、列表、表格、代码围栏等仍按普通文本显示。

**修法**:新增 `src/editor/markdown-paste.ts`:文本命中 Markdown 语法特征时,走统一 `markdown-it → DOMParser → PM doc` 管线解析后插入。纯文本直接处理;VS Code 源码 HTML、砚知失败粘贴后的 PM 源码副本 HTML,只要无语义结构,也按 Markdown 处理(不要求 HTML/plain 在换行与样式 span 上逐字等价);普通纯文本仍走 PM 默认粘贴,语义富 HTML 仍走 `cleanPastedHtml`,代码块内保持源码原样。

**验证**:`pnpm vitest run src/editor/__tests__/markdown-paste.test.ts src/editor/__tests__/italic-underscore.test.ts src/editor/__tests__/paste-clean.test.ts src/editor/__tests__/image-url-paste.test.ts src/editor/__tests__/wiki-link-paste.test.ts` 通过;相关回归合计 43/43 通过;`pnpm exec tsc --noEmit` 通过。

## 裸 URL 自动链接吞逗号后缀(2026-11-19)✅ 已修

**现象**:`内网 http\://chwms-app.apps.intra.local,(apk,gitlab流水线产物)` 在编辑器里整段成为链接,打开文档(md → HTML)却只在 `,` 处正确截断。

**根因**:两条自动链接路径用了不同引擎——编辑器输入/粘贴走 Tiptap 内置 autolink/linkOnPaste(**linkifyjs**),把 `,(...)` 当 URL 路径吞掉;打开文档走 markdown-it(**linkify-it** 6),行为正确。

**修法**:关闭 Link 的 `autolink`/`linkOnPaste`,新增 `src/editor/extensions/autolink.ts`:按 Tiptap v3 autolink 逻辑同源复刻,tokenizer 换成 `md.linkify`(与 md-open 同实例,非 fuzzy:裸域名不成链,两路径一致);粘贴「整段恰为一个 URL」才转链接。linkify-it 不允许的裸域名/裸邮箱在输入时也不再成链(与保存后重开的表现一致)。

**删除回退(2026-11-20 补)**:删除使词不再构成链接(如删到只剩 `https://`)时,自动摘除词内「自动链接痕迹」变回文本。痕迹判定:mark 带 auto 标记,或覆盖文本与 href 互为前缀(删尾/生长造成的漂移都算);词须像 URL 残骸(含 `://` 或 `mailto:` 前缀)才触发,粘贴建链(占位词等)与改名链接不误拆。Link mark 新增内部属性 `auto`(rendered:false,不入 DOM/不落 md)。

**Typora 式实时成链(2026-11-19 补)**:输入/删除后实时检查光标所在词,`https://w` 起即被 linkify-it 匹配立即成链,继续输入随匹配生长,不等空格;词内 URL 之后的尾巴(如 `,(…)` 括注)实时摘除同 href 的链接 mark,边界与打开/存储一致。撤销/重做不参与(undo 摘链后不会被立刻加回);行内代码不动;词中 mark/改名链接不动,手动改名链接不受影响。生长实现:每次输入摘除词首起始的旧自动链接 mark、按当前匹配重新上 mark(href 同步);归属判定用「mark 起始于词首」而非 href 对比(href 永远滞后一拍,用 href 对比会把旧痕迹误判成手动链接导致无法连续输入——已踩)。同 URL 的重复 addMark 由新旧两分支叠加,结果幂等。

**损坏数据自愈(2026-11-19 补)**:旧 bug 已把损坏链接以 `[URL,(注)](URL,(注))` 写盘,仅修输入路径不够——打开时照旧整段成链。md-instance 新增 core 规则 `yz_repair_autolink_junk`:`text === href` 且 linkify-it 在尾部截断、尾部为「逗号+括注」(全/半角)的链接,拆成 `[url](url)` + 尾注纯文本,保存即固化;改名链接与合法含逗号 URL 不受影响。

**验证**:新增 `src/editor/__tests__/autolink.test.ts`(5 例:逗号截断/普通 URL/句尾标点/行内代码排除/粘贴语义)与 `markdown/__tests__/autolink.test.ts` 自愈 3 例(半角/全角/不误伤)、编辑器实时成链 9 例(含删除回退 3 例:删破回退/改名链接保护/历史自引用链接回退);autolink fixture 增逗号截断与句尾裸 URL 两行;全量 roundtrip fixtures 26/26、`tsc --noEmit` 通过;全量 vitest 仅 `pandoc-ast.test.ts` 1 例既有失败(改动前即可复现,与本修复无关)。

## 导出大纲开关(2026-11-22)✅

设置 → 导出 → HTML / PDF 排版新增「保留左侧大纲」(默认开)。开启时 HTML 保持左侧阅读大纲,PDF 继续写入阅读器大纲书签;关闭时 HTML 使用单栏布局且不注入大纲脚本,PDF 也不注入书签标记。知识库/单文件四处 HTML/PDF 导出均读取该设置。

## Windows PDF 书签精确跳转(2026-11-26)✅

Windows WebView2 生成的 PDF 此前所有 outline 目标都指向第一页顶部。根因不在 PDF 解析:导出 HTML 是 DOMParser 生成的未挂载文档,Chromium 对这种元素调用 `getComputedStyle(heading).position` 返回空串,旧代码用 `=== "static"` 判断,导致标题从未被设为 `position: relative`;PrintToPdf 于是把全部绝对定位的隐形标记排到第一页左上角,Rust 再按标记坐标反查也只能得到同一个位置。

修复分两段:

1. `src/kb/export-html.ts` 的 `injectPdfBookmarkMarkers` 不再依赖 detached 文档的 computed style,直接给标题设置定位容器;macOS 的分页脚本仍会改写 marker 的 page/top,不受影响。
2. `src-tauri/src/export.rs` 的坐标反查只在 Windows 编译:用 `pdf-extract::OutputDev` 逐字符记录标记的 PDF y 坐标,给没有内嵌 page/top 的 Windows 标记补 `/XYZ`;坐标解码失败时回退纯文本提取 + 页级 `/Fit`。macOS 继续走原来的纯文本提取,保持既有链路。

验证:`pnpm vitest run src/kb/__tests__/export-html.test.ts -t 书签标记`、`cargo test pdf_bookmark_tests`、`cargo check`、`pnpm build` 通过;用真实文档生成 PDF 后,标记分布在第 1–5 页且 top 各不相同。

## 导出成功提示文案(2026-11-26)✅

HTML/PDF/Word 导出成功提示的“打开所在位置”按平台显示:Windows 仍用“在文件管理器中显示”,macOS 用“在 Finder 中显示”;点击后自动关闭当前提示。DOCX 导出报告里的同入口同步处理。

## 关于页更新(2026-11-26)✅

设置 → 「关于」不再使用占位 Vault 图标,改用生成的应用 logo;新增产品联网边界与核心能力概览。文案修正为“AI 仅 BYOK,未开启/未使用不发起 AI 请求;外链图片按用户内容显式加载”,避免把外链图片加载误写成完全无网络请求。页面宽度对齐模板/外观页;按反馈不展示运行平台、技术栈、软件信息和仓库链接。

## 应用 Logo 更新(2026-11-26)✅

确认版「MD + 墨盘」logo 已替换为 `src-tauri/icons/icon-source.png`(1024×1024、RGBA、四角透明)。已用 `pnpm tauri icon` 重新生成桌面 PNG、macOS `.icns`、Windows `.ico` 与 Store 图标;欢迎页品牌区继续复用生成的 `icon.png`,因此同步更新。`.md` 文件关联仍使用独立的 `file-icon.ico/icns`,避免把应用 logo 和文件类型图标混用;Tauri 顺带产出的 iOS/Android 图标改动已还原,维持 PRD 的 Windows/macOS 范围。

## 图片工具条定位(2026-11-22)✅

图片工具条原先锚在图片下方,视觉上像“多出一行”;现改为锚在图片上方左侧,不遮挡图片内容也不占正文高度,选中图片后操作入口更贴近图片本体。

## 大文档切换 Loading(2026-11-22)✅

切换文档时编辑器先隐藏正文并在正文区域中央显示一个无遮挡的简约 spinner,再延迟两帧执行 md→DOMParser 与 `setContent`。这保证 loading 状态先完成一次绘制,大文档解析/NodeView 挂载占用主线程时界面不再像无响应;滚动连续稳定后才关闭 loading,并停止后续补写,避免 loading 消失后滚动条再“滚动一下”。空文档不进入该状态;短文档仍静默完成切换但不显示 spinner,只有约 20k 字符以上的正文才显示 loading,减少无意义闪动。新增切换 loading 回归于 `restore-cursor.test.tsx`。

## Pandoc 安装引导与导出诊断(2026-11-22)✅

**安装引导**:触发 Word 导出但未检测到 Pandoc 3+ 时,不再用短 toast + 直接跳设置;先弹安装引导,说明砚知不内置/不自动下载、给出 Windows winget / macOS brew 命令、官方安装页与 PATH 未生效时手动选择可执行文件的做法。设置 → 导出的 Pandoc 区在未就绪时也显示同样步骤。安装后可重启应用或在设置点击重新检测。

**导出失败诊断**:DOCX 失败改为对话框展示完整 Pandoc 诊断并支持复制。Rust 侧合并 Pandoc stdout/stderr(不同平台诊断输出不一致);保存/选择文件路径改用 Tauri FilePath 的 `into_path()` 而不是字符串化,减少 Windows 路径形态损失;保存路径必须有文件名且父目录存在。`withBinaryFile: invalid argument` 会被补充为可操作提示,列出 UNC 网络路径/云同步盘、路径过长/非法字符、自定义模板所在盘不可访问等常见原因。导出期间 Pandoc 不再直接读写用户选择的位置与模板:reference/theme/本地图片会先复制到应用本地缓存,DOCX 也在本地缓存生成后再由 Rust 复制到目标路径,规避 Haskell/Windows 对 `\\?\`、UNC 等路径形态的处理差异。

**验证**:`pnpm build`、`cargo check --tests`、`cargo test --manifest-path src-tauri/Cargo.toml pandoc_invalid_argument_gets_path_guidance -- --nocapture`、`cargo test --manifest-path src-tauri/Cargo.toml local_images_are_staged_for_pandoc -- --nocapture` 通过。

## 滚动记忆与 DOCX 主题跟随修复(2026-11-22)✅

**滚动记忆**:①首篇挂载原先不执行恢复逻辑,只依赖 `markdown/contentEpoch` 变化分支,应用重启或欢迎页首次打开必然落顶;②补写循环原来写入一次后因“当前值等于目标值”立刻停止,PM selection flush 可能晚于它把光标滚进视口,最终又被顶走;③只靠 blur 落盘,最后一次滚动在直接关窗时可能只留在内存。修复:首篇挂载走同一 `restoreCursor`;90 帧窗口内持续钉住目标位(用户 pointer/wheel/touch/key 输入立即让位);滚动停止 600ms 去抖写 meta;`pagehide/blur` 除保存 cursor 外还会触发 `flushMeta` 立即写出,不等原 300ms 去抖。新增 `src/editor/__tests__/restore-cursor.test.tsx` 锁首次挂载恢复。

**DOCX 代码块主题**:`runDocxExport` 的 useCallback 只依赖 `showToast`,闭包里的 `settings` 停在初始默认值;后端资源与 Pandoc 命令本身正确,但 UI 切到 Dracula/Monokai 后仍会把初始 `yanzhi` 发给 Rust。修复:导出开始时把 `codeTheme/codeHighlightMode` 冻进 `PendingDocxExport`,真正调用后端时读 pending,并在启动回调依赖中补齐两项,避免设置更新后导出旧主题。

**三态补充(同日)**:原“跟随当前主题”布尔开关扩展为 `docxCodeThemeMode = current | yanzhi | none`;旧 `docxCodeFollowTheme:false` 自动迁移为 `yanzhi`。`none` 走 Pandoc 无高亮模式(3.10+ 为 `--syntax-highlighting=none`,旧 3.x 回 `--no-highlight`)+ `yanzhi-plain-reference.docx`(SourceCode 无底色、VerbatimChar 不染色),并已打包该资源。

**验证**:`pnpm vitest run src/editor/__tests__/restore-cursor.test.tsx src/kb/__tests__/useKb.test.ts` 与 `pnpm vitest run src/__tests__/settings.test.ts` 通过;`pnpm build`、`cargo check --tests` 通过;已用 Pandoc 3.10 实测无主题产物无 token style、SourceCode 无底色。未改 Markdown 解析/序列化。

## 删除列表中间空项不再拆分列表(2026-11-25)✅

**问题**:有序列表中间有一个空列表项(如「17.」)时按 Backspace,PM 默认把空项 lift 成段落,列表被切成两截,下半截从 1. 重新编号(用户实测截图)。

**修复**:新增 `yzDeleteEmptyMiddleListItem` 扩展(priority 1000 抢在默认处理前):光标位于 bulletList/orderedList 的**中间**空列表项(父级空 textblock、listItem 有前后兄弟)时,Backspace 改为整项删除——前后仍是同一个列表,`start` 不动、序号自动续排,光标落到上一条列表项末尾。列表首/尾空项保留默认 lift 行为(退出列表的常规操作);TaskItem 不受影响。文档以列表结尾时 TrailingNode 补的空段落是 StarterKit 全局既有行为,序列化规范化会剥掉,不入 md。

**验证**:新增 `src/editor/__tests__/empty-middle-list-item-backspace.test.ts`(真实 keydown 路径:中间有序/无序空项删除+续排+md 序列化对拍、末尾空项保留默认 lift);`pnpm vitest run src/editor/__tests__` 除既有失败 `title-rename.test.ts`(干净基线同样失败,与本改动无关)外全过;`pnpm build` 过。未改解析/序列化路径,无需全量 fixtures。

## title-rename 测试时序修复(2026-11-25)✅

**现象**:`title-rename.test.ts` 自换文重载改为「rAF 两帧后再 setContent」(2026-11-15 Windows 防闪烁)后一直挂:epoch 变化的重载 effect 是 passive effect,在 `act()` 退出时才 flush,测试在 act 内等两帧时重载 rAF 还没调度,断言时正文尚未重载。

**修复**:测试改为 act 外 `await twoFrames()`(与 `restore-cursor.test.tsx` 同款 rAF 等待);产品逻辑无改动。

**验证**:`pnpm vitest run src/editor/__tests__` 36 文件 / 197 测试全过。

## 单文件模式标题并入正文滚动列(2026-11-25)✅

**需求**:单文件模式布局对齐知识库编辑区(语雀式)——文件名标题与正文放同一滚动列、一起滚动;不需要知识库标题左侧的文档图标。

**改动**(`SingleFileWorkspace.tsx`):①固定 header 两行收成一行(左:单文件下拉 + 文件路径 + 源码切换;右:大纲/保存/更多),标题 h1 移除;②新增 `singleDocHeader`(纯展示 h1,无图标、不可编辑——单文件标题此前也不是输入框,重命名仍走「另存为」),经 `docHeader` 传入 `YanzhiEditor`,渲染在滚动列内正文上方;③专注模式 header 隐藏后标题仍随正文显示(与知识库专注模式一致)。若后续要单文件内联改名,需新增任意路径重命的 Rust 命令(`rename_entry` 依赖 kb root,不可直接复用)。

**验证**:`pnpm build` 过;组件无既有单测覆盖,待真机抽检单文件/专注模式两态。

## 拖入 md 打开兜底(2026-11-25)✅ 代码完成,真机待验

**现象**:Mac 拖 md 进窗口只弹「无法获取拖入文件的原始路径」toast——WKWebView 沙盒不给 `File.path`,原窗口级兜底的路径分支在 macOS 永远落空(Windows WebView2 同样不给)。

**修复**:保持 `dragDropEnabled: false`(编辑器内部拖拽/图片落盘依赖 DOM 拖放事件,不能开原生拦截);拖入 md 且拿不到路径时,前端 `File.text()` 读出内容 → 新增 Rust 命令 `import_dropped_markdown` 落成应用缓存目录 `dropped-md/<毫秒时间戳>-<文件名>` 的独立 md(文件名做非法字符/路径分量清洗,缺 .md 自动补,原子写)→ 返回路径走既有 `open-path` 单文件打开链路。浏览器 mock 后端同名方法走内存 store。**语义注意**:打开的是缓存副本,⌘S 只写副本,要持久化需「另存为」;拖入路径可得的平台仍直开原文件。

**验证**:`cargo check`(Rust 改动)、`pnpm build`、`pnpm vitest run src/kb/__tests__`(21 文件/149 测试)过;真实拖放待真机验证。

## 提交记录(近期)

- M3 全量(fs 命令层/树/双链/搜索/assets/监听/回收站/排序/导入导出/设置)随 kb 系列提交;设置窗口化+关于页+菜单全量中文化 = a905c86
- V2 批次二四项各一提交:Mermaid 图表卡(依赖 mermaid 运行时)、文档历史快照(Rust 命令 + 面板/对话框 + diff)、折叠摘要块(details 节点 + md-it retag + 粘贴归一化)、附件卡片(attachment 节点 + Rust pick_files/open_path + Link title/normalizeLink 两缺口修复,含新依赖 @tiptap/extension-link);演示文档「V2 卡片演示.md」在用户库 Desktop/zhishi 中,真实链路打开+自动保存闭环已验(半角括号会被规范化转义为 `\(`,既有 escapeText 行为)

## 决策记录

- **右栏低频分区默认折叠(2026-10-31)**:反向链接与历史版本初始为收起态,点击分区头可展开;仍受菜单「显示」中的独立显隐控制,展开状态维持会话级、不持久化。
- **⌘S 立即保存(知识库态也生效,2026-11-08)**:原生菜单「保存」原先只在单文件模式启用(知识库态灰掉,理由是"点了没反应");但知识库自动保存是 2s 去抖,按 ⌘S 完全无反馈。现两种模式都可用:单文件=写回原文件,知识库=立即冲刷待写内容 + toast(有改动「已保存」/ 无改动「已是最新」)。菜单文案按模式切换(单文件「保存」/ 知识库「立即保存」),菜单项 id 改 `yz_save_doc`(原 `yz_save_single`),事件 action 改 `save-doc`;Windows WebView2 与浏览器 mock 走前端 keydown 分支(与 `bridgeMenuShortcuts` 同口径),macOS 走原生菜单 accelerator。
- **Toast 必须盖过 Dialog(2026-10-31)**:回收站恢复提示曾被同 `z-50` 的 mask 遮挡;全局 toast 固定 `z-[100]`,并加 `role=status/aria-live`,弹窗内操作反馈保持可见。
- **标签只存 meta 不进正文(6.3 定)**:§10 方言表无 #tag 行内语法,标签写入正文会污染往返与外部编辑;搜索把 tags 以 `#tag` 拼进正文索引只是命中技巧(raws 片段仍取原文)。置顶沿用同思路(meta.docs.pinned),与 sortIndex/折叠同一存储层。
- **图片 width/align 不入方言(M3 定)**:§10 方言表无宽度语法,不擅自扩;两者是会话级视图属性,重启即回原始尺寸(≤正文宽),持久化与 HTML 导出均不带。PRD §10 未加条目 = 明确不加。**表格列宽/行高/垂直对齐(2026-12-26 更新)**:仍不进 md,但改为持久化视图偏好存 `.yanzhi/meta.json` 的 `docs[rel].tableWidths` / `tableHeights` / `tableVAligns`(按表头签名+同名序号定位,列数/行数不匹配自动忽略;单文件模式无 meta 仍会话级);行高可拖拽行底边调整,工具栏「自适应列宽」清除列宽偏好,按各列内容长度自动分配权重;垂直对齐按列设置(顶部/居中/底部,顶部存 null),工具条下拉与右键菜单同步提供。
- **左栏入口归置(语雀式,2026-10-30)**:新建收敛为头部单个「+」下拉(文档/文件夹);回收站为低频入口,挪到左栏底部文字项;头部仅「+」「⋯」两个 icon。**lucide 1.x 里 `Trash` 与 `Trash2` 是同一图形**(带桶内两竖线,14px 细线下轮廓碎),无更干净的桶形候选,回收站图标改为 `DocTree.tsx` 自绘 `TrashGlyph`(盖沿+提手+锥形桶身)。**2026-10-31 用户反馈再收敛:树头部「⋯」整个移除**——导入 Markdown/导出当前文档/导出离线 HTML 三项移入原生菜单「文件」(最近打开与设置之间);重建索引只留设置(搜索分区)与搜索空态。**后续(全主题视觉优化)左栏齿轮已移除**,设置只走原生菜单 `⌘,` / 文件菜单。无文档时菜单导出 toast「未打开文档」。冒烟 `menu-smoke.js` 过;**菜单条目本身需真机肉眼**

## 关闭窗口保持后台(2026-11-03)✅

| 子项 | 状态 | 说明 |
| --- | --- | --- |
| 设置开关 | ✅ | 通用 →「关闭窗口时保持后台」,默认关;`settings.closeToTray` |
| 系统托盘 | ✅ | Tauri `tray-icon`:开设置即建托盘;左键打开主窗;菜单「打开砚知 / 退出砚知」;**单实例**(`tauri-plugin-single-instance`,2026-11-03):关到托盘后再点桌面图标唤起已有窗,不新开进程/托盘;二次启动带 `.md` 转前台打开 |
| 关窗行为 | ✅ | 开:冲刷后隐藏;关:走真退出。`CloseRequested` 一律先 prevent 再由前端分支。2026-11-06 修复 macOS 全屏关到托盘黑屏:不再直接 `window.hide`(全屏 space 会残留黑屏),改走 `NSApplication.hide/show` |
| 真退出 | ✅ | 菜单退出 / 托盘退出 → `ExitRequested` 拦下发 `yz-app-quit` → 前端确认后 `quit_app`(QuitArmed) |
| 保存策略 | ✅ | 知识库 `flushSave` 静默落盘;单文件 dirty 弹保存/放弃/继续(挂后台放弃=重载磁盘版清 dirty) |

## V3 AI 助手 BYOK(2026-11-02)✅ AI-0 + AI-1;2026-11-03 追加 AI-2/AI-3

| 子项 | 状态 | 说明 |
| --- | --- | --- |
| 设置「AI 助手」 | ✅ | 总开关/Base URL/模型(温度与 max tokens 保留内部默认值,设置页不展示);三步配置流(服务商→Key 连接→选择模型),`GET /models` 拉取列表,失败回落内置模型/手填;顶部按未开启/检查 Key/连接/选模型/待测试/配置成功展示阶段进度,关闭总开关时收起配置;Kimi Coding 走 Anthropic Messages;契约条(左侧主色描边);Key 进系统钥匙串(`keyring`)+App Data 0600 本机缓存,不进 settings.json/知识库 |
| 请求层 | ✅ | Rust `ai_chat`/`ai_test_connection`/`ai_cancel`/`ai_list_models`(reqwest+可取消);仅 https 或本机 http;浏览器 mock=localStorage+fetch |
| 选区浮动条 | ✅ | `SelectionBubble`:未开 AI 时格式全开(粗体/斜体/高亮/颜色/链接);AI 就绪时收起斜体与颜色,露出润色/扩写/缩写 +「更多 ▾」(2026-11-05 迁 Radix Dropdown,语气/语言/公式走二级菜单并统一菜单视觉);文案 `whitespace-nowrap` 防竖排;`AiChrome` 承接结果条与右键 |
| 右键 AI 子菜单 | ✅ | 选区右键;无选区可续写;「更多/右键」按上下文分写作/结构/卡片 |
| 斜杠 `/ai` | ✅ | 斜杠菜单 AI 分组,关键词含 ai;未配置时先弹确认「稍后再说 / 去配置」,确认后再打开设置 AI 页 |
| 结果三按钮 | ✅ | 插入/替换/仅复制(确认后写回);双链建议逐条可点插入;请求中轻量胶囊可取消 |
| AI-1 动作 | ✅ | 润色/续写/扩写/缩写/改语气/翻译/解释/纠错/总结为要点 |
| AI-2 结构 | ✅ | 生成大纲/整理结构(拆段+小标题,保留「拆段/小标题」搜索别名)/提取待办/整理为表格/双链建议(库内文档名过滤) |
| AI 起标题 | ✅ | 标题栏 Sparkles 入口;点击即请求(状态栏明示 host,当前文按 4k tokens 预算整篇发送、超出则「首尾 + 中段抽样」节选;气泡只显示生成状态并可取消);最多 3 候选,本地清洗 Markdown/非法字符/`.md`/长度;点击候选才走 `rename_entry`(联动双链/meta/索引/快照),同名后缀 toast;切文档取消、内容变化禁止应用。2026-11-05:去掉发送前二次确认;请求中复用选区 AI 的 Sparkles 脉冲 + 三点动画,不展示发送量/host;起标题不再把 max tokens 压到 192(GLM-5.3 等推理模型的 reasoning 会吃掉预算导致最终 content 为空),改用全局 AI 输出上限 |
| AI-3 卡片 | ✅ | 解释代码(插入)/改写代码(替换节点内容)/生成 Mermaid(选区 NL→围栏)/修正 Mermaid/生成公式(行内\|块级);代码块卡片 hover「AI」入口;`applyMode` 分流回写;多代码块时卡片显式传 `nodePos`,解释插在该块后方。2026-11-05 真机冒烟通过(润色 + 结构 + AI 起标题 + 卡片) |

| 右侧 AI 面板(原型) | ✅ 2026-12-30 | PRD §7.8 辅助项:右下角可拖动悬浮球入口(总开关开即露出,未验证时引导去设置),会话级开关、按文档在内存中保留(切文档与收起面板不丢,关闭应用清空、不落盘);上下文锚定选区/当前段落/全文(全文直接发送、可预览,不展示发送量;按设置的上下文窗口发送),**上下文预算按 tokens 计、不硬限字数**(`context-budget.ts`:设置可选 32k/64k/128k/256k 上下文窗口,默认 128k,按窗口扣输出预留与历史份额推导正文预算,历史封顶 8k;超预算「保留首尾 + 中段均匀节选」,节选时附原文总字数并提示可调大窗口);空白文档/空段落进入起草模式可直接要求生成初稿(发送 0 字正文),发送前明示范围与字数并可预览;空态快捷动作按内容与范围本地动态推荐,闲聊只回边界说明且不给回写按钮;内存多轮对话客户端拼最近 4 轮(单条超长历史裁首尾、已写入正文的消息不再整篇重复发送);**回复流式生成**:Rust 新增 `ai_chat_stream`(SSE 解析 + `ai-stream` 事件增量回传,服务端非流式返回兜底回落普通 JSON,取消仍走 `ai_cancel`),前端 `aiChatStream` 同构;气泡按砚知方言渲染(`ChatMarkdown`:高亮/Callout/公式 KaTeX/双链 chip/表格/任务,流式期间不渲染 Mermaid、完成后异步出图,HTML 白名单净化);支持停止保留已生成部分、重试、重新生成,输出达 max tokens 时提示「输出已达上限」可继续;请求 system 前置方言提示(`dialect.ts`,仅回写正文类请求);每条回复可插入/替换/仅复制回标准 Markdown,回写后提供一次性撤销与前后行级对比(写入后文档未再改动才整篇精确还原),左侧分隔条可拖动调宽(双击复位、键盘微调,宽度持久化到设置),加宽按钮一键切至半屏,状态栏复用 host 与取消;晚些打磨:状态区改纯文字流光、贴底才自动跟随并给「回到底部」、生成中可继续输入/Esc 停止/完成后回焦、新对话 6 秒内可撤销、错误可折叠与复制、流式 40ms 合并、思考过程折叠块(已深度思考用时 N 秒)、空正文兜底与停止剥离外层围栏。仅知识库模式,单文件与 macOS 原生菜单未受影响 |

未做(按 PRD 分期):AI-4 库级(默认不做)。`⌘/Ctrl+Shift+A` 打开 AI 动作菜单已做(可改键,见快捷键说明)。

## 下一步开工

1. **托盘真机抽检**:设置开启 → 关窗进托盘 → 左键恢复 → 托盘退出;单文件 dirty 关窗/退出确认;知识库关窗后内容已落盘
2. **M4 尾项**:IME 真机回归;安装包签名/公证
3. PDF 导出:Windows 已真机冒烟;macOS 已修复加载挂起、保存面板挂起、A4 原子块分页与 WKWebView chunk 拼接,继续抽检复杂版式;只读源码视图明确不做

## 踩过的坑(新代码前必读)

- **自动链接引擎二选一,别混用**(2026-11-19):Tiptap 内置 autolink 用 linkifyjs,markdown-it 用 linkify-it,两者对「URL 后跟 `,(`」的边界行为不同(linkifyjs 吞整段,linkify-it 正确截断)。凡涉及裸 URL 链接的新逻辑,统一走 `md.linkify`(见 `extensions/autolink.ts`),不要再开 Link 的内置 autolink/linkOnPaste

- **React 18 + shadcn new-CLI 组件**:新 CLI 生成的组件无 forwardRef(React 19 风格),radix `asChild` 的 ref 传递会断,popover/dropdown 定位失效。`button.tsx`/`dropdown-menu.tsx`/`context-menu.tsx`/`popover.tsx`/`dialog.tsx`(DialogOverlay:DialogPortal 内部 Presence/asChild 会克隆直接子元素挂 ref)已手工包;**之后每次 `shadcn add` 都要检查**
- **radix 弹层 trigger 不能依赖 CSS `:hover` 维持尺寸**(树「+」下拉实录:菜单弹出覆盖鼠标坐标 → `:hover` 转移到菜单 → `hidden group-hover:flex` 容器塌缩 → popper anchor rect 变 (0,0) → 菜单定位到屏幕左上角)。hover 显隐一律用 `opacity-0 group-hover:opacity-100`(+ `pointer-events-none group-hover:pointer-events-auto` 防透明误点),元素永远保有尺寸
- **radix 统一包(radix-ui ^1.8)的 Tooltip 强制要求 Provider**(独立包时代 Root 可裸用,统一包裸用直接抛 "Tooltip must be used within TooltipProvider" 白屏);且 **Tooltip 必须包在 DropdownMenu/Popover Trigger 的外层**——放内层会挡掉 asChild 注入的 pointerdown 处理器,菜单打不开。`Hint` 组件(`src/components/hint.tsx`)已封装:Provider + forwardRef(合并外部 ref 到 children)+ aria-label 注入(可传 null 关闭),新 icon 提示一律用它;注意注入会**覆盖手写 aria-label**(克隆 child 时 label 参数直接挂上),E2E 选择器用 `[aria-label*="…"]` 部分匹配。**shadcn 包装层 Trigger 全系已补 forwardRef**(button/dropdown-menu/context-menu/popover);另注意:Hint(TooltipTrigger)asChild 会把自己的 `data-slot` 合并进 child(如右键删除项的 data-slot 变 tooltip-trigger),E2E/样式选择器用 `role="menuitem"` 这类稳定属性
- **shadcn new-CLI 组件的动画类错配 data 变体**(全系实录):`data-open:animate-in` 匹配的是布尔属性 `[data-open]`,radix 实际用 `data-state="open"/"closed"/"delayed-open"/"instant-open"`——**右键菜单/popover/dialog/tooltip 的进出场动画从来没生效过**;且 tooltip 模板漏了 `instant-open`(skipDelay 300ms 内二次触发,如菜单项间移动)状态。已全量改为 `data-[state=open]:` 形态 + 补 instant-open 三件套(tooltip/dropdown/context/popover/dialog 五个文件)
- **flex 滚动**:任何 `flex-1` 滚动容器必须配 `min-h-0`,否则内容把 body 顶出滚动条;整页已设 `body overflow:hidden`,编辑列用 `min-h-0 flex-1`
- **装新依赖后必须重启 dev**:Vite optimizeDeps 在启动时定型,不重启会 resolve 失败(报错像没装一样)
- **Shiki**:必须传 theme(css-variables 占位主题)token 才会细分,否则整行一个 token;`@shikijs/langs`/`@shikijs/engine-javascript` 是直接依赖(pnpm 严格解析)。语言表统一走 `shiki-langs.ts` 的官方 `bundledLanguagesInfo` / `bundledLanguages`,别名归一到 canonical id 后懒加载,不再往 `code-highlight.ts` 加字面量 import;HTML/Vue 等 markup 语法需用 token explanation 的 TextMate scope 拆出标签名/属性名
- **@tiptap/suggestion 3.32**:`allowedPrefixes: null` 才能任意位置触发;浮层定位的 `fixed` 和 left/top 必须在同一个元素上;**同一 editor 挂第二个 suggestion 必须传独立 `pluginKey`**(默认 `suggestion$` 是模块级单例,重复挂载直接报 keyed plugin 冲突白屏)
- **Tiptap 3.32 InputRule**:handler 返回类型是 `void`(不是 2.x 的 boolean/tr),`undoable` 是必填字段;无效匹配时不改 tr 即可(no-op)
- **PM 位置算术**(table-utils 踩过):`$from.node(depth)` 的父级在 `depth-1` 不是 `depth+1`;`setNodeMarkup(pos)` 要求 `doc.nodeAt(pos)` 命中目标节点——单元格自身位置 = 表格内容起点(tablePos+1)+ 行偏移 + 行开标签 1 + 行内偏移,整体比直觉多 1
- **无浏览器工具时的 UI 验证**:`chromium-cli` 不在时,`/tmp/yanzhi-drive` 里有 playwright-core + 系统 Chrome(`channel:"chrome"`)驱动脚本,`pnpm dev` 起来后 `node drive.js` 可复用
- **updateAttributes 空区间**:collapsed TextSelection 下 `updateAttributes` 按 `[from,to)` 找节点,空区间命不中目标且**不报错**;浮层按钮链路要先 `setNodeSelection(pos)`(ImageToolbar 踩过)
- **jsdom 的 innerHTML 会把 U+00A0 序列化成 `&nbsp;` 实体文本**,文本级 `split("nbsp字符")` 匹配不到,实体和字符两种形态都要处理(paste-clean 踩过)
- **jsdom 测试 React 组件的两处必备补丁**(Raw HTML 点击进源码踩过):① `document.elementFromPoint` jsdom 未实现,PM 的 `posAtCoords` 一调就抛 `elementFromPoint is not a function` —— 点预览/正文类交互前先 `document.elementFromPoint = () => null` 打桩(用完还原);② **React 的 `onBlur` 走原生 `focusout`,不是 `blur`** —— 派发 `new FocusEvent("blur")` 不冒泡,React 收不到,断言「失焦收起」要用 `new FocusEvent("focusout", { bubbles: true })`
- **源码文本 ↔ 渲染位置映射**(Raw HTML 点击进源码踩过):iframe 与源码之间没有 DOM 关系,只能靠「规范化可见文本」对齐 —— 两边用同一套规则(跳标签/注释/script-style、解实体、连续 ASCII 空白折叠成一个空格、丢弃末尾空白),再用「同文本节点在文档中的出现次序」消歧同名文本;点不到文字(图片等)时按标签序号粗定位。另:**iframe 内部 click 不冒泡到父文档**,交互监听要挂到 `frame.contentDocument`,仅父容器 onClick 会漏掉真实点击
- **斜杠菜单二级不要自绘绝对定位**(2026-11-06):自绘子菜单会被主菜单 `overflow` 裁切,贴边不翻转,父子之间的空隙会把 hover 弄丢。展示改用 `DropdownMenu` 的 Sub。菜单必须 `modal={false}` 并拦住 `onOpenAutoFocus` / `onFocusOutside` / `onPointerDownOutside`,否则焦点离开编辑器,`/` 后面的过滤会中断
- **radix 菜单会移动焦点,PM 失焦期间不消费 DOM 选区变化**:菜单类(trigger+item)对行内 mark 的操作不能依赖 `chain().focus()` 恢复选区——`onOpenChange(true)` 时快照 `editor.state.selection`,命令前 `setTextSelection(快照)`;trigger 加 `onMouseDown preventDefault`。菜单打开瞬间焦点在 content 上,关闭时 radix 还焦点,均会干扰
- **PM 的 code mark 吞外层 mark**(DOMParser 行为):`<strong><code>` / `<font><code>` 解析后 code 文本只带 code,外层格式全丢,序列化时 font 被拆开。方言边界:行内代码内无格式,`font-color.test.ts` 锁定降级形态
- **headless 驱动的文本选择不可靠**:加粗/设色后段落换行变化,boundingbox 中心三击会点进行间隙(选中 `\n`);双击坐标随上方异步内容漂移。验证行内命令用键盘(Home + Shift+End)或"选区保留期间连续操作"(color11.js 模式),别重选。另:hover 才显示的容器(`hidden group-hover:flex`)内容不进 `innerText`,断言其内文本用 DOM 存在性(`page.$()`)别用 innerText;`$$eval` 只接受一个附加参数,多参包对象传;**radix DropdownMenu/ContextMenu 的 trigger 靠 pointerdown 打开,`$eval el.click()` 无效**——用真实 `hover()` + `click()` 序列(playwright 会驱动真实 :hover,radix 菜单本身 portal 可见可点,比自绘浮层好测),右键用 `click({ button: 'right' })`
- **同步命令里用 blocking_pick_folder 会死锁**(tauri-plugin-dialog):对话框跑在主线程事件循环,同步命令也在主线程 → 相互等待。必须 `async fn` 命令 + `spawn_blocking`(kb.rs 已是正确写法)
- **Windows 辅助窗 / 原生对话框叠开(2026-11-02 真机)**:① `WebviewWindowBuilder::build` 在**同步** command 里会死锁 → 白屏且关不掉,`open_aux_window` 必须 `async` + `AuxWindowLock` 双检防同 label 竞态;② `app.emit("kb-menu")` 会广播到所有 webview,只应 `main.emit`;③ 前端 `await listen` + 不稳定 deps 的 useEffect,清理时 `un` 常未赋值 → handler 泄漏 → 一点菜单弹出多个对话框/窗口(mac 不明显、Win 放大)。菜单/图谱/设置桥用 **ref + 只订一次 + disposed**;选文件/另存为等走 `withNativeDialog` 全局互斥(`dialog-gate.ts`)。菜单「关于」mac 只在应用菜单、Win 只在帮助,勿双端各塞一份
- **Windows 应用菜单勿照搬 mac 角色项**:Services / Hide / Hide Others 在 Win 上灰掉无意义;「砚知」菜单 Win 侧只留设置 + 退出
- **Windows WebView2 吞菜单 accelerator**:获焦时 `CmdOrCtrl+S/O/,` 等菜单加速键常不进 muda 事件 → 单文件 Ctrl+S「没反应」。前端对 Win/浏览器桥接这些键,macOS Tauri 仍只走原生菜单防双触发(`App.tsx` `bridgeMenuShortcuts`)
- **Windows 辅助窗勿继承主菜单栏**:`app.set_menu` 后新建窗会带「砚知/文件/编辑…」,设置/帮助/图谱不需要。`open_aux_window` 建窗后 `remove_menu()` 再 `show`(mac 菜单在系统栏,此 API 无效,保持原样)
- **辅助窗分层**:设置/快捷键用 `WebviewWindowBuilder::parent(&main)`(owner,始终压主窗之上、随主窗最小化);帮助/图谱不挂 parent,可与主窗并排切换。已开窗聚焦只 `set_focus`,冷启才建 parent 关系
- **Tauri 2 invoke 参数**:JS camelCase ↔ Rust snake_case 自动映射(folderRel → folder_rel),双端命名按各自习惯即可;**但返回值 serde 不映射**——Rust 结构体字段默认 snake_case 序列化,前端读 camelCase 会静默 undefined(TreeNode.is_dir 断裂实录,手测才发现:mock 后端 camelCase 验不出)。跨端结构体要么 `#[serde(rename_all = "camelCase")]` 要么逐字段 rename
- **mock 库首开文档是树序第一篇**(随笔/第一篇,不是开始使用):树序 = 文件夹递归在前。E2E 脚本要先点树切到目标文档再断言,同文档点击会被 openDoc 的 `rel===cur` 守卫拦下(行为正确,脚本易误判)
- **macOS Option 组合快捷键的 `e.key` 是特殊字符**(⌥F → `ƒ`):判断组合键用 `e.code === "KeyF"`,别用 e.key;浮层类组件的 Esc 关闭挂 window 级,不能只挂在 input(焦点在按钮/正文时也要能关);**同修饰键家族的快捷键必须互斥检查**(⌘F 查找没排除 shift → ⌘⇧F 专注模式把查找条也一起打开;两个 handler 都挂 window,preventDefault 不拦其它 listener)
- **WKWebView 的 navigator.clipboard.write 对 text/html 不稳**(手测实录:复制带表格文档贴出只剩拍平文本):富文本/纯文本复制统一走 tauri-plugin-clipboard-manager(`writeHtml(html, 纯文本回退)`,capabilities 加 allow-write-text/allow-write-html);且 getHTML 输出无样式,贴到微信/邮件必须先 `inlineStyles` 注入内联样式(无边框表格观感即"结构丢了")
- **浏览器 UA 样式给 `th` 的默认值是居中、`td` 是左对齐**(2026-11-19 实录):「表头居中、内容居左」的观感割裂**根因不在业务代码**,是 UA 默认值 + 项目 CSS 从没给表格单元格定过默认对齐。只要单元格没有 inline `text-align`(新插入的表格就没有),th 与 td 就各吃各的 UA 默认。修法:凡是要产出/渲染表格的地方都要显式给默认对齐 —— 编辑器 CSS、导出 HTML(PAGE_STYLE)、复制 HTML(inlineStyles)三条链路都要覆盖,漏一条就在导出/粘贴时复现。显式对齐的列走 inline style,优先级高于默认规则,不受影响
- **Tiptap v3 表格单元格自带 `align` 属性**:与项目自有的对齐属性并存 = 两个真相源,两者都渲染 `style="text-align: …"`;「取消对齐」只清其中一个 → 另一个残留,点了没反应。要么去掉内置的、要么统一用一个,别让两份并存
- **清华 crates.io 镜像对 index 请求 403(2026-10-31 实录)**:`mirrors.tuna.tsinghua.edu.cn/crates.io-index/config.json` 被拒(HTML 拒绝页),拉新 crate 必挂;已切 USTC(`src-tauri/.cargo/config.toml`,sparse+https://mirrors.ustc.edu.cn/crates.io-index/,curl 200 实测)。已缓存的 crate 不走 index 不受影响,所以平时无感、加新依赖才炸
- 修改任何解析/序列化行为:**必须跑全量 fixtures**(`pnpm test`,当前 157/157)
- **flexsearch 0.7.31 的 d.ts 是错的**(描述 async/worker 形态:`FlexSearch.create`、Promise search、number id),实际 ESM 默认导出 = Index 构造函数、同步 search 返回数组、string id 可用;vitest 走 CJS main 是 `{ Index }` 对象——`search.ts` 头部有运行时探测双兼容。**自定义切词必须挂 `encode`(返回 token 数组)**:挂 `tokenize` 函数静默不生效,CJK 会被默认拉丁编码器整段剥掉(搜索返回空)。多 token 默认 AND,`suggest:true` 兜底 OR
- **内容哈希跨端必须逐字符对齐**:Rust `format!("{hash:016x}")` 是完整 16 hex(`:012x` 是最小宽度不是截断,u64 会打出 16 位,JS 手写截断曾错位);JS BigInt 侧 `toString(16).padStart(16,"0")`。mock 与 Rust 两份实现靠测试向量锁定([0x61] → `af63dc4c8601ec8c`)
- **Tauri assetProtocol**:渲染本地图片需三处齐全——cargo feature `protocol-asset`、tauri.conf.json `security.assetProtocol.enable+scope`、前端 `convertFileSrc`;少 cargo feature 编译直接报 feature not enabled,少 conf 运行时 asset: 请求 403
- **E2E 断言图片别用 `.tiptap img`**:PM 会往编辑器 DOM 塞 `ProseMirror-separator` 无 src 占位 img(mark 间隙 gapfill),必须用内容选择器 `.yz-img-card img`
- **查找条本地输入与插件状态双向同步**:搜索定位等外部路径 `setSearch()` 只写 PM 插件 state,FindReplaceBar 的受控 input 不会自己变(打开是空的);Bar 里用 useEditorState 订阅 `findState.query` 反向 setQuery(自身输入时两者相等不会循环)
- **HTML5 拖拽排序的合成事件测试**:playwright 原生 dragTo 触发不了自绘 before/into/after 分区;在 evaluate 里手工派发 `dragstart/dragover/drop/dragend`(带 `new DataTransfer()`),`clientY` 取目标 rect 比例控制落区,React 合成事件正常响应
- **应用窗口内 HTML5 拖拽不工作的两个叠加根因**:① Tauri 2 `dragDropEnabled` **默认 true**,macOS 上原生 NSView 文件拖放 handler 会吞掉页面内 dragover/drop(浏览器无此层 → 「网页版好使、应用不行」);Rust 侧没人监听 `tauri://drag-drop`,关掉无损失,外部文件拖入反而恢复成 JS drop 事件(编辑器拖图插入依赖它)→ `tauri.conf.json` 窗口配置 `dragDropEnabled: false`。② WebKit 要求 dragstart 里 `dataTransfer.setData` 才真正发起拖拽(Chrome 不要求;注意 conf 改动靠旧 dev watcher 的重编译落地,新起 dev 显示 0.12s Finished 是复用该产物)
- **同文档改名不能只看 contentPath 判断换文**:编辑器 300ms 去抖稿可能还没回调到 `useKb`,而改名 IPC 可能先完成;若 path 一变就 `setContent(markdown state)`,会把刚输入内容重载回旧稿。路径重写类操作先 `beforeSwitchRef.current?.()` 收稿,编辑器换文判断加 `contentEpoch`(真正 presentDoc 才递增)区分换文与同文档改名。
- **HMR 给运行中的 App 换自定义 hook 会炸**:给 `useKb` 中途加 useCallback(hook 数量变化)vite 热更新到运行态,报 "change in the order of Hooks" → "Should have a queue. This is likely a bug in React";不是代码 bug,重启 dev/整页刷新即愈,E2E 新开页面不受影响
- **notify 自写抑制**:保存/新建/删除等自身 fs 变更也会触发 watcher,前端统一 `markSelfWrite()`(1.5s 窗口)豁免;Rust 侧过滤 `.yanzhi/` 前缀(meta 写入不触发重载)
- **外部文件拖入 WebView,只在 handleDrop 里 preventDefault 不够**:dragover 没被取消的目标不是合法落点,松手时 WebKit 走默认动作「打开文件」= 整窗导航到那张图,把应用盖掉(真机实录;PM 只管内部节点拖动,不替你取消 dragover)。修法两层:编辑器 `handleDOMEvents.dragover` 对 `Files` 类型取消 + `dropEffect=copy`(App 级 window dragover/drop 兜底——拖到工具栏/侧栏等非落点也不导航)。树排序没踩坑是因为 TreeRow 自己在 onDragOver 里 preventDefault 了。**合成 DragEvent 测试必须带 clientX/clientY**:PM 的 drop 处理先 `posAtCoords`,(0,0) 在编辑区外直接早退,handleDrop 根本不会被调用(树拖拽测不出这个问题,树不用 posAtCoords)
- **useEffect 里 setContent 会触发 React「lifecycle 里 flushSync」警告**:切换文档的 effect 同步派发 setContent → PM 挂载 React NodeView(代码块/图片卡片)→ Tiptap ReactRenderer 内部 flushSync,而此刻 React 还在 commit 阶段。修法(React 官方建议):派发挪进 `queueMicrotask`(加 `editor.isDestroyed` 守卫);事件处理器里的 dispatch 不受影响,只有 effect 里的会踩
- **Windows 切文档编辑器闪一下/抖动**:曾用 `requestAnimationFrame` 再 setContent,旧文多画一帧,随后滚动从旧 scrollTop 跳到恢复位。修法:换文前 `visibility:hidden` 藏正文表面 → microtask 里 setContent + 同步写 scrollTop → 1~2 帧补滚动后揭开,聚焦用 `dom.focus({ preventScroll: true })`
- **WKWebView 外部拖拽的两连坑(真机实录)**:① Finder 拖入的 File 常无 MIME type(粘贴板不带 UTI),`type.startsWith("image/")` 会静默滤掉——空 MIME 回退扩展名识别(`isImageFile`);② drop 事件的 **target 不可靠**(文件到了 window 兜底,但不在 `.yz-editor-doc` 上,PM 判「不属于编辑器」直接跳过)——图片落点用滚动区**坐标**判定插入(App 窗口级兜底),PM 自己接住的 drop `stopPropagation` 防双插。诊断手段:`import.meta.env.DEV` 时在 window drop 打日志(types/files/坐标/target),右键 → 检查看 Console

- **Windows 上 `AppHandle::set_menu` 会让客户区高度跳一下(2026-11-15 实录)**:Tauri v2 在 Win32 上分两步 —— `remove_menu()` 走 `SetMenu(hwnd, NULL)` + `DrawMenuBar`(菜单栏被摘掉,**客户区高约 20px**),`window.set_menu()` 再 `SetMenu(hwnd, hmenu)` 挂回去。两步落在事件循环的**两轮**里,WebView2 连收两次 resize(`innerHeight` 761→781→761),贴底的 flex 状态栏跟着上下弹 —— 表现为「切文档/切源码时整个界面抖一下」。**所以菜单结构只建一次**,后续状态变化只就地改:muda 的 `set_checked`/`set_enabled`/`set_text` 走 `CheckMenuItem`/`EnableMenuItem`/`SetItemText` + `DrawMenuBar`,**不碰 `SetMenu`**;子菜单换内容用 `Submenu::remove_at(0)` + `append`(只动 popup handle)。句柄存 Tauri state(`MenuHandles`)复用。另:前端回写菜单状态的 effect 依赖要收敛成「有没有打开文档」这种布尔量,别用 `currentPath` —— 否则每次切文档都发一次 IPC
- **mermaid SVG 会往 DOM 里塞 `<p>`**(htmlLabels 的节点标签):E2E 断言/点击编辑器段落别用 `.tiptap p`,会命中 SVG 内部 p(实录:点到预览区 → setNodeSelection → 打字把整张卡替换掉);一律用 `.tiptap > p`。且**整个编辑器是单一 contenteditable,`Meta+a` 是浏览器级全选全文档**(不是 codeBlock 内全选),NodeView content 的编辑测试用坐标定位光标(右下=末尾追加,左上+打字=破坏行首)
- **mermaid 12 全局单例并发 render 互踩**,渲染必须串行队列(promise chain);`initialize` 可重复调用,主题切换(浅 neutral/深 dark)重设即可;懒加载 `import("mermaid")` 生效时 cytoscape/elk/mermaid.core 是独立 chunk,别不小心静态 import 进主 bundle
- **「当前文档 md」的正确口径是 `dirtyRef.current ?? savedMdRef.current`,别读 markdown state**(历史快照批实录的既有 bug):自动保存落盘后 dirtyRef 清空,而 markdown state 停在 openDoc 时的版本——导出 md/HTML、复制、快照对比全在拿旧文。不能在 flushSave 里 setMarkdown 补同步:markdown prop 变化会触发 YanzhiEditor 整体重载(丢光标/丢撤销栈)。useKb 里 `savedMdRef` 在全部 8 处内容落点(loadDoc/restore/flushSave/空草稿/重命名/移动)同步;新加「取当前内容」的链路一律走 `getMarkdownNow`
- **md-it token retag 三坑(折叠摘要块实录)**:① 渲染器对 token 属性值**自动 HTML 转义**,`attrSet` 存解码明文即可,先手动 escapeAttr 会双重转义(fixture 对拍抓到 `&amp;amp;`);② 复用 html_block token 当闭标签必须改 `nesting = -1`(原 nesting=0 会被渲染成开标签,整篇嵌套错乱);③ PM renderHTML 的内容洞 `0` **必须是父节点唯一子节点**,`["details", attrs, ["summary",…], 0]` 运行时直接 RangeError 白屏(pageerror 才看到),正文包一层 `["div", {}, 0]`
- **TipTap 默认斜体 `_…_` 粘贴/输入规则会吞标识符**(实录:`_SPECIAL_LABEL` → 斜体 SPECIAL + LABEL,界面像 SPECIALLABEL);砚知序列化本就用 `*…*`,已换 `ItalicAsteriskOnly` 只保留星号规则(2026-11-05)
- **md-it 默认 `normalizeLink` 会把非 ASCII 链接目标百分号编码**(附件批实录:`./随笔/第一篇.md` 落盘变 `%E9%9A%8F…`,静默改写用户原文,违反 §4.4)——覆写 `md.normalizeLink = (url) => url` 关闭;`validateLink` 是另一个函数不受影响。同批:**StarterKit 内置的扩展不是项目的直接依赖**,pnpm 严格解析下 import 直接 resolve 失败(`@tiptap/extension-link` 实录),要显式 `pnpm add` 并重启 dev(与 Shiki 依赖同款坑)

## 遗留小事项

- 打包版右键菜单中文:dev 裸二进制常为英文(正常);以 `pnpm tauri build` 产物验证
- 主 bundle 1MB+:语言分包已做,入口级 code-split 可后续做(不阻塞)
