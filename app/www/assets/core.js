/* 飞牛浏览器 · 核心：工具函数、终端识别、持久化与多语言 */

/* ---------------- 基础工具 ---------------- */
export var UA = navigator.userAgent || "";

export function qs(sel, root) {
  return (root || document).querySelector(sel);
}

export function qsa(sel, root) {
  return Array.prototype.slice.call((root || document).querySelectorAll(sel));
}

export function esc(value) {
  return String(value === undefined || value === null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function uid(prefix) {
  return (prefix || "id") + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
}

export function debounce(fn, wait) {
  var timer = 0;
  return function () {
    var args = arguments;
    var self = this;
    clearTimeout(timer);
    timer = setTimeout(function () { fn.apply(self, args); }, wait || 120);
  };
}

export function pad2(n) {
  return n < 10 ? "0" + n : String(n);
}

export function formatClock(ts) {
  var d = new Date(ts);
  return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
}

export function dayKey(ts) {
  var d = new Date(ts);
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
}

export function timeAgo(ts) {
  var diff = Date.now() - ts;
  if (diff < 60 * 1000) { return t("justNow"); }
  if (diff < 60 * 60 * 1000) { return t("minutesAgo", { n: Math.floor(diff / 60000) }); }
  if (diff < 24 * 60 * 60 * 1000) { return t("hoursAgo", { n: Math.floor(diff / 3600000) }); }
  return formatClock(ts);
}

export function dateGroup(ts) {
  var today = dayKey(Date.now());
  var d = new Date(ts);
  var key = dayKey(ts);
  if (key === today) { return t("today"); }
  var y = new Date(Date.now() - 86400000);
  if (key === dayKey(y.getTime())) { return t("yesterday"); }
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
}

export function hostOf(url) {
  try {
    var u = new URL(url);
    return u.host;
  } catch (err) {
    return String(url || "").replace(/^https?:\/\//, "").split("/")[0];
  }
}

export function originOf(url) {
  try {
    return new URL(url).origin;
  } catch (err) {
    return "";
  }
}

export function avatarStyle(seed) {
  var text = String(seed || "?");
  var hash = 0;
  for (var i = 0; i < text.length; i++) {
    hash = (hash * 31 + text.charCodeAt(i)) % 360;
  }
  var h1 = hash;
  var h2 = (hash + 42) % 360;
  return "background:linear-gradient(135deg,hsl(" + h1 + ",62%,46%),hsl(" + h2 + ",70%,38%))";
}

export function avatarText(name, url) {
  var src = String(name || "").trim();
  if (!src) { src = hostOf(url).replace(/^www\./, ""); }
  if (!src) { return "?"; }
  var first = src.charAt(0);
  if (/[\u3400-\u9fff\uf900-\ufaff]/.test(first)) { return first; }
  return first.toUpperCase();
}

/* ---------------- 网址处理 ---------------- */

// 判断主机名是否属于内网 / 本机 / 常见内网域名。
// 同时用于地址栏补协议、HTTPS 混合内容检测和“外网访问内网 IP”提示。
export function isPrivateHostname(value) {
  var host = String(value || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host) { return false; }
  if (host === "localhost" || host === "::1") { return true; }
  if (/\.(local|lan|home|internal|intranet|corp|localdomain)$/.test(host)) { return true; }
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^0\./.test(host)) { return true; }
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) { return true; }
  if (/^169\.254\./.test(host)) { return true; }
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)) { return true; }
  if (/^f[cd][0-9a-f]{2}:/.test(host)) { return true; }
  if (/^fe[89ab][0-9a-f]:/.test(host)) { return true; }
  return false;
}

export function normalizeUrl(input) {
  var value = String(input || "").trim();
  if (!value) { return ""; }
  // 含空白的内容按搜索词处理，避免被 URL 解析器当成 IDN 域名
  if (/\s/.test(value)) { return ""; }
  // 形如 host:port 的输入（localhost:8080）不能当作协议头处理
  var isHostPort = /^[^\/\s:]+:\d+(\/|$)/.test(value);
  if (!isHostPort && /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) {
    try {
      var parsed = new URL(value);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") { return ""; }
      return parsed.href;
    } catch (err) {
      return "";
    }
  }
  if (/^\/\//.test(value)) {
    value = "https:" + value;
  }
  var candidate = value;
  if (isHostPort || !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
    var hostPart = candidate.split("/")[0].split("?")[0].split("#")[0];
    var hostname = hostPart.replace(/:\d+$/, "");
    var localish = isPrivateHostname(hostname);
    // 无协议时必须是“带点的主机名”、本机 / 内网地址或显式端口，否则按搜索词处理
    if (!localish && !isHostPort && hostname.indexOf(".") < 0) { return ""; }
    var protocol = (localish || isHostPort) ? "http://" : "https://";
    candidate = protocol + candidate;
  }
  try {
    var url = new URL(candidate);
    if (!url.hostname) { return ""; }
    if (url.protocol !== "http:" && url.protocol !== "https:") { return ""; }
    return url.href;
  } catch (err2) {
    return "";
  }
}

export function looksLikeUrl(input) {
  return normalizeUrl(input) !== "";
}

export var SEARCH_ENGINES = {
  bing: {
    label: "必应",
    url: "https://www.bing.com/search?q=",
    home: "https://www.bing.com/"
  },
  baidu: {
    label: "百度",
    url: "https://www.baidu.com/s?wd=",
    home: "https://www.baidu.com/"
  },
  google: {
    label: "Google",
    url: "https://www.google.com/search?q=",
    home: "https://www.google.com/"
  }
};

export function searchUrl(engine, query) {
  var item = SEARCH_ENGINES[engine] || SEARCH_ENGINES.bing;
  return item.url + encodeURIComponent(query);
}

export function resolveInput(input, engine) {
  var value = String(input || "").trim();
  if (!value) { return ""; }
  var url = normalizeUrl(value);
  if (url) { return url; }
  return searchUrl(engine, value);
}

