/* 飞牛浏览器 · 各页面渲染 */
import {
  t, esc, clamp, hostOf, avatarStyle, avatarText, timeAgo, dateGroup,
  formatClock, layoutLabel, Device, SEARCH_ENGINES, isPrivateHostname
} from "./core.js";
import { icon, emptyState, segmented } from "./ui.js";

function currentLayout() {
  return document.documentElement.getAttribute("data-layout") || "desktop";
}

function deviceIcon(kind) {
  if (kind === "phone") { return "phone"; }
  if (kind === "tablet") { return "tablet"; }
  if (kind === "tv") { return "tv"; }
  return "desktop";
}

function avatar(name, url, extraClass) {
  return '<span class="' + (extraClass || "row-avatar") + '" style="' + avatarStyle(hostOf(url) || name) + '">' +
    esc(avatarText(name, url)) + "</span>";
}

function greeting() {
  var hour = new Date().getHours();
  if (hour < 12 && hour >= 5) { return t("greetingMorning"); }
  if (hour < 18) { return t("greetingAfternoon"); }
  return t("greetingEvening");
}

/* ---------------- 首页 ---------------- */
export function home(ctx) {
  var d = Device.snapshot();
  var layout = currentLayout();
  var bookmarks = ctx.bookmarks.slice(0, 12);
  var recent = ctx.history.slice(0, 6);
  var size = d.width + " × " + d.height;
  var sub = t("homeSub", {
    device: d.deviceLabel,
    size: size,
    layout: layoutLabel(layout)
  });

  var tiles = bookmarks.map(function (item) {
    return '<button class="tile" type="button" data-action="open-url" data-url="' + esc(item.url) + '" title="' + esc(item.url) + '">' +
      avatar(item.title, item.url, "tile-avatar") +
      '<span class="tile-body">' +
        '<span class="tile-name">' + esc(item.title) + "</span>" +
        '<span class="tile-host">' + esc(hostOf(item.url)) + "</span>" +
      "</span>" +
    "</button>";
  }).join("");

  var addTile = bookmarks.length ? "" : ('<button class="tile-add" type="button" data-action="add-bookmark">' +
    icon("plus") + "<span>" + esc(t("add")) + "</span></button>");

  var recentHTML = recent.length ? recent.map(function (item) {
    return '<button class="row" type="button" data-action="open-url" data-url="' + esc(item.url) + '">' +
      avatar(item.title, item.url) +
      '<span class="row-main">' +
        '<span class="row-title">' + esc(item.title) + "</span>" +
        '<span class="row-sub">' + esc(item.url) + "</span>" +
      "</span>" +
      '<span class="row-time">' + esc(timeAgo(item.ts)) + "</span>" +
    "</button>";
  }).join("") : emptyState("clock", t("noRecent"), t("noRecentSub"));

  return '' +
    '<section class="hero">' +
      '<span class="hero-kicker">' + icon("shield") + esc(t("homeKicker")) + "</span>" +
      '<h1 class="hero-title">' + esc(greeting()) + "</h1>" +
      '<p class="hero-sub">' + esc(sub) + "</p>" +
      '<form class="hero-search" id="home-search" role="search">' +
        icon("search") +
        '<input type="text" name="q" inputmode="url" enterkeyhint="go" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="' + esc(t("searchPlaceholder")) + '" aria-label="' + esc(t("searchPlaceholder")) + '">' +
        "<button type=\"submit\">" + esc(t("go")) + "</button>" +
      "</form>" +
      '<div class="hero-chips">' +
        '<span class="hero-chip">' + icon(deviceIcon(d.kind)) + "<span>" + esc(d.deviceLabel) + "</span></span>" +
        '<span class="hero-chip">' + icon("grid") + "<span>" + esc(layoutLabel(layout)) + " · " + esc(size) + "</span></span>" +
        '<span class="hero-chip">' + icon("wifi") + "<span>" + esc(d.networkType || t("networkUnknown")) + "</span></span>" +
      "</div>" +
      '<div class="hero-actions">' +
        '<button class="btn btn-primary" type="button" data-action="new-tab">' + icon("plus") + esc(t("newTab")) + "</button>" +
        '<a class="btn btn-ghost" href="#/translate">' + icon("translate") + esc(t("navTranslate")) + "</a>" +
        '<a class="btn btn-ghost" href="#/device">' + icon("device") + esc(t("openDevice")) + "</a>" +
      "</div>" +
    "</section>" +

    '<section class="section">' +
      '<div class="section-head">' +
        '<h2 class="section-title">' + esc(t("quickTitle")) + "</h2>" +
        '<div class="section-head-actions">' +
          '<button class="text-btn" type="button" data-action="add-bookmark">' + icon("plus") + esc(t("add")) + "</button>" +
          '<a class="text-btn" href="#/bookmarks">' + esc(t("viewAll")) + icon("chevron") + "</a>" +
        "</div>" +
      "</div>" +
      '<div class="tiles">' + tiles + addTile + "</div>" +
    "</section>" +

    '<section class="section">' +
      '<div class="section-head">' +
        '<h2 class="section-title">' + esc(t("recentTitle")) + "</h2>" +
        '<div class="section-head-actions"><a class="text-btn" href="#/history">' + esc(t("viewAll")) + icon("chevron") + "</a></div>" +
      "</div>" +
      (recent.length ? '<div class="list-card"><div class="list">' + recentHTML + "</div></div>" : recentHTML) +
    "</section>" +

    '<section class="section">' +
      '<div class="card">' +
        '<div class="section-head" style="margin-bottom:10px">' +
          '<h2 class="section-title">' + esc(t("deviceCardTitle")) + "</h2>" +
          '<a class="text-btn" href="#/device">' + esc(t("details")) + icon("chevron") + "</a>" +
        "</div>" +
        '<div class="facts">' +
          fact(t("deviceKind"), d.deviceLabel, d.os.name + " " + d.os.version) +
          fact(t("viewport"), d.width + " × " + d.height, "DPR " + d.dpr + " · " + d.orientation) +
          fact(t("touch"), d.coarse ? (d.touchPoints + " 点触控") : "鼠标 / 触控板", d.hover ? "支持悬停" : "无悬停") +
          fact(t("safeArea"), safeAreaText(d.safeArea), d.standalone ? "PWA" : "浏览器") +
        "</div>" +
      "</div>" +
    "</section>" +

    '<p class="page-sub" style="margin:22px 4px 0;text-align:center">' + esc(t("privacyNote")) + "</p>";
}

