import { describe, expect, it } from "vitest";
import {
  ACCENT_PRESETS,
  DEFAULT_SETTINGS,
  DEFAULT_ACCENT,
  DEFAULT_SIDEBAR_WIDTH,
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
  AI_PANEL_WIDTH_MIN,
  aiPanelMaxWidth,
  clampAiPanelWidth,
  DEFAULT_AI_PANEL_WIDTH,
  accentPresetOf,
  accentVarsOf,
  applyTheme,
  DESK_PRESETS,
  deskPresetOf,
  parseSettings,
  resolvedIsDark,
} from "../settings";

describe("settings 解析(PRD §8)", () => {
  it("合法值直读,缺失/损坏回默认", () => {
    expect(parseSettings('{"theme":"dark","accent":"violet"}')).toEqual({
      ...DEFAULT_SETTINGS,
      theme: "dark",
      accent: "violet",
    });
    expect(parseSettings("{}")).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("not json")).toEqual(DEFAULT_SETTINGS);
  });
  it("未知主题值回 system(向前兼容旧配置)", () => {
    expect(parseSettings('{"theme":"sepia"}').theme).toBe("system");
    expect(parseSettings('{"theme":null}').theme).toBe("system");
  });
  it("界面风格:合法值直读,缺失/未知回 flat", () => {
    expect(parseSettings('{"uiStyle":"flat"}').uiStyle).toBe("flat");
    expect(parseSettings('{"uiStyle":"card"}').uiStyle).toBe("card");
    expect(parseSettings("{}").uiStyle).toBe("flat");
    expect(parseSettings('{"uiStyle":"glass"}').uiStyle).toBe("flat");
  });
  it("台面背景:6 预设;旧 cloud 迁移月白,未知回月白", () => {
    expect(parseSettings('{"desk":"warm"}').desk).toBe("warm");
    expect(parseSettings('{"desk":"mist"}').desk).toBe("mist");
    expect(parseSettings('{"desk":"ink"}').desk).toBe("ink");
    expect(parseSettings("{}").desk).toBe("moon");
    expect(parseSettings('{"desk":"neon"}').desk).toBe("moon");
    expect(parseSettings('{"desk":"cloud"}').desk).toBe("moon");
    expect(DESK_PRESETS).toHaveLength(6);
    const moon = deskPresetOf("moon");
    expect(moon.name).toBe("月白");
    expect(moon.light.workspace).toBe(moon.light.editor);
    // 纸色随台面成套变化,但保持极浅低饱和,避免破坏正文/Callout/代码块对比度
    expect(new Set(DESK_PRESETS.map((p) => p.light.editor)).size).toBeGreaterThanOrEqual(4);
    for (const p of DESK_PRESETS) {
      const lightness = Number(/^hsl\(\s*[\d.]+\s+[\d.]+%\s+([\d.]+)%/.exec(p.light.editor)?.[1]);
      expect(lightness, `${p.id} light.editor`).toBeGreaterThanOrEqual(97);
    }
  });
  it("主色预设:合法 id 直读,未知/异型回默认苔绿", () => {
    expect(parseSettings('{"accent":"violet"}').accent).toBe("violet");
    expect(parseSettings('{"accent":"pink"}').accent).toBe(DEFAULT_ACCENT);
    expect(parseSettings('{"accent":123}').accent).toBe(DEFAULT_ACCENT);
    expect(accentPresetOf("nope").id).toBe(DEFAULT_ACCENT);
    expect(accentPresetOf(undefined).id).toBe(DEFAULT_ACCENT);
    expect(DEFAULT_ACCENT).toBe("green");
  });

  it("accentVarsOf:预设按明暗取变体,自定义 hex 走 customAccent(无 --link),未知 id 回默认苔绿", () => {
    const greenLight = accentVarsOf("green", null, false);
    const greenDark = accentVarsOf("green", null, true);
    expect(greenLight["--primary"]).toBe("hsl(154 46% 40%)");
    expect(greenLight["--link"]).toBe("hsl(154 46% 34%)");
    expect(greenDark["--primary"]).toBe("hsl(154 50% 52%)");
    expect(greenDark["--link"]).toBe("hsl(154 50% 60%)");
    for (const p of ACCENT_PRESETS) {
      expect(p.dark["--link"], `${p.id} dark link`).not.toBe(p.light["--link"]);
    }
    expect(accentVarsOf("nope", null, false)["--primary"]).toBe(greenLight["--primary"]);
    expect(accentVarsOf("violet", null, false)["--primary"]).toBe(accentPresetOf("violet").light["--primary"]);
    const custom = accentVarsOf("green", "#2e8b57", false);
    expect(custom["--primary"]).toMatch(/^hsl\(/);
    expect(custom["--primary"]).not.toBe(greenLight["--primary"]);
    expect(custom["--link"]).toBeUndefined();
  });
  it("卡片边框/图片压缩:布尔直读,缺失或异型回 true", () => {
    expect(parseSettings('{"cardBorder":false,"imageCompress":false}')).toEqual({
      ...DEFAULT_SETTINGS,
      cardBorder: false,
      imageCompress: false,
    });
    expect(parseSettings('{"cardBorder":"off"}').cardBorder).toBe(true);
    expect(parseSettings('{"imageCompress":0}').imageCompress).toBe(true);
  });
  it("打字机滚动:布尔直读,缺失或异型回 false(默认关)", () => {
    expect(parseSettings('{"typewriterMode":true}').typewriterMode).toBe(true);
    expect(parseSettings("{}").typewriterMode).toBe(false);
    expect(parseSettings('{"typewriterMode":"on"}').typewriterMode).toBe(false);
  });
  it("表格单元格复制:布尔直读,缺失或异型回 false(默认关)", () => {
    expect(parseSettings('{"tableCellCopy":true}').tableCellCopy).toBe(true);
    expect(parseSettings("{}").tableCellCopy).toBe(false);
    expect(parseSettings('{"tableCellCopy":"on"}').tableCellCopy).toBe(false);
  });
  it("AI 设置:默认关;布尔/URL/模型/温度钳制;Key 不进 settings.json", () => {
    expect(parseSettings("{}").aiEnabled).toBe(false);
    expect(parseSettings("{}").aiProvider).toBe("custom");
    expect(parseSettings('{"aiEnabled":true}').aiEnabled).toBe(true);
    expect(parseSettings('{"aiBaseUrl":" http://127.0.0.1:11434/v1 "}').aiBaseUrl).toBe(
      "http://127.0.0.1:11434/v1",
    );
    expect(parseSettings('{"aiModel":" qwen "}').aiModel).toBe("qwen");
    expect(parseSettings('{"aiProvider":"kimi"}').aiProvider).toBe("custom");
    expect(parseSettings('{"aiProvider":"kimi_coding"}').aiProvider).toBe("kimi_coding");
    expect(parseSettings('{"aiBaseUrl":"https://api.deepseek.com/v1"}').aiProvider).toBe(
      "deepseek",
    );
    expect(parseSettings('{"aiBaseUrl":"https://open.bigmodel.cn/api/paas/v4"}').aiProvider).toBe(
      "zhipu",
    );
    expect(parseSettings('{"aiBaseUrl":"https://open.bigmodel.cn/api/paas/v4"}').aiBaseUrl).toBe(
      "https://open.bigmodel.cn/api/v1",
    );
    expect(parseSettings('{"aiBaseUrl":"https://open.bigmodel.cn/api/v1"}').aiBaseUrl).toBe(
      "https://open.bigmodel.cn/api/v1",
    );
    expect(parseSettings('{"aiTemperature":9}').aiTemperature).toBe(2);
    expect(parseSettings('{"aiMaxTokens":-1}').aiMaxTokens).toBe(0);
    expect(parseSettings("{}").aiContextTokens).toBe(128000);
    expect(parseSettings('{"aiContextTokens":256000}').aiContextTokens).toBe(256000);
    expect(parseSettings('{"aiContextTokens":100}').aiContextTokens).toBe(8000);
    expect(parseSettings('{"aiContextTokens":99999999}').aiContextTokens).toBe(1000000);
    expect(parseSettings('{"aiContextTokens":"256000"}').aiContextTokens).toBe(128000);
    expect(parseSettings('{"aiVerified":true}').aiVerified).toBe(true);
    expect(parseSettings('{"aiVerified":"true"}').aiVerified).toBe(false);
    expect(JSON.stringify(parseSettings('{"aiEnabled":true}'))).not.toMatch(/sk-/);
  });
  it("快照设置(§8 存储,V2):整数直读并钳制,缺失/异型回默认(30 份 / 5 分钟)", () => {
    expect(parseSettings('{"snapshotKeep":10,"snapshotIntervalMin":1}')).toMatchObject({
      snapshotKeep: 10,
      snapshotIntervalMin: 1,
    });
    expect(parseSettings('{"snapshotKeep":0}').snapshotKeep).toBe(1); // 上限至少 1
    expect(parseSettings('{"snapshotKeep":9999}').snapshotKeep).toBe(200);
    expect(parseSettings('{"snapshotIntervalMin":-5}').snapshotIntervalMin).toBe(0); // 0 = 每次保存都尝试
    expect(parseSettings('{"snapshotIntervalMin":9999}').snapshotIntervalMin).toBe(120);
    expect(parseSettings('{"snapshotKeep":"30"}').snapshotKeep).toBe(30); // 字符串异型回默认
  });
  it("启动偏好:welcome 直读,缺失/异型/未知回 last(5.0.4 默认直开上次库)", () => {
    expect(parseSettings('{"launch":"welcome"}').launch).toBe("welcome");
    expect(parseSettings('{"launch":"last"}').launch).toBe("last");
    expect(parseSettings('{"launch":"resume"}').launch).toBe("last");
    expect(parseSettings('{"launch":null}').launch).toBe("last");
  });
  it("关闭窗口时保持后台:布尔直读,缺失或异型回 false(默认关)", () => {
    expect(parseSettings('{"closeToTray":true}').closeToTray).toBe(true);
    expect(parseSettings("{}").closeToTray).toBe(false);
    expect(parseSettings('{"closeToTray":"on"}').closeToTray).toBe(false);
  });
  it("显示菜单项(左侧目录/右侧面板/工具栏):布尔直读,缺失或异型回 true(默认显示)", () => {
    expect(parseSettings('{"showLeftSidebar":false}').showLeftSidebar).toBe(false);
    expect(parseSettings('{"showLeftSidebar":0}').showLeftSidebar).toBe(true);
    expect(parseSettings("{}").showLeftSidebar).toBe(true);
    expect(parseSettings('{"showRightPanel":false,"showToolbar":false}').showRightPanel).toBe(false);
    expect(parseSettings('{"showToolbar":false}').showToolbar).toBe(false);
    expect(parseSettings('{"showToolbar":"off"}').showToolbar).toBe(true);
    expect(parseSettings('{"showRightPanel":0}').showRightPanel).toBe(true);
    // 右栏分区独立显隐:布尔直读,异型回 true
    expect(parseSettings('{"showTags":false,"showHistory":false}').showTags).toBe(false);
    expect(parseSettings('{"showOutline":"off"}').showOutline).toBe(true);
    expect(parseSettings('{"showBacklinks":0}').showBacklinks).toBe(true);
  });
  it("V3 阅读参数与自定义主题:逐字段校验并钳制", () => {
    const s = parseSettings(
      '{"customAccent":"#AABBCC","readerFont":"serif","readerFontSize":99,"readerLineHeight":1.4,"readerParagraphSpacing":0.4,"editorWidthMode":"fixed","editorWidth":9999,"tabIndentSize":99}',
    );
    expect(s.customAccent).toBe("#aabbcc");
    expect(s.readerFont).toBe("serif");
    expect(s.readerFontSize).toBe(22);
    expect(s.readerLineHeight).toBe(1.4);
    expect(s.readerParagraphSpacing).toBe(0.4);
    expect(s.editorWidthMode).toBe("fixed");
    expect(s.editorWidth).toBe(1200);
    expect(s.tabIndentSize).toBe(8);
    expect(parseSettings('{"tabIndentSize":0}').tabIndentSize).toBe(1);
    expect(parseSettings('{"editorWidthMode":"wide","editorWidth":100}')).toMatchObject({
      editorWidthMode: "adaptive",
      editorWidth: 600,
    });
    expect(parseSettings('{"customAccent":"red","readerFont":"mono"}')).toMatchObject({
      customAccent: null,
      readerFont: "default",
    });
  });
  it("左栏宽度:整数直读并钳制到 [180, 480],缺失/异型回默认 248", () => {
    expect(parseSettings('{"sidebarWidth":320}').sidebarWidth).toBe(320);
    expect(parseSettings("{}").sidebarWidth).toBe(DEFAULT_SIDEBAR_WIDTH);
    expect(parseSettings('{"sidebarWidth":"300"}').sidebarWidth).toBe(DEFAULT_SIDEBAR_WIDTH);
    expect(parseSettings('{"sidebarWidth":9999}').sidebarWidth).toBe(SIDEBAR_WIDTH_MAX);
    expect(parseSettings('{"sidebarWidth":10}').sidebarWidth).toBe(SIDEBAR_WIDTH_MIN);
    expect(parseSettings('{"sidebarWidth":null}').sidebarWidth).toBe(DEFAULT_SIDEBAR_WIDTH);
    expect(parseSettings('{"sidebarWidth":300.7}').sidebarWidth).toBe(301);
  });
  it("AI 面板宽度:按窗口动态上限钳制,缺失/异型回默认 340", () => {
    expect(parseSettings('{"aiPanelWidth":420}').aiPanelWidth).toBe(420);
    expect(parseSettings("{}").aiPanelWidth).toBe(DEFAULT_AI_PANEL_WIDTH);
    expect(parseSettings('{"aiPanelWidth":"400"}').aiPanelWidth).toBe(DEFAULT_AI_PANEL_WIDTH);
    expect(parseSettings('{"aiPanelWidth":9999}').aiPanelWidth).toBe(aiPanelMaxWidth());
    expect(parseSettings('{"aiPanelWidth":10}').aiPanelWidth).toBe(AI_PANEL_WIDTH_MIN);
    expect(parseSettings('{"aiPanelWidth":460.7}').aiPanelWidth).toBe(461);
    // 窄窗口下上限收窄,给正文留出可读宽度
    expect(clampAiPanelWidth(9999, 1000)).toBe(1000 - SIDEBAR_WIDTH_MIN - 360);
    expect(clampAiPanelWidth(9999, 700)).toBe(AI_PANEL_WIDTH_MIN);
  });
  it("快捷键:合法组合逐项读取,缺失/冲突格式回默认", () => {
    const s = parseSettings(
      '{"shortcuts":{"focus":"Alt+KeyG","find":"Mod+Alt+KeyF","replace":"KeyF"}}',
    );
    expect(s.shortcuts.focus).toBe("Alt+KeyG");
    expect(s.shortcuts.find).toBe("Mod+Alt+KeyF");
    expect(s.shortcuts.replace).toBe(DEFAULT_SETTINGS.shortcuts.replace);
    expect(s.shortcuts.slashMenu).toBe(DEFAULT_SETTINGS.shortcuts.slashMenu);
    expect(s.shortcuts.aiMenu).toBe(DEFAULT_SETTINGS.shortcuts.aiMenu);
  });
  it("代码块主题:只接受内置离线主题", () => {
    expect(parseSettings('{"codeTheme":"one-dark-pro"}').codeTheme).toBe("one-dark-pro");
    expect(parseSettings('{"codeTheme":"from-cdn"}').codeTheme).toBe("yanzhi");
  });
  it("导出大纲:布尔直读,缺失/异型回默认开启", () => {
    expect(parseSettings('{"exportOutline":false}').exportOutline).toBe(false);
    expect(parseSettings('{}').exportOutline).toBe(true);
    expect(parseSettings('{"exportOutline":"off"}').exportOutline).toBe(true);
  });

  it("Word 代码块配色:三态直读并兼容旧开关", () => {
    expect(parseSettings('{"docxCodeThemeMode":"none"}').docxCodeThemeMode).toBe("none");
    expect(parseSettings('{"docxCodeThemeMode":"yanzhi"}').docxCodeThemeMode).toBe("yanzhi");
    expect(parseSettings('{"docxCodeFollowTheme":false}').docxCodeThemeMode).toBe("yanzhi");
    expect(parseSettings('{"docxCodeFollowTheme":true}').docxCodeThemeMode).toBe("current");
    expect(parseSettings('{}').docxCodeThemeMode).toBe("none");
    expect(parseSettings('{"docxCodeThemeMode":"invalid"}').docxCodeThemeMode).toBe("none");
  });
  it("最近文档与代码语言:过滤异型/重复并限量", () => {
    const s = parseSettings(
      JSON.stringify({
        recentDocs: {
          "/kb": ["a.md", "", "a.md", 3, "b.md"],
          "": ["empty-root.md"],
          "/other": ["c.md"],
        },
        recentCodeLanguages: ["rust", "rust", "", 7, "typescript", "python", "go", "sql"],
      }),
    );
    expect(s.recentDocs).toEqual({ "/kb": ["a.md", "b.md"], "/other": ["c.md"] });
    expect(s.recentCodeLanguages).toEqual(["rust", "typescript", "python", "go", "sql"]);
    expect(parseSettings('{"recentDocs":[],"recentCodeLanguages":{}}')).toMatchObject({
      recentDocs: {},
      recentCodeLanguages: [],
    });
  });
});

describe("applyTheme 主色覆盖(浅/深两套)", () => {
  it("浅色挂 light 值,深色挂 dark 值;全部预设变量齐全", () => {
    applyTheme({ ...DEFAULT_SETTINGS, theme: "light", accent: "violet", uiStyle: "card" }, false);
    expect(document.documentElement.style.getPropertyValue("--primary")).toBe("hsl(258 78% 48%)");
    expect(document.documentElement.dataset.uiStyle).toBe("card");
    expect(document.documentElement.style.getPropertyValue("--workspace")).toBe(
      deskPresetOf("moon").light.workspace,
    );
    expect(document.documentElement.style.getPropertyValue("--code-desk-bg")).toBe(
      deskPresetOf("moon").light.codeBg,
    );
    applyTheme(
      { ...DEFAULT_SETTINGS, theme: "dark", accent: "violet", uiStyle: "flat", desk: "mist" },
      false,
    );
    expect(document.documentElement.style.getPropertyValue("--primary")).toBe("hsl(258 74% 62%)");
    expect(document.documentElement.dataset.uiStyle).toBe("flat");
    expect(document.documentElement.style.getPropertyValue("--workspace")).toBe(
      deskPresetOf("mist").dark.workspace,
    );
    expect(document.documentElement.style.getPropertyValue("--sidebar")).toBe(
      deskPresetOf("mist").dark.workspace,
    );
    expect(document.documentElement.style.getPropertyValue("--code-desk-bg")).toBe(
      deskPresetOf("mist").dark.codeBg,
    );
    for (const p of ACCENT_PRESETS) {
      for (const key of ["--primary", "--primary-foreground", "--ring", "--accent", "--accent-foreground", "--link"]) {
        expect(p.light[key], `${p.id} light ${key}`).toMatch(/^hsl\(/);
        expect(p.dark[key], `${p.id} dark ${key}`).toMatch(/^hsl\(/);
      }
    }
  });
  it("编辑纸色随台面预设成套生效,卡片与平铺一致", () => {
    for (const uiStyle of ["card", "flat"] as const) {
      applyTheme({ ...DEFAULT_SETTINGS, uiStyle, desk: "warm" }, false);
      expect(document.documentElement.style.getPropertyValue("--editor")).toBe(
        deskPresetOf("warm").light.editor,
      );
      expect(document.documentElement.style.getPropertyValue("--sidebar")).toBe(
        uiStyle === "flat"
          ? deskPresetOf("warm").light.workspace
          : deskPresetOf("warm").light.sidebar,
      );
    }
  });
  it("V3 主题参数写入编辑器 CSS 变量,自定义色覆盖主色", () => {
    applyTheme(
      {
        ...DEFAULT_SETTINGS,
        customAccent: "#336699",
        readerFont: "kai",
        readerFontSize: 19,
        readerLineHeight: 1.9,
        readerParagraphSpacing: 1.1,
        editorWidthMode: "adaptive",
      },
      false,
    );
    const root = document.documentElement;
    expect(root.style.getPropertyValue("--editor-font-size")).toBe("19px");
    expect(root.style.getPropertyValue("--editor-line-height")).toBe("1.9");
    expect(root.style.getPropertyValue("--editor-paragraph-gap")).toBe("1.1em");
    expect(root.style.getPropertyValue("--editor-font-family")).toContain("Kaiti");
    expect(root.style.getPropertyValue("--primary")).toContain("210.0");
    expect(root.style.getPropertyValue("--editor-content-max")).toBe("");
    applyTheme({ ...DEFAULT_SETTINGS, editorWidthMode: "fixed", editorWidth: 940 }, false);
    expect(root.style.getPropertyValue("--editor-content-max")).toBe("940px");
    applyTheme({ ...DEFAULT_SETTINGS, editorWidthMode: "adaptive", editorWidth: 940 }, false);
    expect(root.style.getPropertyValue("--editor-content-max")).toBe("");
  });
});

describe("resolvedIsDark 三态判定", () => {
  it("显式浅/深优先,system 看 OS", () => {
    expect(resolvedIsDark("dark", false)).toBe(true);
    expect(resolvedIsDark("light", true)).toBe(false);
    expect(resolvedIsDark("system", true)).toBe(true);
    expect(resolvedIsDark("system", false)).toBe(false);
  });
});