/* ---------------- 多语言 ---------------- */
var I18N = {
  "zh-CN": {
    appName: "浏览器",
    tagline: "自动识别终端 · 自适应排版",
    skip: "跳到主内容",
    navHome: "首页",
    navBookmarks: "书签",
    bookmark: "书签",
    navHistory: "历史",
    navTranslate: "翻译",
    navRemote: "远程",
    navDevice: "终端",
    navSettings: "设置",
    newTab: "新标签页",
    newTabShort: "新标签",
    omniboxPlaceholder: "输入网址或搜索内容",
    go: "前往",
    bookmarks: "书签",
    loading: "正在识别你的终端设备…",
    homeKicker: "终端自适应已开启",
    greetingMorning: "早上好，欢迎使用浏览器",
    greetingAfternoon: "下午好，欢迎使用浏览器",
    greetingEvening: "晚上好，欢迎使用浏览器",
    homeSub: "已识别为 {device}，视口 {size}，当前使用{layout}布局。",
    homeSubUnknown: "正在识别当前终端，布局会随屏幕自动切换。",
    searchPlaceholder: "搜索或输入网址",
    quickTitle: "快捷方式",
    quickEdit: "编辑",
    quickDone: "完成",
    add: "添加",
    recentTitle: "最近访问",
    viewAll: "全部",
    noRecent: "还没有访问记录",
    noRecentSub: "在地址栏输入网址，或从快捷方式开始。",
    privacyNote: "书签、历史与设置只保存在本机浏览器，不会上传到 NAS。",
    deviceCardTitle: "终端与布局",
    openDevice: "查看识别详情",
    bookmarksTitle: "书签",
    bookmarksSub: "常用的网站放在这里，任何终端打开都能一键进入。",
    addBookmark: "添加书签",
    searchBookmarks: "搜索书签",
    emptyBookmarks: "还没有书签",
    emptyBookmarksSub: "添加一个常用网址，或从快捷方式开始整理。",
    edit: "编辑",
    delete: "删除",
    open: "打开",
    exportData: "导出",
    importData: "导入",
    historyTitle: "历史记录",
    historySub: "按时间倒序排列，最多保留 400 条。",
    searchHistory: "搜索历史",
    clearHistory: "清空历史",
    confirmClearHistory: "确定清空全部历史记录？此操作不可撤销。",
    emptyHistory: "还没有历史记录",
    emptyHistorySub: "访问过的网页会自动记录在这里。",
    today: "今天",
    yesterday: "昨天",
    justNow: "刚刚",
    minutesAgo: "{n} 分钟前",
    hoursAgo: "{n} 小时前",
    deviceTitle: "终端识别",
    deviceSub: "识别结果来自浏览器 UA、Client Hints、屏幕尺寸、触控能力与系统偏好，可逐项复核。",
    identify: "识别结果",
    deviceKind: "设备类型",
    operatingSystem: "操作系统",
    browserName: "浏览器",
    engine: "渲染内核",
    screenSize: "物理屏幕",
    viewport: "视口尺寸",
    dpr: "像素密度",
    touch: "触控与指针",
    network: "网络",
    language: "语言",
    timezone: "时区",
    themeLabel: "外观",
    displayMode: "显示模式",
    safeArea: "安全区",
    motion: "动效偏好",
    contrast: "对比度偏好",
    cores: "CPU 线程",
    memory: "设备内存",
    colorDepth: "色深",
    fontFamily: "排版字体",
    glyphCheck: "中文字形",
    emojiCheck: "表情符号",
    supported: "支持",
    unsupported: "缺失",
    unknown: "未知",
    overflowCheck: "横向溢出",
    viewportMeta: "视口声明",
    securityHeaders: "安全响应头",
    layoutStatus: "布局状态",
    layoutAuto: "自动",
    layoutPhone: "手机",
    layoutTablet: "平板",
    layoutDesktop: "桌面",
    layoutTv: "电视",
    runSelftest: "运行排版自检",
    previewTitle: "多视口预览",
    previewSub: "同一份代码在手机、平板、桌面宽度下的真实渲染结果。",
    previewLoad: "加载预览",
    previewPhone: "手机 390 × 844",
    previewTablet: "平板 834 × 1112",
    previewDesktop: "桌面 1280 × 800",
    openInNew: "在新窗口打开",
    selftestTitle: "排版自检",
    selftestSub: "逐项检查编码、字体、溢出、触控目标、对比度与服务安全响应头。",
    selftestRun: "开始自检",
    selftestRerun: "重新自检",
    selftestRunning: "正在检查…",
    passCount: "通过",
    warnCount: "提醒",
    failCount: "失败",
    copyReport: "复制报告",
    reportCopied: "报告已复制到剪贴板",
    checkOk: "全部通过",
    checkWarn: "有提醒项",
    checkFail: "发现问题",
    settingsTitle: "设置",
    settingsSub: "所有设置保存在本机，刷新后仍然生效。",
    appearance: "外观",
    themeLabel2: "主题",
    themeAuto: "跟随系统",
    themeLight: "浅色",
    themeDark: "深色",
    fontSize: "字号",
    fontNormal: "标准",
    fontLarge: "大",
    fontXLarge: "特大",
    languageLabel: "界面语言",
    layoutLabel: "布局模式",
    layoutHint: "仅改变显示布局，不改变终端识别结果。",
    browserSection: "浏览",
    navSection: "导航",
    thisPage: "当前页面",
    copyLink: "复制链接",
    linkCopied: "链接已复制",
    searchEngine: "搜索引擎",
    openMode: "打开方式",
    openEmbed: "应用内嵌显示",
    openTab: "新标签页打开",
    openModeHint: "部分站点禁止被嵌入，失败时请改用新标签页。",
    viewerScale: "网页缩放",
    scaleFit: "适应屏幕",
    scaleDesktop: "桌面版",
    scaleHint: "桌面版把 1280px 宽的页面整体缩小，适合飞牛桌面等旧式页面；文字会变小。",
    scaleOn: "已切换为桌面版缩放",
    scaleOff: "已切换为适应屏幕",
    scaleButton: "桌面版",
    crossSiteNotice: "跨站打开 {host}：若登录后反复回到登录页，请改用“新标签打开”。",

    homepage: "主页",
    dataSection: "数据",
    exportJson: "导出数据",
    importJson: "导入数据",
    resetData: "清空全部数据",
    aboutSection: "关于",
    version: "版本",
    translateTitle: "翻译",
    translateSub: "文本翻译使用 MyMemory 免费接口；网页翻译会打开百度或 Google 的翻译页。",
    translateSourceLang: "源语言",
    translateTargetLang: "目标语言",
    translateAuto: "自动检测",
    translatePlaceholder: "粘贴或输入要翻译的文字（单次最多 3000 字符）",
    translateResultPlaceholder: "翻译结果会显示在这里",
    translateButton: "翻译",
    translateTranslating: "正在翻译…",
    translateSwap: "交换",
    translateCopy: "复制译文",
    translateCopied: "译文已复制",
    translateClear: "清空",
    translateEmpty: "请先输入要翻译的文字",
    translateTooLong: "单次最多翻译 3000 字符",
    translateFailed: "翻译失败，请检查网络后重试",
    translateQuota: "今日免费额度可能已用完，请稍后再试",
    translateDetected: "检测到 {lang}",
    translateAutoSwitched: "目标语言已自动切换为 {lang}",
    translatePrivacy: "文本会发送到 MyMemory 翻译服务；请勿翻译密码、密钥等敏感内容。",
    translateQuality: "免费接口对英中互译最稳定，其他语言质量可能有限。",
    translatePageTitle: "网页翻译",
    translatePageSub: "整页翻译由百度 / Google 的翻译页完成；它们同样禁止被嵌入，因此在新标签打开。",
    translatePageCurrent: "使用当前页",
    translatePageBaidu: "百度翻译此页",
    translatePageGoogle: "Google 翻译此页",
    translatePageNote: "百度翻译在国内可直连；Google 翻译需要能访问 Google。",
    translatePageOpened: "已在新标签打开网页翻译",
    translatePageMenu: "翻译此页",
    translatePopupBlocked: "浏览器拦截了新标签，请允许弹出窗口后重试",
    langZh: "中文（简体）",
    langEn: "英语",
    langJa: "日语",
    langKo: "韩语",
    langFr: "法语",
    langDe: "德语",
    langRu: "俄语",
    langEs: "西班牙语",
    langPt: "葡萄牙语",
    langIt: "意大利语",
    langAr: "阿拉伯语",
    serverStatus: "服务状态",
    checkNow: "检查",
    deviceInfo: "终端信息",
    privacyTitle: "隐私",
    privacyText: "书签、历史、设置只写入浏览器 localStorage；应用本身不收集、不上传任何数据。",
    saved: "已保存",
    invalidUrl: "请输入有效的 http 或 https 网址",
    nameLabel: "名称",
    urlLabel: "网址",
    save: "保存",
    cancel: "取消",
    mixedTitle: "HTTPS 下无法内嵌 HTTP 页面",
    mixedBody: "当前通过 HTTPS 打开浏览器，浏览器会阻止内嵌 HTTP 页面（混合内容）。如果目标是内网 IP，还需要设备与 NAS 在同一局域网或 VPN 内。请在新标签打开。",
    privateTitle: "内网地址可能无法从外网访问",
    privateBody: "当前访问的不是内网地址，而目标属于内网。外网设备无法直连 192.168.x.x、10.x.x.x、172.16-31.x.x 等内网 IP；请连接 VPN / 内网穿透，或回到同一局域网再访问。",
    networkSection: "网络与访问",
    networkCurrent: "当前访问地址",
    networkProtocol: "协议",
    networkLocation: "访问位置",
    networkMode: "页面模式",
    networkLan: "内网 / 本机",
    networkWan: "外网 / 域名",
    networkEmbedded: "嵌入在 fnOS 中",
    networkStandalone: "独立页面",
    networkHttpsHint: "HTTPS 下浏览器禁止内嵌 HTTP 页面，内网 HTTP 地址请在新标签打开。",
    networkWanHint: "当前不是内网地址；192.168 / 10 / 172.16 等内网 IP 需要 VPN 或内网穿透才能打开。",
    networkLanHint: "当前在内网；外网访问请用 fnOS 远程访问或 VPN，不要直接使用 192.168.x.x。",
    networkCopy: "复制当前地址",
    networkCopied: "当前地址已复制",
    openInRemote: "用远程浏览器打开",
    remoteChrome: "远程浏览器（内网）",
    remoteChromeHint: "内置 Chromium 运行在 NAS 上，可打开 192.168 等内网地址；仅通过 fnOS 网关可用。",
    remoteTitle: "远程浏览器",
    remoteHome: "返回远程桌面",
    remoteNormal: "普通模式",
    remoteFullscreen: "全屏",
    remoteExitFullscreen: "退出全屏",
    remoteFullscreenControls: "全屏控制",
    remoteSelect: "选择文字",
    remoteSelectExit: "退出选择文字",
    remoteSelectHint: "拖动选中文字，松手后可复制",
    remoteSelectEmpty: "未选中文字，请拖过一段文字",
    remoteCopyTitle: "复制选中的文字",
    remoteCopy: "复制",
    remoteCopyClose: "关闭",
    remoteCopied: "已复制",
    remoteCopyFailed: "复制失败，请手动选择文本",
    remotePseudoFullscreen: "当前浏览器不支持元素全屏，已切换为沉浸式全屏",
    remoteFullscreenBlocked: "无法在嵌入窗口内全屏",
    remoteFullscreenBlockedBody: "fnOS 的内嵌窗口没有授予全屏权限。已切换为沉浸式；要真正全屏，请在新窗口打开远程桌面。",
    remoteOpenFullscreenWindow: "在新窗口打开",
    remoteBack: "后退",
    remoteForward: "前进",
    remoteReload: "刷新",
    remoteGo: "前往",
    remoteExternal: "在外部打开",
    remoteKeyboard: "键盘",
    remoteStarting: "正在启动 NAS 上的 Chromium…",
    remoteLoading: "正在加载页面…",
    remoteHint: "画面由 NAS 上的 Chromium 实时转发；登录态、Cookie 与下载都保存在 NAS 的远程配置中。",
    remoteGatewayOnly: "远程浏览器只通过 fnOS 网关提供。请从应用中心打开本应用，或设置 FNB_REMOTE_ALLOW_TCP=1 调试。",
    remoteOffline: "远程浏览器连接中断，正在重试…",
    remoteFailed: "远程浏览器启动或操作失败",
    confirm: "确认",
    close: "关闭",
    bookmarkAdded: "已添加书签",
    bookmarkUpdated: "已更新书签",
    deleted: "已删除",
    historyCleared: "历史已清空",
    dataCleared: "数据已清空",
    imported: "数据已导入",
    importFailed: "导入失败，文件格式不正确",
    exportFailed: "导出失败",
    serverOk: "服务运行正常",
    serverBad: "无法连接本地服务",
    layoutChanged: "布局已切换",
    themeChanged: "主题已切换",
    embedHint: "部分站点禁止被嵌入显示。若页面空白，请使用“新标签打开”。",
    gotIt: "知道了",
    openExternal: "新标签打开",
    loadingPage: "正在加载页面…",
    emptyViewerTitle: "开始浏览",
    emptyViewerSub: "在地址栏输入网址，或从首页的快捷方式进入。",
    goHome: "回到首页",
    backHome: "首页",
    untitled: "未命名页面",
    tabs: "标签页",
    closeTab: "关闭标签页",
    newTabPage: "新标签页",
    cookieNote: "内嵌页面由第三方网站提供，其内容与隐私策略不受本应用控制。",
    selftestRunHint: "首次自检会读取当前页面布局，可能需要 1-2 秒。",
    copy: "复制",
    openLink: "打开链接",
    details: "详情",
    checkPass: "通过",
    checkWarnOne: "提醒",
    checkFailOne: "失败",
    checkInfo: "信息",
    notRun: "尚未运行",
    reportTitle: "浏览器 · 排版自检报告",
    time: "时间",
    unknownDevice: "未知设备",
    phone: "手机",
    tablet: "平板",
    desktop: "电脑",
    tv: "电视",
    deviceFallback: "浏览器",
    networkUnknown: "未提供",
    safeAreaNone: "无（桌面浏览器）",
    fontFallbackWarn: "未检测到常见中文字体，将使用系统回退字体",
    cjkOk: "中文与常用符号渲染正常",
    cjkBad: "当前字体缺少中文字形，请安装中文字体",
    emojiOk: "彩色表情符号可用",
    emojiBad: "表情符号可能显示为方块",
    noOverflow: "没有横向滚动",
    hasOverflow: "页面出现横向滚动，宽度 {w}px",
    viewportOk: "viewport 已声明 width=device-width 与 viewport-fit=cover",
    viewportBad: "viewport 声明不完整",
    headersOk: "CSP、nosniff 等安全头已生效",
    headersBad: "安全响应头缺失或无法读取",
    touchTargets: "触控目标",
    touchTargetsOk: "所有主要按钮均不小于 44 × 44",
    touchTargetsBad: "{n} 个按钮小于 44 × 44",
    contrastOk: "正文对比度 {ratio}:1",
    contrastBad: "正文对比度不足（{ratio}:1）",
    clipOk: "单行文本未被裁切",
    clipBad: "{n} 处单行文本被裁切",
    fontScaleOk: "字号缩放 {n}% 下布局正常",
    fontScaleBad: "字号缩放 {n}% 下出现溢出",
    encodingOk: "文档编码为 UTF-8",
    encodingBad: "文档编码不是 UTF-8",
    reduceMotionOn: "已遵循系统“减少动态效果”",
    reduceMotionOff: "系统未要求减少动效",
    keyboardOk: "键盘焦点可见",
    keyboardBad: "键盘焦点样式可能不可见",
    serviceOk: "本地服务响应正常（{ms} ms）",
    serviceBad: "本地服务无响应",
    runAt: "检测于 {time}",
    reportLine: "{status} · {name} · {detail}",
    previewNote: "预览为实时渲染，可点“在新窗口打开”单独查看。",
    hintDismissed: "提示已关闭",
    bookmarkCurrent: "收藏当前页",
    bookmarked: "已收藏",
    alreadyBookmarked: "该网页已在书签中",
    emptyUrl: "请先输入网址",
    tabLimit: "标签页数量已达上限（12 个）",
    restore: "恢复",
    restoreTabs: "恢复上次的 {n} 个标签页？",
    yes: "恢复",
    no: "不用了",
    more: "更多",
    menu: "菜单",
    selectLayout: "选择布局",
    apply: "应用",
    refresh: "刷新",
    back: "后退",
    forward: "前进",
    reload: "刷新",
    home: "首页"
  },
  "en-US": {
    appName: "Browser",
    tagline: "Device-aware layout, no broken text",
    skip: "Skip to content",
    navHome: "Home",
    navBookmarks: "Bookmarks",
    bookmark: "Bookmark",
    navHistory: "History",
    navTranslate: "Translate",
    navRemote: "Remote",
    navDevice: "Device",
    navSettings: "Settings",
    newTab: "New tab",
    newTabShort: "New",
    omniboxPlaceholder: "Enter a URL or search",
    go: "Go",
    bookmarks: "Bookmarks",
    loading: "Detecting your device…",
    homeKicker: "Adaptive layout is on",
    greetingMorning: "Good morning",
    greetingAfternoon: "Good afternoon",
    greetingEvening: "Good evening",
    homeSub: "Detected {device}, viewport {size}, using the {layout} layout.",
    homeSubUnknown: "Detecting this device; the layout follows the screen automatically.",
    searchPlaceholder: "Search or enter a URL",
    quickTitle: "Shortcuts",
    quickEdit: "Edit",
    quickDone: "Done",
    add: "Add",
    recentTitle: "Recently visited",
    viewAll: "All",
    noRecent: "No history yet",
    noRecentSub: "Type a URL above, or start from a shortcut.",
    privacyNote: "Bookmarks, history and settings stay in this browser; nothing is uploaded to the NAS.",
    deviceCardTitle: "Device and layout",
    openDevice: "View detection details",
    bookmarksTitle: "Bookmarks",
    bookmarksSub: "Keep frequently used sites here; they open the same way on every device.",
    addBookmark: "Add bookmark",
    searchBookmarks: "Search bookmarks",
    emptyBookmarks: "No bookmarks yet",
    emptyBookmarksSub: "Add a site to get started.",
    edit: "Edit",
    delete: "Delete",
    open: "Open",
    exportData: "Export",
    importData: "Import",
    historyTitle: "History",
    historySub: "Newest first; the latest 400 entries are kept.",
    searchHistory: "Search history",
    clearHistory: "Clear history",
    confirmClearHistory: "Clear all history? This cannot be undone.",
    emptyHistory: "No history yet",
    emptyHistorySub: "Pages you visit will appear here.",
    today: "Today",
    yesterday: "Yesterday",
    justNow: "just now",
    minutesAgo: "{n} min ago",
    hoursAgo: "{n} h ago",
    deviceTitle: "Device detection",
    deviceSub: "Detection combines the browser UA, Client Hints, screen size, input capabilities and system preferences.",
    identify: "Detection result",
    deviceKind: "Device",
    operatingSystem: "OS",
    browserName: "Browser",
    engine: "Engine",
    screenSize: "Screen",
    viewport: "Viewport",
    dpr: "Pixel ratio",
    touch: "Input",
    network: "Network",
    language: "Language",
    timezone: "Time zone",
    themeLabel: "Appearance",
    displayMode: "Display mode",
    safeArea: "Safe area",
    motion: "Motion",
    contrast: "Contrast",
    cores: "CPU threads",
    memory: "Memory",
    colorDepth: "Color depth",
    fontFamily: "Font stack",
    glyphCheck: "CJK glyphs",
    emojiCheck: "Emoji",
    supported: "supported",
    unsupported: "missing",
    unknown: "unknown",
    overflowCheck: "Horizontal overflow",
    viewportMeta: "Viewport meta",
    securityHeaders: "Security headers",
    layoutStatus: "Layout status",
    layoutAuto: "Auto",
    layoutPhone: "Phone",
    layoutTablet: "Tablet",
    layoutDesktop: "Desktop",
    layoutTv: "TV",
    runSelftest: "Run layout self-check",
    previewTitle: "Multi-viewport preview",
    previewSub: "The same code rendered at phone, tablet and desktop widths.",
    previewLoad: "Load preview",
    previewPhone: "Phone 390 × 844",
    previewTablet: "Tablet 834 × 1112",
    previewDesktop: "Desktop 1280 × 800",
    openInNew: "Open in new window",
    selftestTitle: "Layout self-check",
    selftestSub: "Checks encoding, fonts, overflow, touch targets, contrast and security headers.",
    selftestRun: "Start self-check",
    selftestRerun: "Run again",
    selftestRunning: "Checking…",
    passCount: "Passed",
    warnCount: "Warnings",
    failCount: "Failed",
    copyReport: "Copy report",
    reportCopied: "Report copied to clipboard",
    checkOk: "All checks passed",
    checkWarn: "Warnings found",
    checkFail: "Problems found",
    settingsTitle: "Settings",
    settingsSub: "Everything is stored locally and survives a refresh.",
    appearance: "Appearance",
    themeLabel2: "Theme",
    themeAuto: "System",
    themeLight: "Light",
    themeDark: "Dark",
    fontSize: "Text size",
    fontNormal: "Default",
    fontLarge: "Large",
    fontXLarge: "Extra large",
    languageLabel: "Language",
    layoutLabel: "Layout mode",
    layoutHint: "Changes display only; device detection stays the same.",
    browserSection: "Browsing",
    navSection: "Navigation",
    thisPage: "This page",
    copyLink: "Copy link",
    linkCopied: "Link copied",
    searchEngine: "Search engine",
    openMode: "Open links",
    openEmbed: "Inside the app",
    openTab: "In a new tab",
    openModeHint: "Some sites block embedding; switch to a new tab if a page stays blank.",
    viewerScale: "Page scaling",
    scaleFit: "Fit screen",
    scaleDesktop: "Desktop",
    scaleHint: "Desktop scales a 1280px page down to fit. Useful for desktop-only NAS pages; text becomes smaller.",
    scaleOn: "Desktop scaling enabled",
    scaleOff: "Fit-to-screen enabled",
    scaleButton: "Desktop",
    crossSiteNotice: "Cross-site {host}: if sign-in loops, open it in a new tab.",

    homepage: "Home page",
    dataSection: "Data",
    exportJson: "Export data",
    importJson: "Import data",
    resetData: "Clear all data",
    aboutSection: "About",
    version: "Version",
    translateTitle: "Translate",
    translateSub: "Text translation uses the free MyMemory API; page translation opens Baidu or Google Translate.",
    translateSourceLang: "From",
    translateTargetLang: "To",
    translateAuto: "Detect language",
    translatePlaceholder: "Paste or type text to translate (max 3000 characters)",
    translateResultPlaceholder: "The translation will appear here",
    translateButton: "Translate",
    translateTranslating: "Translating…",
    translateSwap: "Swap",
    translateCopy: "Copy translation",
    translateCopied: "Translation copied",
    translateClear: "Clear",
    translateEmpty: "Enter some text first",
    translateTooLong: "Up to 3000 characters per request",
    translateFailed: "Translation failed. Check your network and try again.",
    translateQuota: "The free daily quota may be used up. Try again later.",
    translateDetected: "Detected {lang}",
    translateAutoSwitched: "Target switched to {lang}",
    translatePrivacy: "Text is sent to the MyMemory service. Do not translate passwords or secrets.",
    translateQuality: "English and Chinese are the most reliable pairs; other languages may be limited.",
    translatePageTitle: "Page translation",
    translatePageSub: "Whole-page translation happens on Baidu or Google Translate, which also block embedding, so it opens in a new tab.",
    translatePageCurrent: "Use current page",
    translatePageBaidu: "Baidu Translate this page",
    translatePageGoogle: "Google Translate this page",
    translatePageNote: "Baidu Translate is reachable in mainland China; Google Translate requires access to Google.",
    translatePageOpened: "Opened page translation in a new tab",
    translatePageMenu: "Translate this page",
    translatePopupBlocked: "The browser blocked the new tab. Allow popups and try again.",
    langZh: "Chinese (Simplified)",
    langEn: "English",
    langJa: "Japanese",
    langKo: "Korean",
    langFr: "French",
    langDe: "German",
    langRu: "Russian",
    langEs: "Spanish",
    langPt: "Portuguese",
    langIt: "Italian",
    langAr: "Arabic",
    serverStatus: "Server status",
    checkNow: "Check",
    deviceInfo: "Device info",
    privacyTitle: "Privacy",
    privacyText: "Bookmarks, history and settings live in localStorage. The app collects and uploads nothing.",
    saved: "Saved",
    invalidUrl: "Enter a valid http or https URL",
    nameLabel: "Name",
    urlLabel: "URL",
    save: "Save",
    cancel: "Cancel",
    mixedTitle: "HTTP pages cannot be embedded from HTTPS",
    mixedBody: "This app is open over HTTPS, so the browser blocks embedding HTTP pages (mixed content). A private IP also requires the device and NAS to be on the same LAN or VPN. Open it in a new tab instead.",
    privateTitle: "Private IP may be unreachable from outside",
    privateBody: "The app is not on a private address, but the target is. Devices outside the LAN cannot reach 192.168.x.x, 10.x.x.x, or 172.16-31.x.x directly. Connect to a VPN, use a tunnel, or access from the same LAN.",
    networkSection: "Network & access",
    networkCurrent: "Current address",
    networkProtocol: "Protocol",
    networkLocation: "Location",
    networkMode: "Page mode",
    networkLan: "LAN / local",
    networkWan: "WAN / domain",
    networkEmbedded: "Embedded in fnOS",
    networkStandalone: "Standalone page",
    networkHttpsHint: "HTTPS pages cannot embed HTTP pages. Open LAN HTTP addresses in a new tab.",
    networkWanHint: "This is not a LAN address. Private IPs need a VPN or tunnel to open.",
    networkLanHint: "You are on the LAN. For remote access, use fnOS remote access or a VPN; do not use 192.168.x.x from outside.",
    networkCopy: "Copy current address",
    networkCopied: "Current address copied",
    openInRemote: "Open in remote browser",
    remoteChrome: "Remote browser (LAN)",
    remoteChromeHint: "Built-in Chromium runs on the NAS and can open private 192.168 addresses. Available through the fnOS gateway only.",
    remoteTitle: "Remote browser",
    remoteHome: "Back to remote desktop",
    remoteNormal: "Normal mode",
    remoteFullscreen: "Fullscreen",
    remoteExitFullscreen: "Exit fullscreen",
    remoteFullscreenControls: "Fullscreen controls",
    remoteSelect: "Select text",
    remoteSelectExit: "Exit text selection",
    remoteSelectHint: "Drag to select text, then copy",
    remoteSelectEmpty: "No text selected",
    remoteCopyTitle: "Copy selected text",
    remoteCopy: "Copy",
    remoteCopyClose: "Close",
    remoteCopied: "Copied",
    remoteCopyFailed: "Copy failed; select the text manually",
    remotePseudoFullscreen: "Element fullscreen is unavailable; using immersive mode",
    remoteFullscreenBlocked: "Fullscreen is blocked in the embedded window",
    remoteFullscreenBlockedBody: "The fnOS embedded window did not grant fullscreen permission. Immersive mode is active; open the remote desktop in a new window for true fullscreen.",
    remoteOpenFullscreenWindow: "Open in a new window",
    remoteBack: "Back",
    remoteForward: "Forward",
    remoteReload: "Reload",
    remoteGo: "Go",
    remoteExternal: "Open externally",
    remoteKeyboard: "Keyboard",
    remoteStarting: "Starting Chromium on the NAS…",
    remoteLoading: "Loading page…",
    remoteHint: "Frames are streamed from Chromium on the NAS. Logins, cookies, and downloads stay in the NAS remote profile.",
    remoteGatewayOnly: "The remote browser is only available through the fnOS gateway. Open the app from App Center, or set FNB_REMOTE_ALLOW_TCP=1 for debugging.",
    remoteOffline: "Remote browser connection lost. Retrying…",
    remoteFailed: "Remote browser failed to start or act",
    confirm: "Confirm",
    close: "Close",
    bookmarkAdded: "Bookmark added",
    bookmarkUpdated: "Bookmark updated",
    deleted: "Deleted",
    historyCleared: "History cleared",
    dataCleared: "Data cleared",
    imported: "Data imported",
    importFailed: "Import failed: invalid file",
    exportFailed: "Export failed",
    serverOk: "Service is running",
    serverBad: "Cannot reach the local service",
    layoutChanged: "Layout changed",
    themeChanged: "Theme changed",
    embedHint: "Some sites refuse to be embedded. If the page stays blank, open it in a new tab.",
    gotIt: "Got it",
    openExternal: "Open in new tab",
    loadingPage: "Loading page…",
    emptyViewerTitle: "Start browsing",
    emptyViewerSub: "Enter a URL above or pick a shortcut from the home page.",
    goHome: "Go home",
    backHome: "Home",
    untitled: "Untitled",
    tabs: "Tabs",
    closeTab: "Close tab",
    newTabPage: "New tab",
    cookieNote: "Embedded pages come from third parties; their content and privacy policies are outside this app's control.",
    selftestRunHint: "The first run reads the current layout and takes a second or two.",
    copy: "Copy",
    openLink: "Open link",
    details: "Details",
    checkPass: "passed",
    checkWarnOne: "warning",
    checkFailOne: "failed",
    checkInfo: "info",
    notRun: "not run",
    reportTitle: "Browser layout report",
    time: "Time",
    unknownDevice: "Unknown device",
    phone: "Phone",
    tablet: "Tablet",
    desktop: "Desktop",
    tv: "TV",
    deviceFallback: "Browser",
    networkUnknown: "not provided",
    safeAreaNone: "none (desktop browser)",
    fontFallbackWarn: "No common CJK font found; the system fallback will be used",
    cjkOk: "Chinese glyphs render correctly",
    cjkBad: "The current font has no Chinese glyphs",
    emojiOk: "Color emoji available",
    emojiBad: "Emoji may show as boxes",
    noOverflow: "No horizontal scrolling",
    hasOverflow: "Horizontal scrolling detected ({w}px wide)",
    viewportOk: "viewport declares width=device-width and viewport-fit=cover",
    viewportBad: "viewport declaration is incomplete",
    headersOk: "CSP, nosniff and other headers are present",
    headersBad: "Security headers are missing or unreadable",
    touchTargets: "Touch targets",
    touchTargetsOk: "All primary controls are at least 44 × 44",
    touchTargetsBad: "{n} controls are smaller than 44 × 44",
    contrastOk: "Body contrast {ratio}:1",
    contrastBad: "Body contrast is too low ({ratio}:1)",
    clipOk: "No clipped single-line text",
    clipBad: "{n} single-line texts are clipped",
    fontScaleOk: "Layout is stable at {n}% text size",
    fontScaleBad: "Overflow at {n}% text size",
    encodingOk: "Document encoding is UTF-8",
    encodingBad: "Document encoding is not UTF-8",
    reduceMotionOn: "Honoring reduced motion",
    reduceMotionOff: "Reduced motion not requested",
    keyboardOk: "Keyboard focus is visible",
    keyboardBad: "Keyboard focus style may be invisible",
    serviceOk: "Local service responded in {ms} ms",
    serviceBad: "Local service did not respond",
    runAt: "Checked at {time}",
    reportLine: "{status} · {name} · {detail}",
    previewNote: "Live rendering; open in a new window to inspect it alone.",
    hintDismissed: "Hint dismissed",
    bookmarkCurrent: "Bookmark this page",
    bookmarked: "Bookmarked",
    alreadyBookmarked: "This page is already bookmarked",
    emptyUrl: "Enter a URL first",
    tabLimit: "Tab limit reached (12)",
    restore: "Restore",
    restoreTabs: "Restore the last {n} tabs?",
    yes: "Restore",
    no: "Not now",
    more: "More",
    menu: "Menu",
    selectLayout: "Choose layout",
    apply: "Apply",
    refresh: "Refresh",
    back: "Back",
    forward: "Forward",
    reload: "Reload",
    home: "Home"
  }
};