function safeAreaText(sa) {
  if (!sa || (!sa.top && !sa.right && !sa.bottom && !sa.left)) { return t("safeAreaNone"); }
  return "上 " + sa.top + " · 右 " + sa.right + " · 下 " + sa.bottom + " · 左 " + sa.left;
}

function fact(label, value, note, mono) {
  return '<div class="fact">' +
    '<div class="fact-label">' + esc(label) + "</div>" +
    '<div class="fact-value' + (mono ? " mono" : "") + '" title="' + esc(value) + '">' + esc(value || "—") + "</div>" +
    (note ? '<div class="fact-note">' + esc(note) + "</div>" : "") +
  "</div>";
}

/* ---------------- 书签 ---------------- */
export function bookmarks(ctx) {
  var query = String(ctx.state.bmQuery || "").toLowerCase();
  var items = ctx.bookmarks.filter(function (item) {
    if (!query) { return true; }
    return (item.title + " " + item.url).toLowerCase().indexOf(query) >= 0;
  });

  var rows = items.map(function (item) {
    return '<div class="row">' +
      avatar(item.title, item.url) +
      '<span class="row-main">' +
        '<span class="row-title">' + esc(item.title) + "</span>" +
        '<span class="row-sub" title="' + esc(item.url) + '">' + esc(item.url) + "</span>" +
      "</span>" +
      '<span class="row-actions">' +
        '<button class="row-action" type="button" data-action="open-url" data-url="' + esc(item.url) + '" aria-label="' + esc(t("open")) + '" title="' + esc(t("open")) + '">' + icon("arrow-right") + "</button>" +
        '<button class="row-action" type="button" data-action="edit-bookmark" data-id="' + esc(item.id) + '" aria-label="' + esc(t("edit")) + '" title="' + esc(t("edit")) + '">' + icon("edit") + "</button>" +
        '<button class="row-action danger" type="button" data-action="delete-bookmark" data-id="' + esc(item.id) + '" aria-label="' + esc(t("delete")) + '" title="' + esc(t("delete")) + '">' + icon("trash") + "</button>" +
      "</span>" +
    "</div>";
  }).join("");

  var body = items.length ? '<div class="list-card"><div class="list">' + rows + "</div></div>" :
    emptyState("star", t("emptyBookmarks"), t("emptyBookmarksSub"),
      '<button class="btn btn-primary btn-sm" type="button" data-action="add-bookmark">' + icon("plus") + esc(t("addBookmark")) + "</button>");

  return '' +
    '<div class="page-head">' +
      "<div>" +
        '<h1 class="page-title">' + esc(t("bookmarksTitle")) + "</h1>" +
        '<p class="page-sub">' + esc(t("bookmarksSub")) + "</p>" +
      "</div>" +
      '<div class="page-actions">' +
        '<button class="btn btn-primary" type="button" data-action="add-bookmark">' + icon("plus") + esc(t("addBookmark")) + "</button>" +
        '<button class="btn btn-ghost" type="button" data-action="export-data">' + icon("download") + esc(t("exportData")) + "</button>" +
        '<button class="btn btn-ghost" type="button" data-action="import-data">' + icon("upload") + esc(t("importData")) + "</button>" +
      "</div>" +
    "</div>" +
    '<div class="toolbar">' +
      '<input class="input" id="bm-search" type="search" autocomplete="off" placeholder="' + esc(t("searchBookmarks")) + '" aria-label="' + esc(t("searchBookmarks")) + '" value="' + esc(ctx.state.bmQuery || "") + '">' +
      '<span class="badge">' + items.length + "</span>" +
    "</div>" +
    body;
}