var currentLang = "zh-CN";

export function setLang(lang) {
  currentLang = I18N[lang] ? lang : "zh-CN";
  document.documentElement.setAttribute("lang", currentLang);
  document.documentElement.setAttribute("data-lang", currentLang);
  return currentLang;
}

export function getLang() {
  return currentLang;
}

export function t(key, vars) {
  var dict = I18N[currentLang] || I18N["zh-CN"];
  var text = dict[key];
  if (text === undefined) { text = I18N["zh-CN"][key]; }
  if (text === undefined) { text = key; }
  if (vars) {
    Object.keys(vars).forEach(function (name) {
      text = text.split("{" + name + "}").join(String(vars[name]));
    });
  }
  return text;
}

/* ---------------- 持久化 ---------------- */
export var KEYS = {
  settings: "fnb.settings.v1",
  bookmarks: "fnb.bookmarks.v1",
  history: "fnb.history.v1",
  tabs: "fnb.tabs.v1",
  flags: "fnb.flags.v1"
};

export var DEFAULT_SETTINGS = {
  theme: "auto",
  lang: "",
  layout: "auto",
  fontScale: 100,
  search: "bing",
  openMode: "embed",
  viewerScale: "fit",
  showRecent: true,
  reduceMotion: "auto"
};

export var SEED_BOOKMARKS = [
  { title: "飞牛官网", url: "https://www.fnnas.com/" },
  { title: "必应", url: "https://www.bing.com/" },
  { title: "百度", url: "https://www.baidu.com/" },
  { title: "哔哩哔哩", url: "https://www.bilibili.com/" },
  { title: "知乎", url: "https://www.zhihu.com/" },
  { title: "GitHub", url: "https://github.com/" }
];

export function readJSON(key, fallback) {
  try {
    var raw = window.localStorage.getItem(key);
    if (!raw) { return fallback; }
    var value = JSON.parse(raw);
    return value === null || value === undefined ? fallback : value;
  } catch (err) {
    return fallback;
  }
}

export function writeJSON(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (err) {
    return false;
  }
}

export function loadSettings() {
  var stored = readJSON(KEYS.settings, {});
  var out = {};
  Object.keys(DEFAULT_SETTINGS).forEach(function (key) {
    out[key] = stored[key] === undefined ? DEFAULT_SETTINGS[key] : stored[key];
  });
  if (["auto", "light", "dark"].indexOf(out.theme) < 0) { out.theme = "auto"; }
  if (["auto", "phone", "tablet", "desktop", "tv"].indexOf(out.layout) < 0) { out.layout = "auto"; }
  if (["bing", "baidu", "google"].indexOf(out.search) < 0) { out.search = "bing"; }
  if (["embed", "tab"].indexOf(out.openMode) < 0) { out.openMode = "embed"; }
  if (["fit", "desktop"].indexOf(out.viewerScale) < 0) { out.viewerScale = "fit"; }
  if (out.lang !== "zh-CN" && out.lang !== "en-US") {
    out.lang = /^zh/i.test(navigator.language || "zh-CN") ? "zh-CN" : "en-US";
  }
  out.fontScale = clamp(Number(out.fontScale) || 100, 80, 150);
  out.showRecent = out.showRecent !== false;
  return out;
}