/* ---------------- 历史 ---------------- */
export function history(ctx) {
  var query = String(ctx.state.histQuery || "").toLowerCase();
  var items = ctx.history.filter(function (item) {
    if (!query) { return true; }
    return (item.title + " " + item.url).toLowerCase().indexOf(query) >= 0;
  });

  var groups = [];
  var map = {};
  items.forEach(function (item) {
    var label = dateGroup(item.ts);
    if (!map[label]) {
      map[label] = [];
      groups.push({ label: label, items: map[label] });
    }
    map[label].push(item);
  });

  var body = items.length ? groups.map(function (group) {
    var rows = group.items.map(function (item) {
      return '<div class="row">' +
        avatar(item.title, item.url) +
        '<span class="row-main">' +
          '<span class="row-title">' + esc(item.title) + "</span>" +
          '<span class="row-sub" title="' + esc(item.url) + '">' + esc(item.url) + "</span>" +
        "</span>" +
        '<span class="row-time">' + esc(formatClock(item.ts)) + "</span>" +
        '<span class="row-actions">' +
          '<button class="row-action" type="button" data-action="open-url" data-url="' + esc(item.url) + '" aria-label="' + esc(t("open")) + '">' + icon("arrow-right") + "</button>" +
          '<button class="row-action danger" type="button" data-action="delete-history" data-id="' + esc(item.id) + '" aria-label="' + esc(t("delete")) + '">' + icon("trash") + "</button>" +
        "</span>" +
      "</div>";
    }).join("");
    return '<section class="section" style="margin-top:16px">' +
      '<div class="section-head"><h2 class="section-title">' + esc(group.label) + "</h2>" +
      '<span class="badge">' + group.items.length + "</span></div>" +
      '<div class="list-card"><div class="list">' + rows + "</div></div>" +
    "</section>";
  }).join("") : emptyState("clock", t("emptyHistory"), t("emptyHistorySub"));

  return '' +
    '<div class="page-head">' +
      "<div>" +
        '<h1 class="page-title">' + esc(t("historyTitle")) + "</h1>" +
        '<p class="page-sub">' + esc(t("historySub")) + "</p>" +
      "</div>" +
      '<div class="page-actions">' +
        '<button class="btn btn-ghost" type="button" data-action="clear-history"' + (ctx.history.length ? "" : " disabled") + ">" + icon("trash") + esc(t("clearHistory")) + "</button>" +
      "</div>" +
    "</div>" +
    '<div class="toolbar">' +
      '<input class="input" id="hist-search" type="search" autocomplete="off" placeholder="' + esc(t("searchHistory")) + '" aria-label="' + esc(t("searchHistory")) + '" value="' + esc(ctx.state.histQuery || "") + '">' +
      '<span class="badge">' + items.length + "</span>" +
    "</div>" +
    body;
}