export function loadBookmarks() {
  var stored = readJSON(KEYS.bookmarks, null);
  if (!Array.isArray(stored)) {
    return SEED_BOOKMARKS.map(function (item, index) {
      return { id: "seed-" + index, title: item.title, url: item.url, createdAt: Date.now() };
    });
  }
  return stored.filter(function (item) {
    return item && typeof item.url === "string" && normalizeUrl(item.url);
  }).map(function (item) {
    return {
      id: item.id || uid("bm"),
      title: String(item.title || hostOf(item.url)),
      url: normalizeUrl(item.url) || item.url,
      createdAt: Number(item.createdAt) || Date.now()
    };
  });
}

export function loadHistory() {
  var stored = readJSON(KEYS.history, []);
  if (!Array.isArray(stored)) { return []; }
  return stored.filter(function (item) {
    return item && typeof item.url === "string";
  }).map(function (item) {
    return {
      id: item.id || uid("his"),
      title: String(item.title || hostOf(item.url)),
      url: item.url,
      ts: Number(item.ts) || Date.now()
    };
  }).slice(0, 400);
}

export function loadFlags() {
  var flags = readJSON(KEYS.flags, {});
  return flags && typeof flags === "object" ? flags : {};
}

export function saveFlags(flags) {
  return writeJSON(KEYS.flags, flags);
}

/* ---------------- 终端识别 ---------------- */
var KINDS = {
  phone: "phone",
  tablet: "tablet",
  desktop: "desktop",
  tv: "tv"
};

var uaCh = null;
var kind = "desktop";
var listeners = [];
var initialized = false;

function matchOne(list, value) {
  for (var i = 0; i < list.length; i++) {
    var m = value.match(list[i].re);
    if (m) { return { id: list[i].id, name: list[i].name, version: m[1] || "" }; }
  }
  return null;
}

var BROWSER_LIST = [
  { id: "wechat", name: "微信", re: /MicroMessenger\/([\d.]+)/i },
  { id: "qq", name: "QQ 浏览器", re: /QQBrowser\/([\d.]+)/i },
  { id: "uc", name: "UC 浏览器", re: /UCBrowser\/([\d.]+)/i },
  { id: "quark", name: "夸克", re: /Quark\/([\d.]+)/i },
  { id: "baidu", name: "百度浏览器", re: /(?:baidubrowser|BIDUBrowser)[\/ ]([\d.]+)/i },
  { id: "dingtalk", name: "钉钉", re: /DingTalk\/([\d.]+)/i },
  { id: "alipay", name: "支付宝", re: /AlipayClient\/([\d.]+)/i },
  { id: "weibo", name: "微博", re: /Weibo\/([\d.]+)/i },
  { id: "douyin", name: "抖音", re: /aweme\/([\d.]+)/i },
  { id: "edge", name: "Microsoft Edge", re: /Edg(?:e|A|iOS)?\/([\d.]+)/i },
  { id: "opera", name: "Opera", re: /(?:OPR|OPiOS)\/([\d.]+)/i },
  { id: "samsung", name: "Samsung Internet", re: /SamsungBrowser\/([\d.]+)/i },
  { id: "firefox", name: "Firefox", re: /(?:Firefox|FxiOS)\/([\d.]+)/i },
  { id: "chrome", name: "Chrome", re: /(?:Chrome|CriOS)\/([\d.]+)/i },
  { id: "safari", name: "Safari", re: /Version\/([\d.]+).*Safari/i }
];