/* ---------------- 终端 ---------------- */
export function device(ctx) {
  var d = Device.snapshot();
  var layout = currentLayout();
  var layoutSetting = document.documentElement.getAttribute("data-layout-setting") || "auto";
  var overflow = document.getElementById("main").scrollWidth - document.getElementById("main").clientWidth;
  var fontParts = String(d.fontFamily || "").split(",").map(function (item) { return item.trim(); });
  var fontStack = fontParts.slice(0, 3).join(", ");
  if (fontParts.length > 3) { fontStack += " …"; }
  var fontCount = fontParts.filter(function (item) { return item; }).length;

  var self = ctx.state.selftest;
  var summary = "";
  if (self && self.results) {
    summary = '<div class="summary-grid">' +
      summaryItem(self.pass, t("passCount"), "ok") +
      summaryItem(self.warn, t("warnCount"), "warn") +
      summaryItem(self.fail, t("failCount"), "bad") +
      summaryItem(self.info || 0, t("checkInfo"), "info") +
    "</div>";
  }

  var cjkPill = d.cjk === true ? '<span class="pill pill-ok"><span class="dot"></span>' + esc(t("supported")) + "</span>" :
    (d.cjk === false ? '<span class="pill pill-bad"><span class="dot"></span>' + esc(t("unsupported")) + "</span>" :
      '<span class="pill"><span class="dot"></span>' + esc(t("unknown")) + "</span>");
  var emojiPill = d.emoji === true ? '<span class="pill pill-ok"><span class="dot"></span>' + esc(t("supported")) + "</span>" :
    (d.emoji === false ? '<span class="pill pill-warn"><span class="dot"></span>' + esc(t("unsupported")) + "</span>" :
      '<span class="pill"><span class="dot"></span>' + esc(t("unknown")) + "</span>");
  var overflowPill = overflow > 1 ? '<span class="pill pill-bad"><span class="dot"></span>' + overflow + " px</span>" :
    '<span class="pill pill-ok"><span class="dot"></span>0 px</span>';

  return '' +
    '<div class="page-head">' +
      "<div>" +
        '<h1 class="page-title">' + esc(t("deviceTitle")) + "</h1>" +
        '<p class="page-sub">' + esc(t("deviceSub")) + "</p>" +
      "</div>" +
      '<div class="page-actions">' +
        '<button class="btn btn-primary" type="button" data-action="run-selftest">' + icon("shield") + esc(t("runSelftest")) + "</button>" +
        '<a class="btn btn-ghost" href="#/settings">' + icon("settings") + esc(t("navSettings")) + "</a>" +
      "</div>" +
    "</div>" +

    '<section class="card">' +
      '<div class="section-head" style="margin-bottom:12px">' +
        '<h2 class="section-title">' + esc(t("identify")) + "</h2>" +
        '<span class="badge badge-brand"><span class="dot"></span>' + esc(d.kindLabel) + "</span>" +
      "</div>" +
      '<div class="facts">' +
        fact(t("deviceKind"), d.deviceLabel, d.model || "") +
        fact(t("operatingSystem"), d.os.name, d.os.version ? "v" + d.os.version : "") +
        fact(t("browserName"), d.browser.name, d.browser.version ? "v" + d.browser.version : "") +
        fact(t("engine"), d.engine, "") +
        fact(t("screenSize"), d.screenWidth + " × " + d.screenHeight, d.colorDepth + " bit") +
        fact(t("viewport"), d.width + " × " + d.height, d.orientation === "portrait" ? "竖屏" : "横屏") +
        fact(t("dpr"), String(d.dpr), "visualViewport " + (Math.round(d.scale * 100) / 100)) +
        fact(t("touch"), d.coarse ? d.touchPoints + " 点触控" : "鼠标 / 触控板", d.hover ? "悬停可用" : "无悬停") +
        fact(t("network"), d.networkType || t("networkUnknown"), d.downlink ? d.downlink + " Mb/s · " + d.rtt + " ms" : "") +
        fact(t("language"), d.language || "—", d.languages || "") +
        fact(t("timezone"), d.timezone || "—", "") +
        fact(t("themeLabel"), d.theme === "dark" ? t("themeDark") : t("themeLight"), d.standalone ? "独立窗口" : "浏览器标签") +
        fact(t("safeArea"), safeAreaText(d.safeArea), "") +
        fact(t("cores"), d.cores ? d.cores + " 线程" : "—", d.memory ? d.memory + " GB 内存" : "") +
      "</div>" +
    "</section>" +

    '<section class="card" style="margin-top:16px">' +
      '<div class="section-head" style="margin-bottom:12px">' +
        '<h2 class="section-title">' + esc(t("layoutStatus")) + "</h2>" +
        '<span class="badge">' + esc(t("layoutAuto")) + " · " + esc(layoutSetting) + "</span>" +
      "</div>" +
      '<div class="facts">' +
        fact(t("layoutLabel"), layoutLabel(layout), layoutSetting === "auto" ? t("layoutAuto") : layoutSetting) +
        fact(t("overflowCheck"), String(overflow) + " px", overflow > 1 ? t("hasOverflow", { w: overflow }) : t("noOverflow"), true) +
        fact(t("glyphCheck"), d.cjk === false ? t("unsupported") : t("supported"), t("cjkOk"), false) +
        fact(t("emojiCheck"), d.emoji === false ? t("unsupported") : t("supported"), t("emojiOk"), false) +
        fact(t("fontFamily"), fontStack, "完整字体链 " + fontCount + " 项", true) +
      "</div>" +
      '<div class="status-row" style="margin-top:12px">' + cjkPill + emojiPill + overflowPill +
        '<span class="pill"><span class="dot"></span>' + esc(d.charset) + "</span>" +
      "</div>" +
    "</section>" +

    '<section class="card" style="margin-top:16px">' +
      '<div class="section-head" style="margin-bottom:12px">' +
        '<h2 class="section-title">' + esc(t("previewTitle")) + "</h2>" +
        '<span class="badge">' + esc(t("previewSub")) + "</span>" +
      "</div>" +
      (ctx.state.previewLoaded ? previewFrames() :
        '<div class="empty" style="padding:28px 18px">' +
          '<span class="empty-icon">' + icon("grid") + "</span>" +
          '<p class="empty-title">' + esc(t("previewSub")) + "</p>" +
          '<button class="btn btn-primary btn-sm" type="button" data-action="load-preview">' + icon("grid") + esc(t("previewLoad")) + "</button>" +
        "</div>") +
      '<p class="page-sub" style="margin-top:10px">' + esc(t("previewNote")) + "</p>" +
    "</section>" +

    '<section class="card" style="margin-top:16px">' +
      '<div class="section-head" style="margin-bottom:12px">' +
        '<h2 class="section-title">' + esc(t("selftestTitle")) + "</h2>" +
        '<button class="btn btn-ghost btn-sm" type="button" data-action="run-selftest">' + icon("refresh") + esc(t("selftestRerun")) + "</button>" +
      "</div>" +
      summary +
      (self && self.results ? self.results.slice(0, 6).map(checkRow).join("") :
        '<p class="page-sub">' + esc(t("selftestRunHint")) + "</p>") +
      '<div style="margin-top:12px"><a class="text-btn" href="#/selftest">' + esc(t("details")) + icon("chevron") + "</a></div>" +
    "</section>";
}