var OS_LIST = [
  { id: "harmony", name: "HarmonyOS", re: /HarmonyOS[\/ ]?([\d.]+)?/i },
  { id: "android", name: "Android", re: /Android[\/ ]([\d.]+)/i },
  { id: "ios", name: "iOS", re: /OS[\/ ](\d+[._]\d+(?:[._]\d+)?)/i },
  { id: "ipados", name: "iPadOS", re: /OS[\/ ](\d+[._]\d+(?:[._]\d+)?)/i },
  { id: "windows", name: "Windows", re: /Windows NT ([\d.]+)/i },
  { id: "macos", name: "macOS", re: /Mac OS X[\/ ]?(\d+[._]\d+(?:[._]\d+)?)/i },
  { id: "chromeos", name: "ChromeOS", re: /CrOS [^\s]+ ([\d.]+)/i },
  { id: "linux", name: "Linux", re: /Linux/i }
];

function detectBrowser() {
  var found = matchOne(BROWSER_LIST, UA);
  if (!found) { return { id: "unknown", name: "浏览器", version: "" }; }
  return found;
}

function detectOS() {
  var found = matchOne(OS_LIST, UA);
  if (!found) { return { id: "unknown", name: "未知系统", version: "" }; }
  var version = String(found.version || "").replace(/_/g, ".");
  if (found.id === "ios" && /iPad/.test(UA)) { found.name = "iPadOS"; }
  if (found.id === "harmony" && !version) { version = ""; }
  return { id: found.id, name: found.name, version: version };
}

function detectEngine(browser) {
  if (browser.id === "firefox") { return "Gecko"; }
  if (browser.id === "safari") { return "WebKit"; }
  if (/iPhone|iPad|iPod/.test(UA)) { return "WebKit"; }
  if (browser.id === "unknown") { return "未知"; }
  return "Blink";
}

function detectKind() {
  if (/SMART-TV|SmartTV|Tizen|Web0S|WebOS|BRAVIA|NetCast|HbbTV|Android TV|GoogleTV|AFT[BM]|Fire TV|Roku|AppleTV/i.test(UA)) {
    return "tv";
  }
  if (/iPhone|iPod/.test(UA)) { return "phone"; }
  if (/iPad/.test(UA)) { return "tablet"; }
  if (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) { return "tablet"; }
  if (/Android/i.test(UA)) { return /Mobile/i.test(UA) ? "phone" : "tablet"; }
  if (/HarmonyOS/i.test(UA)) { return /Mobile/i.test(UA) ? "phone" : "tablet"; }
  if (/Windows Phone|IEMobile/i.test(UA)) { return "phone"; }
  var coarse = matchMedia("(pointer: coarse)").matches;
  var w = window.innerWidth;
  if (coarse && w < 1024) { return w < 600 ? "phone" : "tablet"; }
  return "desktop";
}

function deviceLabel(kindValue, osName, model) {
  if (model) { return model; }
  if (kindValue === "phone") { return osName === "iOS" ? "iPhone" : (osName + " 手机"); }
  if (kindValue === "tablet") { return /iPad/.test(UA) ? "iPad" : (osName + " 平板"); }
  if (kindValue === "tv") { return "电视 / 大屏"; }
  return osName + " 电脑";
}

export function readSafeArea() {
  var probe = document.createElement("div");
  probe.setAttribute("aria-hidden", "true");
  probe.style.cssText = [
    "position:fixed", "left:0", "top:0", "width:0", "height:0",
    "visibility:hidden", "pointer-events:none",
    "padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)"
  ].join(";");
  document.body.appendChild(probe);
  var cs = getComputedStyle(probe);
  var out = {
    top: parseFloat(cs.paddingTop) || 0,
    right: parseFloat(cs.paddingRight) || 0,
    bottom: parseFloat(cs.paddingBottom) || 0,
    left: parseFloat(cs.paddingLeft) || 0
  };
  probe.parentNode.removeChild(probe);
  return out;
}