function previewFrames() {
  var frames = [
    { id: "phone", label: t("previewPhone"), w: 390, h: 844 },
    { id: "tablet", label: t("previewTablet"), w: 834, h: 1112 },
    { id: "desktop", label: t("previewDesktop"), w: 1440, h: 900 }
  ];
  return '<div class="preview-grid">' + frames.map(function (item) {
    return '<div class="preview-item" data-preview-item="' + item.id + '">' +
      '<div class="preview-label"><span>' + esc(item.label) + "</span>" +
        '<a class="text-btn" href="?preview=1&layout=' + item.id + '#/home" target="_blank" rel="noopener">' + esc(t("openInNew")) + "</a>" +
      "</div>" +
      '<div class="preview-shell">' +
        '<iframe src="?preview=1&layout=' + item.id + '#/home" title="' + esc(item.label) + '" loading="lazy" data-w="' + item.w + '" data-h="' + item.h + '"></iframe>' +
      "</div>" +
    "</div>";
  }).join("") + "</div>";
}

export function mountPreview() {
  var shells = document.querySelectorAll(".preview-shell");
  Array.prototype.forEach.call(shells, function (shell) {
    var frame = shell.querySelector("iframe");
    if (!frame) { return; }
    var w = Number(frame.getAttribute("data-w")) || 390;
    var h = Number(frame.getAttribute("data-h")) || 844;
    var rect = shell.getBoundingClientRect();
    var scale = rect.width / w;
    frame.style.width = w + "px";
    frame.style.height = h + "px";
    frame.style.transform = "scale(" + scale + ")";
  });
}

/* ---------------- 设置 ---------------- */
export function settings(ctx) {
  var s = ctx.settings;
  var privateHost = isPrivateHostname(location.hostname);
  var secure = location.protocol === "https:";
  var embedded = window.top !== window;
  var currentUrl = location.origin + location.pathname + location.search;
  var networkHint = privateHost ? t("networkLanHint") : t("networkWanHint");
  if (secure) { networkHint = t("networkHttpsHint") + " " + networkHint; }
  return '' +
    '<div class="page-head">' +
      "<div>" +
        '<h1 class="page-title">' + esc(t("settingsTitle")) + "</h1>" +
        '<p class="page-sub">' + esc(t("settingsSub")) + "</p>" +
      "</div>" +
    "</div>" +

    '<section class="settings-card">' +
      '<div class="settings-head">' + esc(t("appearance")) + "</div>" +
      settingRow(t("themeLabel2"), t("themeAuto") + " / " + t("themeLight") + " / " + t("themeDark"),
        segmented("theme", [
          { label: t("themeAuto"), value: "auto" },
          { label: t("themeLight"), value: "light" },
          { label: t("themeDark"), value: "dark" }
        ], s.theme)) +
      settingRow(t("fontSize"), "100% / 112% / 125%",
        segmented("font", [
          { label: "100%", value: "100" },
          { label: "112%", value: "112" },
          { label: "125%", value: "125" }
        ], String(s.fontScale))) +
      settingRow(t("languageLabel"), "简体中文 / English",
        '<select class="input" data-setting="lang">' +
          '<option value="zh-CN"' + (s.lang === "zh-CN" ? " selected" : "") + ">简体中文</option>" +
          '<option value="en-US"' + (s.lang === "en-US" ? " selected" : "") + ">English</option>" +
        "</select>") +
      settingRow(t("layoutLabel"), t("layoutHint"),
        '<select class="input" data-setting="layout">' +
          '<option value="auto"' + (s.layout === "auto" ? " selected" : "") + ">" + esc(t("layoutAuto")) + "</option>" +
          '<option value="phone"' + (s.layout === "phone" ? " selected" : "") + ">" + esc(t("layoutPhone")) + "</option>" +
          '<option value="tablet"' + (s.layout === "tablet" ? " selected" : "") + ">" + esc(t("layoutTablet")) + "</option>" +
          '<option value="desktop"' + (s.layout === "desktop" ? " selected" : "") + ">" + esc(t("layoutDesktop")) + "</option>" +
          '<option value="tv"' + (s.layout === "tv" ? " selected" : "") + ">" + esc(t("layoutTv")) + "</option>" +
        "</select>") +
    "</section>" +

    '<section class="settings-card">' +
      '<div class="settings-head">' + esc(t("browserSection")) + "</div>" +
      settingRow(t("searchEngine"), "地址栏输入关键词时使用",
        '<select class="input" data-setting="search">' +
          Object.keys(SEARCH_ENGINES).map(function (key) {
            return '<option value="' + key + '"' + (s.search === key ? " selected" : "") + ">" + esc(SEARCH_ENGINES[key].label) + "</option>";
          }).join("") +
        "</select>") +
      settingRow(t("openMode"), t("openModeHint"),
        segmented("open", [
          { label: t("openEmbed"), value: "embed" },
          { label: t("openTab"), value: "tab" }
        ], s.openMode)) +
      settingRow(t("viewerScale"), t("scaleHint"),
        segmented("viewerScale", [
          { label: t("scaleFit"), value: "fit" },
          { label: t("scaleDesktop"), value: "desktop" }
        ], s.viewerScale || "fit")) +
      settingRow(t("recentTitle"), "在首页显示最近访问记录",
        '<button class="switch" type="button" role="switch" aria-checked="' + (s.showRecent ? "true" : "false") + '" data-action="toggle-recent" aria-label="' + esc(t("recentTitle")) + '"></button>') +
    "</section>" +

    '<section class="settings-card">' +
      '<div class="settings-head">' + esc(t("networkSection")) + "</div>" +
      settingRow(t("networkCurrent"), "",
        '<span class="network-url">' + esc(currentUrl) + "</span>") +
      settingRow(t("networkProtocol"), "",
        '<span class="badge">' + (secure ? "HTTPS" : "HTTP") + "</span>") +
      settingRow(t("networkLocation"), "",
        '<span class="badge">' + esc(privateHost ? t("networkLan") : t("networkWan")) + "</span>") +
      settingRow(t("networkMode"), "",
        '<span class="badge">' + esc(embedded ? t("networkEmbedded") : t("networkStandalone")) + "</span>") +
      '<div class="setting" style="display:block">' +
        '<p class="setting-sub">' + esc(networkHint) + "</p>" +
        '<p class="setting-sub">' + esc(t("remoteChromeHint")) + "</p>" +
        '<div class="page-actions">' +
          '<button class="btn btn-ghost btn-sm" type="button" data-action="copy-current-url">' + icon("copy") + esc(t("networkCopy")) + "</button>" +
          '<button class="btn btn-ghost btn-sm" type="button" data-action="remote-chrome">' + icon("external") + esc(t("remoteChrome")) + "</button>" +
        "</div>" +
      "</div>" +
    "</section>" +

    '<section class="settings-card">' +
      '<div class="settings-head">' + esc(t("dataSection")) + "</div>" +
      settingRow(t("exportJson"), "书签、历史与设置导出为 JSON 文件",
        '<button class="btn btn-ghost btn-sm" type="button" data-action="export-data">' + icon("download") + esc(t("exportData")) + "</button>") +
      settingRow(t("importJson"), "",
        '<button class="btn btn-ghost btn-sm" type="button" data-action="import-data">' + icon("upload") + esc(t("importData")) + "</button>") +
      settingRow(t("resetData"), "", '<button class="btn btn-danger btn-sm" type="button" data-action="reset-data">' + icon("trash") + esc(t("resetData")) + "</button>") +
    "</section>" +

    '<section class="settings-card">' +
      '<div class="settings-head">' + esc(t("aboutSection")) + "</div>" +
      settingRow(t("version"), "fn-browser " + (ctx.version || "1.0.0"), '<span class="badge">' + esc(ctx.build || "") + "</span>") +
      settingRow(t("serverStatus"), "", '<button class="btn btn-ghost btn-sm" type="button" data-action="check-server">' + icon("refresh") + esc(t("checkNow")) + "</button>") +
      settingRow(t("deviceInfo"), "", '<a class="btn btn-ghost btn-sm" href="#/device">' + icon("device") + esc(t("details")) + "</a>") +
      '<div class="setting" style="display:block">' +
        '<p class="setting-sub" style="margin:0">' + esc(t("privacyText")) + "</p>" +
      "</div>" +
    "</section>" +

    '<input type="file" id="import-file" accept="application/json,.json" hidden>';
}