export function glyphSupported(ch) {
  try {
    var canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    var ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) { return null; }
    var family = getComputedStyle(document.body).fontFamily || "sans-serif";
    ctx.font = "48px " + family;
    ctx.textBaseline = "top";
    ctx.fillStyle = "#000000";
    function draw(text) {
      ctx.clearRect(0, 0, 64, 64);
      ctx.fillText(text, 2, 2);
      return ctx.getImageData(0, 0, 64, 64).data;
    }
    function same(a, b) {
      for (var i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) { return false; }
      }
      return true;
    }
    function blank(data) {
      for (var i = 3; i < data.length; i += 4) {
        if (data[i] !== 0) { return false; }
      }
      return true;
    }
    var target = draw(ch);
    if (blank(target)) { return false; }
    var tofu = draw("\uFFFF");
    var replacement = draw("\uFFFD");
    if (!blank(tofu) && same(target, tofu)) { return false; }
    if (!blank(replacement) && same(target, replacement)) { return false; }
    return true;
  } catch (err) {
    return null;
  }
}

function meta() {
  return navigator.userAgentData || null;
}

function snapshot() {
  var browser = detectBrowser();
  var os = detectOS();
  var kindValue = detectKind();
  kind = kindValue;
  var width = window.innerWidth;
  var height = window.innerHeight;
  var vv = window.visualViewport;
  var connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection || null;
  var orientation = "landscape";
  try {
    if (screen.orientation && screen.orientation.type) {
      orientation = screen.orientation.type.indexOf("portrait") === 0 ? "portrait" : "landscape";
    } else {
      orientation = height >= width ? "portrait" : "landscape";
    }
  } catch (err) { orientation = height >= width ? "portrait" : "landscape"; }
  var model = uaCh && uaCh.model ? uaCh.model : "";
  return {
    kind: kindValue,
    kindLabel: t(KINDS[kindValue] || "desktop"),
    deviceLabel: deviceLabel(kindValue, os.name, model),
    model: model,
    os: os,
    browser: browser,
    engine: detectEngine(browser),
    ua: UA,
    platform: navigator.platform || "",
    width: width,
    height: height,
    screenWidth: screen.width,
    screenHeight: screen.height,
    availWidth: screen.availWidth,
    availHeight: screen.availHeight,
    dpr: window.devicePixelRatio || 1,
    colorDepth: screen.colorDepth,
    orientation: orientation,
    touchPoints: navigator.maxTouchPoints || 0,
    coarse: matchMedia("(pointer: coarse)").matches,
    fine: matchMedia("(pointer: fine)").matches,
    hover: matchMedia("(hover: hover)").matches,
    theme: document.documentElement.getAttribute("data-theme") || "light",
    prefersDark: matchMedia("(prefers-color-scheme: dark)").matches,
    reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
    moreContrast: matchMedia("(prefers-contrast: more)").matches,
    standalone: (matchMedia("(display-mode: standalone)").matches) || (navigator.standalone === true),
    language: navigator.language || "",
    languages: (navigator.languages || []).join(", "),
    timezone: (function () {
      try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (err) { return ""; }
    })(),
    networkType: connection ? (connection.effectiveType || "") : "",
    downlink: connection && connection.downlink ? connection.downlink : 0,
    rtt: connection && connection.rtt ? connection.rtt : 0,
    saveData: connection ? !!connection.saveData : false,
    cores: navigator.hardwareConcurrency || 0,
    memory: navigator.deviceMemory || 0,
    safeArea: readSafeArea(),
    uaCh: uaCh,
    charset: document.characterSet,
    fontFamily: getComputedStyle(document.body).fontFamily,
    cjk: glyphSupported("\u4e2d"),
    emoji: glyphSupported("\u{1F600}"),
    scale: vv ? vv.scale : 1
  };
}

export var Device = {
  init: function () {
    if (initialized) { return; }
    initialized = true;
    kind = detectKind();
    document.documentElement.setAttribute("data-kind", kind);
    if (meta() && meta().getHighEntropyValues) {
      meta().getHighEntropyValues(["model", "platformVersion", "architecture", "bitness", "uaFullVersion"])
        .then(function (values) {
          uaCh = values;
          emit();
        })
        .catch(function () { /* 忽略 */ });
    }
    var refresh = debounce(function () {
      kind = detectKind();
      document.documentElement.setAttribute("data-kind", kind);
      emit();
    }, 120);
    window.addEventListener("resize", refresh, { passive: true });
    window.addEventListener("orientationchange", refresh, { passive: true });
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", refresh, { passive: true });
    }
    try {
      matchMedia("(prefers-color-scheme: dark)").addEventListener("change", emit);
      matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", emit);
      matchMedia("(pointer: coarse)").addEventListener("change", emit);
      matchMedia("(display-mode: standalone)").addEventListener("change", emit);
    } catch (err) {
      /* 旧浏览器忽略 */
    }
  },
  snapshot: snapshot,
  get kind() { return kind; },
  onChange: function (fn) {
    listeners.push(fn);
    return function () {
      var index = listeners.indexOf(fn);
      if (index >= 0) { listeners.splice(index, 1); }
    };
  },
  refresh: function () {
    kind = detectKind();
    emit();
  }
};

function emit() {
  var snap = snapshot();
  listeners.slice().forEach(function (fn) {
    try { fn(snap); } catch (err) { /* 单个订阅失败不影响其他 */ }
  });
}

export function resolveLayout(override) {
  if (override && override !== "auto") { return override; }
  // 布局跟随设备类型，而不是跟随旋转后的宽度：
  // 手机横屏仍是手机布局，平板横屏仍是平板布局，旋转不会把页面重排成另一套布局。
  if (Device.kind === "tv") { return "tv"; }
  if (Device.kind === "phone") { return "phone"; }
  if (Device.kind === "tablet") { return "tablet"; }
  var width = window.innerWidth;
  if (width < 600) { return "phone"; }
  return "desktop";
}

export function layoutLabel(value) {
  if (value === "phone") { return t("layoutPhone"); }
  if (value === "tablet") { return t("layoutTablet"); }
  if (value === "desktop") { return t("layoutDesktop"); }
  if (value === "tv") { return t("layoutTv"); }
  return t("layoutAuto");
}

export function applySettings(settings) {
  var root = document.documentElement;
  var prefersDark = matchMedia("(prefers-color-scheme: dark)").matches;
  var resolvedTheme = settings.theme === "auto" ? (prefersDark ? "dark" : "light") : settings.theme;
  root.setAttribute("data-theme", resolvedTheme);
  root.setAttribute("data-theme-setting", settings.theme);

  var scale = clamp(Number(settings.fontScale) || 100, 80, 150);
  root.setAttribute("data-font", String(scale));
  root.style.setProperty("--fs", String(scale / 100));

  var forcedPreview = "";
  if (root.getAttribute("data-preview") === "1") {
    try { forcedPreview = new URLSearchParams(window.location.search).get("layout") || ""; } catch (err) { forcedPreview = ""; }
  }
  var layout = ["phone", "tablet", "desktop", "tv"].indexOf(forcedPreview) >= 0 ? forcedPreview : resolveLayout(settings.layout);
  root.setAttribute("data-layout", layout);
  root.setAttribute("data-layout-setting", settings.layout);

  setLang(settings.lang);

  var themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta && !themeMeta.getAttribute("media")) {
    themeMeta.setAttribute("content", resolvedTheme === "dark" ? "#0b1220" : "#0f766e");
  }
  return { theme: resolvedTheme, layout: layout };
}

export function nowStamp() {
  var d = new Date();
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) + " " +
    pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds());
}