function settingRow(title, sub, control) {
  return '<div class="setting">' +
    '<div class="setting-text">' +
      '<div class="setting-title">' + esc(title) + "</div>" +
      (sub ? '<div class="setting-sub">' + esc(sub) + "</div>" : "") +
    "</div>" +
    '<div class="setting-control">' + control + "</div>" +
  "</div>";
}

/* ---------------- 自检页 ---------------- */
export function selftest(ctx) {
  var state = ctx.state.selftest;
  var body;
  if (!state || !state.results) {
    body = emptyState("shield", t("selftestTitle"), t("selftestSub"),
      '<button class="btn btn-primary" type="button" data-action="run-selftest">' + icon("shield") + esc(t("selftestRun")) + "</button>");
  } else {
    body = '<div class="summary-grid">' +
        summaryItem(state.pass, t("passCount"), "ok") +
        summaryItem(state.warn, t("warnCount"), "warn") +
        summaryItem(state.fail, t("failCount"), "bad") +
        summaryItem(state.info || 0, t("checkInfo"), "info") +
      "</div>" +
      '<div class="result-meta">' +
        '<span class="badge">' + esc(t("runAt", { time: state.time })) + "</span>" +
        '<span class="badge">' + esc(state.viewport) + "</span>" +
        '<button class="text-btn" type="button" data-action="copy-report">' + icon("copy") + esc(t("copyReport")) + "</button>" +
        '<button class="text-btn" type="button" data-action="run-selftest">' + icon("refresh") + esc(t("selftestRerun")) + "</button>" +
      "</div>" +
      '<div class="check-list">' + state.results.map(checkRow).join("") + "</div>";
  }
  return '' +
    '<div class="page-head">' +
      "<div>" +
        '<h1 class="page-title">' + esc(t("selftestTitle")) + "</h1>" +
        '<p class="page-sub">' + esc(t("selftestSub")) + "</p>" +
      "</div>" +
      '<div class="page-actions">' +
        '<button class="btn btn-primary" type="button" data-action="run-selftest">' + icon("shield") + esc(t("selftestRun")) + "</button>" +
      "</div>" +
    "</div>" +
    body;
}

function checkRow(item) {
  var cls = item.status === "pass" ? "check-pass" : (item.status === "fail" ? "check-fail" : (item.status === "warn" ? "check-warn" : "check-info"));
  var iconName = item.status === "pass" ? "check" : (item.status === "fail" ? "alert" : "info");
  return '<div class="check ' + cls + '">' +
    '<span class="check-icon">' + icon(iconName) + "</span>" +
    '<span class="check-body">' +
      '<span class="check-title">' + esc(item.name) +
        '<span class="badge">' + esc(statusLabel(item.status)) + "</span></span>" +
      '<span class="check-detail">' + esc(item.detail || "") + "</span>" +
    "</span>" +
  "</div>";
}

function statusLabel(status) {
  if (status === "pass") { return t("checkPass"); }
  if (status === "fail") { return t("checkFailOne"); }
  if (status === "warn") { return t("checkWarnOne"); }
  return t("checkInfo");
}

function summaryItem(value, label, kind) {
  return '<div class="summary-item">' +
    '<div class="summary-num ' + kind + '">' + value + "</div>" +
    '<div class="summary-label">' + esc(label) + "</div>" +
  "</div>";
}

/* ---------------- 标签条 / 侧栏 ---------------- */
export function tabs(ctx) {
  var html = ctx.tabs.map(function (tab) {
    var active = tab.id === ctx.activeTabId;
    var title = tab.title || t("newTabPage");
    return '<div class="tab" role="tab" tabindex="0" aria-selected="' + (active ? "true" : "false") + '" data-active="' + (active ? "1" : "0") + '" data-action="activate-tab" data-id="' + esc(tab.id) + '" title="' + esc(title) + '">' +
      '<span class="tab-favicon" style="' + avatarStyle(hostOf(tab.url) || tab.id) + '">' + esc(avatarText(tab.title, tab.url)) + "</span>" +
      '<span class="tab-title">' + esc(title) + "</span>" +
      '<button class="tab-close" type="button" data-action="close-tab" data-id="' + esc(tab.id) + '" aria-label="' + esc(t("closeTab")) + '">' + icon("close") + "</button>" +
    "</div>";
  }).join("");
  return html +
    '<button class="tab-add" type="button" data-action="new-tab" aria-label="' + esc(t("newTab")) + '">' + icon("plus") + "</button>";
}

export function sidebarDevice(ctx) {
  var d = Device.snapshot();
  return icon(deviceIcon(d.kind)) + "<span>" + esc(d.deviceLabel) + " · " + esc(d.width + "×" + d.height) + " · " + esc(layoutLabel(currentLayout())) + "</span>";
}
