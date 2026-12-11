/* 飞牛浏览器 · 应用入口：路由、标签、书签、历史、设置与交互 */
import {
  KEYS, t, esc, uid, qs, qsa, hostOf, resolveInput, normalizeUrl, resolveLayout,
  applySettings, Device, writeJSON, readJSON, loadSettings, loadBookmarks, loadHistory,
  loadFlags, saveFlags, DEFAULT_SETTINGS, isPrivateHostname
} from "./core.js";
import {
  applyI18n, toast, openDialog, confirmDialog, bookmarkDialog, sheetMenu,
  copyText, icon, emptyState
} from "./ui.js";
import * as Views from "./views.js";
import { renderTranslate, translateText, pageTranslateUrl, detectLang } from "./translate.js";
import { renderRemote, startRemote, stopRemote } from "./remote.js";
import { runSelftest, reportText } from "./selftest.js";

var APP_VERSION = "1.0.0"
var BUILD = "2026-12-11";
var TAB_LIMIT = 12;
var currentRoute = "home";
var frameBound = false;
var loadingTimer = 0;

var state = {
  settings: loadSettings(),
  bookmarks: loadBookmarks(),
  history: loadHistory(),
  tabs: [],
  activeTabId: "",
  bmQuery: "",
  histQuery: "",
  selftest: null,
  previewLoaded: false,
  translate: {
    source: "",
    result: "",
    srcLang: "auto",
    tgtLang: "zh-CN",
    status: "",
    error: "",
    detected: "",
    url: ""
  },
  flags: loadFlags()
};

/* ---------------- 初始数据 ---------------- */
function makeTab(url) {
  return {
    id: uid("tab"),
    url: url || "",
    title: url ? titleOf(url) : t("newTabPage"),
    history: url ? [url] : [],
    index: url ? 0 : -1
  };
}

function titleOf(url) {
  var host = hostOf(url);
  return host || t("untitled");
}

function activeTab() {
  for (var i = 0; i < state.tabs.length; i++) {
    if (state.tabs[i].id === state.activeTabId) { return state.tabs[i]; }
  }
  return state.tabs[0] || null;
}

function persistTabs() {
  try {
    var payload = {
      active: state.activeTabId,
      tabs: state.tabs.map(function (tab) {
        return { id: tab.id, url: tab.url, title: tab.title, history: tab.history, index: tab.index };
      })
    };
    sessionStorage.setItem(KEYS.tabs, JSON.stringify(payload));
  } catch (err) { /* 忽略容量或隐私模式错误 */ }
}

function restoreTabs() {
  var saved = null;
  try {
    var raw = sessionStorage.getItem(KEYS.tabs);
    if (raw) { saved = JSON.parse(raw); }
  } catch (err) { saved = null; }
  if (saved && Array.isArray(saved.tabs) && saved.tabs.length) {
    state.tabs = saved.tabs.filter(function (tab) {
      return tab && typeof tab.url === "string";
    }).slice(0, TAB_LIMIT).map(function (tab) {
      return {
        id: tab.id || uid("tab"),
        url: tab.url || "",
        title: tab.title || titleOf(tab.url),
        history: Array.isArray(tab.history) ? tab.history : (tab.url ? [tab.url] : []),
        index: typeof tab.index === "number" ? tab.index : (tab.url ? 0 : -1)
      };
    });
  }
  if (!state.tabs.length) { state.tabs.push(makeTab("")); }
  state.activeTabId = saved && saved.active && state.tabs.some(function (tab) { return tab.id === saved.active; }) ?
    saved.active : state.tabs[0].id;
}

/* ---------------- 历史 / 书签 ---------------- */
function addHistory(url, title) {
  if (!url) { return; }
  var existing = -1;
  for (var i = 0; i < state.history.length; i++) {
    if (state.history[i].url === url) { existing = i; break; }
  }
  if (existing >= 0) { state.history.splice(existing, 1); }
  state.history.unshift({ id: uid("his"), url: url, title: title || titleOf(url), ts: Date.now() });
  if (state.history.length > 400) { state.history.length = 400; }
  writeJSON(KEYS.history, state.history);
}

function persistBookmarks() {
  writeJSON(KEYS.bookmarks, state.bookmarks);
}

function findBookmark(url) {
  for (var i = 0; i < state.bookmarks.length; i++) {
    if (state.bookmarks[i].url === url) { return state.bookmarks[i]; }
  }
  return null;
}

/* ---------------- 路由 ---------------- */
function parseRoute() {
  var raw = String(location.hash || "").replace(/^#\/?/, "");
  var name = raw.split("?")[0] || "home";
  if (["home", "bookmarks", "history", "translate", "remote", "device", "settings", "selftest", "viewer"].indexOf(name) < 0) {
    name = "home";
  }
  return name;
}

function route() {
  var name = parseRoute();
  currentRoute = name;
  showView(name);
}

function showView(name) {
  qsa(".view").forEach(function (view) {
    view.hidden = view.getAttribute("data-view") !== name;
  });
  document.body.setAttribute("data-view", name);
  updateNav(name);
  var main = qs("#main");
  if (main) { main.scrollTop = 0; }

  if (name === "translate") {
    var translateTab = activeTab();
    state.translate.url = translateTab && translateTab.url ? translateTab.url : "";
  }
  if (name === "viewer") {
    renderViewer();
    updateOmnibox(true);
    document.title = (activeTab() && activeTab().title ? activeTab().title + " · " : "") + t("appName");
  } else {
    renderContent(name);
    updateOmnibox(false);
    document.title = t("appName") + " · " + pageTitle(name);
  }
}

function pageTitle(name) {
  var map = {
    home: t("navHome"),
    bookmarks: t("bookmarksTitle"),
    history: t("historyTitle"),
    translate: t("translateTitle"),
    remote: t("remoteTitle"),
    device: t("deviceTitle"),
    settings: t("settingsTitle"),
    selftest: t("selftestTitle"),
    viewer: t("newTabPage")
  };
  return map[name] || t("appName");
}

function updateNav(name) {
  qsa("[data-nav]").forEach(function (node) {
    if (node.getAttribute("data-nav") === name) {
      node.setAttribute("aria-current", "page");
    } else {
      node.removeAttribute("aria-current");
    }
  });
}

function updateOmnibox(isViewer) {
  var input = qs("#omnibox");
  if (!input) { return; }
  var tab = activeTab();
  input.value = isViewer && tab ? tab.url : "";
}

/* ---------------- 渲染 ---------------- */
function ctx() {
  return {
    state: state,
    settings: state.settings,
    bookmarks: state.bookmarks,
    history: state.history,
    tabs: state.tabs,
    activeTabId: state.activeTabId,
    activeUrl: (function () {
      var tab = activeTab();
      return tab && tab.url ? tab.url : "";
    })(),
    version: APP_VERSION,
    build: BUILD
  };
}

function renderContent(name) {
  var host = qs("#view-" + name);
  if (!host) { return; }
  var html = "";
  if (name === "home") { html = Views.home(ctx()); }
  else if (name === "bookmarks") { html = Views.bookmarks(ctx()); }
  else if (name === "history") { html = Views.history(ctx()); }
  else if (name === "translate") {
    if (!state.translate.url) {
      var active = activeTab();
      state.translate.url = active && active.url ? active.url : "";
    }
    html = renderTranslate(ctx());
  }
  else if (name === "remote") { html = renderRemote(ctx()); }
  else if (name === "device") { html = Views.device(ctx()); }
  else if (name === "settings") { html = Views.settings(ctx()); }
  else if (name === "selftest") { html = Views.selftest(ctx()); }
  host.innerHTML = html;
  applyI18n(host);
  if (name === "device" && state.previewLoaded) {
    requestAnimationFrame(function () { Views.mountPreview(); });
  }
  if (name === "remote") {
    startRemote();
  } else {
    stopRemote();
  }
}

function renderTabs() {
  var strip = qs("#tabstrip");
  if (strip) {
    strip.innerHTML = Views.tabs(ctx());
  }
  var counter = qs("#tab-count");
  if (counter) {
    counter.textContent = String(state.tabs.length);
    counter.hidden = state.tabs.length < 2;
  }
  updateSidebarDevice();
}

function updateSidebarDevice() {
  var chip = qs("#sidebar-device");
  if (chip) { chip.innerHTML = Views.sidebarDevice(ctx()); }
}

function renderViewer() {
  var tab = activeTab();
  var frame = qs("#viewer-frame");
  var empty = qs("#viewer-empty");
  var loading = qs("#viewer-loading");
  var hint = qs("#viewer-hint");
  if (!frame || !empty) { return; }

  var back = qs('[data-action="nav-back"]');
  var forward = qs('[data-action="nav-forward"]');
  if (back) { back.disabled = !tab || tab.index <= 0; }
  if (forward) { forward.disabled = !tab || tab.index >= tab.history.length - 1; }

  if (!tab || !tab.url) {
    frame.hidden = true;
    frame.removeAttribute("src");
    empty.hidden = false;
    empty.innerHTML =
      '<span class="empty-icon">' + icon("globe") + "</span>" +
      '<p class="empty-title">' + esc(t("emptyViewerTitle")) + "</p>" +
      '<p class="empty-sub">' + esc(t("emptyViewerSub")) + "</p>" +
      '<a class="btn btn-primary btn-sm" href="#/home">' + icon("home") + esc(t("goHome")) + "</a>";
    if (loading) { loading.hidden = true; }
    if (hint) { hint.hidden = true; }
    applyScaleMode();
    updateViewerNotice();
    updateStarState();
    return;
  }

  frame.hidden = false;
  empty.hidden = true;
  if (hint) {
    hint.hidden = state.flags.viewerHintDismissed === true;
  }
  if (frame.getAttribute("src") !== tab.url) {
    frame.setAttribute("src", tab.url);
    showLoading();
  }
  applyScaleMode();
  updateViewerNotice();
  updateStarState();
}

function updateStarState() {
  var btn = qs("#star-btn");
  if (!btn) { return; }
  var tab = activeTab();
  var has = !!(tab && tab.url && findBookmark(tab.url));
  btn.setAttribute("aria-pressed", has ? "true" : "false");
  var label = has ? t("bookmarked") : t("bookmarkCurrent");
  btn.setAttribute("aria-label", label);
  btn.setAttribute("title", label);
}

function isNasLikeHost(host) {
  if (!host) { return false; }
  if (/\.fnos\.net$/i.test(host)) { return true; }
  if (/\.local$/i.test(host)) { return true; }
  if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) { return true; }
  return host === "localhost" || /^127\./.test(host);
}

function updateViewerNotice() {
  var notice = qs("#viewer-notice");
  var text = qs("#viewer-notice-text");
  if (!notice || !text) { return; }
  var tab = activeTab();
  var host = "";
  if (tab && tab.url) {
    try { host = new URL(tab.url).hostname; } catch (err) { host = ""; }
  }
  var appHost = window.location.hostname;
  var dismissed = state.flags.crossSiteDismissed || {};
  var cross = host && appHost && host !== appHost && isNasLikeHost(host) && dismissed[host] !== true;
  if (cross) {
    text.textContent = t("crossSiteNotice", { host: host });
    notice.hidden = false;
  } else {
    notice.hidden = true;
  }
  var hint = qs("#viewer-hint");
  if (hint) {
    hint.hidden = state.flags.viewerHintDismissed === true || !notice.hidden;
  }
  return cross;
}

function dismissNotice() {
  var tab = activeTab();
  if (!tab || !tab.url) { return; }
  var host = "";
  try { host = new URL(tab.url).hostname; } catch (err) { host = ""; }
  if (!host) { return; }
  state.flags.crossSiteDismissed = state.flags.crossSiteDismissed || {};
  state.flags.crossSiteDismissed[host] = true;
  saveFlags(state.flags);
  updateViewerNotice();
}

function applyScaleMode() {
  var stage = qs(".viewer-stage");
  var frame = qs("#viewer-frame");
  if (!stage || !frame) { return; }
  var mode = state.settings.viewerScale === "desktop" ? "desktop" : "fit";
  frame.style.transform = "none";
  frame.style.transformOrigin = "top left";
  frame.style.width = "100%";
  frame.style.height = "100%";
  stage.removeAttribute("data-scale");
  var toggle = qs('[data-action="toggle-desktop-scale"]');
  if (toggle) { toggle.setAttribute("aria-pressed", mode === "desktop" ? "true" : "false"); }

  var tab = activeTab();
  if (mode !== "desktop" || !tab || !tab.url || currentRoute !== "viewer") { return; }
  var width = 1280;
  var scale = stage.clientWidth / width;
  if (!(scale > 0.05)) { return; }
  frame.style.width = width + "px";
  frame.style.height = (stage.clientHeight / scale) + "px";
  frame.style.transform = "scale(" + scale + ")";
  stage.setAttribute("data-scale", "desktop");
}

function toggleDesktopScale() {
  var next = state.settings.viewerScale === "desktop" ? "fit" : "desktop";
  state.settings.viewerScale = next;
  writeJSON(KEYS.settings, state.settings);
  applyScaleMode();
  toast(t(next === "desktop" ? "scaleOn" : "scaleOff"));
}

function showOpenLinkDialog(url, titleText) {
  openDialog({
    title: titleText || t("openExternal"),
    body: '<p class="page-sub">' + esc(t("translatePopupBlocked")) + "</p>" +
      '<p><a class="btn btn-primary" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer" data-close>' +
        icon("external") + esc(t("openLink")) + "</a></p>"
  });
}

function openTranslatePage(engine) {
  var input = qs("#translate-url");
  var raw = input ? input.value : (state.translate.url || "");
  var url = normalizeUrl(raw);
  if (!url) {
    toast(t("invalidUrl"), "warn");
    return;
  }
  state.translate.url = url;
  var target = pageTranslateUrl(url, engine);
  var win = null;
  try { win = window.open(target, "_blank"); } catch (err) { win = null; }
  if (win) {
    try { win.opener = null; } catch (err2) { /* 跨域时可能不可写 */ }
    toast(t("translatePageOpened"), "ok");
    return;
  }
  showOpenLinkDialog(target, t("translatePageTitle"));
}

function openRemoteChrome() {
  location.hash = "#/remote";
}

function startTranslate() {
  var sourceInput = qs("#translate-source");
  var srcSelect = qs("#translate-src");
  var tgtSelect = qs("#translate-tgt");
  if (!sourceInput) { return; }
  var text = sourceInput.value;
  if (!text.trim()) {
    toast(t("translateEmpty"), "warn");
    return;
  }
  if (text.length > 3000) {
    toast(t("translateTooLong"), "warn");
    return;
  }
  state.translate.source = text;
  state.translate.srcLang = srcSelect ? srcSelect.value : "auto";
  state.translate.tgtLang = tgtSelect ? tgtSelect.value : "zh-CN";
  state.translate.status = "loading";
  state.translate.error = "";
  state.translate.result = "";
  renderContent("translate");
  translateText(text, state.translate.srcLang, state.translate.tgtLang).then(function (result) {
    state.translate.result = result.text;
    state.translate.detected = result.source;
    state.translate.srcLang = result.source;
    state.translate.tgtLang = result.target;
    state.translate.status = "done";
    renderContent("translate");
  }).catch(function (err) {
    state.translate.status = "error";
    state.translate.error = err && err.message ? err.message : "failed";
    renderContent("translate");
  });
}

function swapTranslation() {
  var tr = state.translate;
  var sourceInput = qs("#translate-source");
  var srcSelect = qs("#translate-src");
  var tgtSelect = qs("#translate-tgt");
  if (sourceInput) { tr.source = sourceInput.value; }
  if (srcSelect) { tr.srcLang = srcSelect.value; }
  if (tgtSelect) { tr.tgtLang = tgtSelect.value; }
  var oldSource = tr.source;
  var oldResult = tr.result;
  var oldSrc = tr.srcLang;
  var oldTgt = tr.tgtLang;
  tr.source = oldResult || oldSource;
  tr.result = oldResult ? oldSource : "";
  tr.srcLang = oldTgt;
  tr.tgtLang = oldSrc === "auto" ? (tr.detected || detectLang(tr.source)) : oldSrc;
  if (tr.tgtLang === tr.srcLang) {
    tr.tgtLang = tr.srcLang === "zh-CN" ? "en" : "zh-CN";
  }
  tr.status = tr.result ? "done" : "";
  tr.error = "";
  renderContent("translate");
}

function showLoading() {
  var loading = qs("#viewer-loading");
  if (!loading) { return; }
  loading.hidden = false;
  clearTimeout(loadingTimer);
  loadingTimer = setTimeout(function () { loading.hidden = true; }, 12000);
}

function hideLoading() {
  var loading = qs("#viewer-loading");
  if (loading) { loading.hidden = true; }
  clearTimeout(loadingTimer);
}

/* ---------------- 导航行为 ---------------- */
function isMixedContent(target) {
  return location.protocol === "https:" && /^http:\/\//i.test(target);
}

function isPrivateTarget(target) {
  try {
    return isPrivateHostname(new URL(target).hostname);
  } catch (err) {
    return false;
  }
}

function currentHostIsPrivate() {
  return isPrivateHostname(location.hostname);
}

function openRemoteWithUrl(url) {
  if (!url) { return; }
  try { sessionStorage.setItem("fnb.remote.pending", url); } catch (err) { /* ignore */ }
  if (currentRoute !== "remote") { location.hash = "#/remote"; }
}

function showNetworkGuard(target, kind) {
  var mixed = kind === "mixed";
  var title = mixed ? t("mixedTitle") : t("privateTitle");
  var body = mixed ? t("mixedBody") : t("privateBody");
  openDialog({
    title: title,
    body: '<p class="page-sub">' + esc(body) + "</p>" +
      '<p class="network-guard-url">' + esc(target) + "</p>" +
      '<div class="page-actions">' +
        '<a class="btn btn-primary" href="' + esc(target) + '" target="_blank" rel="noopener noreferrer" data-close>' +
          icon("external") + esc(t("openLink")) + "</a>" +
        '<button class="btn btn-ghost" type="button" data-close>' + esc(t("cancel")) + "</button>" +
      "</div>"
  });
}

function navigate(url, options) {
  var target = normalizeUrl(url);
  if (!target) { return; }
  if (isMixedContent(target)) {
    showNetworkGuard(target, "mixed");
    return;
  }
  if (isPrivateTarget(target) && !currentHostIsPrivate()) {
    showNetworkGuard(target, "private");
    return;
  }
  var tab = activeTab();
  if (!tab) {
    tab = makeTab("");
    state.tabs.push(tab);
    state.activeTabId = tab.id;
  }
  var history = tab.history.slice(0, tab.index + 1);
  history.push(target);
  tab.history = history;
  tab.index = history.length - 1;
  tab.url = target;
  tab.title = titleOf(target);
  addHistory(target, tab.title);
  persistTabs();
  renderTabs();
  updateStarState();
  if (currentRoute !== "viewer") {
    location.hash = "#/viewer";
  } else {
    renderViewer();
    updateOmnibox(true);
  }
  if (options && options.blurOmnibox) {
    var input = qs("#omnibox");
    if (input) { input.blur(); }
  }
}

function openUrl(url) {
  var target = normalizeUrl(url);
  if (!target) { return; }
  if (state.settings.openMode === "tab") {
    addHistory(target, titleOf(target));
    var win = window.open(target, "_blank");
    if (win) {
      try { win.opener = null; } catch (err) { /* 跨域时可能不可写 */ }
    } else {
      toast(t("openExternal") + " 被浏览器拦截", "warn");
    }
    return;
  }
  navigate(target);
}

function submitOmnibox(value) {
  var url = resolveInput(value, state.settings.search);
  if (!url) {
    toast(t("emptyUrl"), "warn");
    return;
  }
  if (state.settings.openMode === "tab") {
    openUrl(url);
    return;
  }
  navigate(url, { blurOmnibox: true });
}

function navBack() {
  var tab = activeTab();
  if (!tab || tab.index <= 0) { return; }
  tab.index -= 1;
  tab.url = tab.history[tab.index];
  tab.title = titleOf(tab.url);
  persistTabs();
  renderTabs();
  renderViewer();
  updateOmnibox(true);
  updateStarState();
}

function navForward() {
  var tab = activeTab();
  if (!tab || tab.index >= tab.history.length - 1) { return; }
  tab.index += 1;
  tab.url = tab.history[tab.index];
  tab.title = titleOf(tab.url);
  persistTabs();
  renderTabs();
  renderViewer();
  updateOmnibox(true);
  updateStarState();
}

function reloadPage() {
  var frame = qs("#viewer-frame");
  var tab = activeTab();
  if (!frame || !tab || !tab.url) { return; }
  showLoading();
  frame.setAttribute("src", "about:blank");
  setTimeout(function () { frame.setAttribute("src", tab.url); }, 40);
}

/* ---------------- 标签页 ---------------- */
function newTab(url) {
  if (state.tabs.length >= TAB_LIMIT) {
    toast(t("tabLimit"), "warn");
    return null;
  }
  var tab = makeTab(url || "");
  state.tabs.push(tab);
  state.activeTabId = tab.id;
  persistTabs();
  renderTabs();
  if (url) {
    navigate(url);
  } else {
    location.hash = "#/home";
    if (currentRoute === "home") { showView("home"); }
    updateOmnibox(false);
  }
  return tab;
}

function activateTab(id) {
  var tab = null;
  for (var i = 0; i < state.tabs.length; i++) {
    if (state.tabs[i].id === id) { tab = state.tabs[i]; break; }
  }
  if (!tab) { return; }
  state.activeTabId = id;
  persistTabs();
  renderTabs();
  if (tab.url) {
    if (currentRoute !== "viewer") { location.hash = "#/viewer"; }
    else { renderViewer(); updateOmnibox(true); }
  } else {
    location.hash = "#/home";
    if (currentRoute === "home") { showView("home"); }
  }
}

function closeTab(id) {
  var index = -1;
  for (var i = 0; i < state.tabs.length; i++) {
    if (state.tabs[i].id === id) { index = i; break; }
  }
  if (index < 0) { return; }
  var wasActive = state.tabs[index].id === state.activeTabId;
  state.tabs.splice(index, 1);
  if (!state.tabs.length) { state.tabs.push(makeTab("")); }
  if (wasActive) {
    var next = state.tabs[Math.min(index, state.tabs.length - 1)];
    state.activeTabId = next.id;
  }
  persistTabs();
  renderTabs();
  if (currentRoute === "viewer") {
    var tab = activeTab();
    if (tab && tab.url) { renderViewer(); updateOmnibox(true); }
    else { location.hash = "#/home"; if (currentRoute === "home") { showView("home"); } }
  }
}

function openTabsSheet() {
  var rows = state.tabs.map(function (tab) {
    var active = tab.id === state.activeTabId;
    return '<div class="sheet-item" role="button" tabindex="0" data-tab="' + esc(tab.id) + '">' +
      '<span class="tab-favicon" style="' + avatarStyle(hostOf(tab.url) || tab.id) + '">' + esc(avatarText(tab.title, tab.url)) + "</span>" +
      '<span style="flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(tab.title || t("newTabPage")) + "</span>" +
      (active ? '<small>' + esc(t("open")) + "</small>" : "") +
      '<button class="row-action danger" type="button" data-close-tab="' + esc(tab.id) + '" aria-label="' + esc(t("closeTab")) + '">' + icon("close") + "</button>" +
    "</div>";
  }).join("");
  var handle = openDialog({
    title: t("tabs"),
    body: '<div class="sheet-list">' + rows + "</div>",
    foot: '<button class="btn btn-primary" type="button" data-new-tab>' + icon("plus") + esc(t("newTab")) + "</button>"
  });
  handle.dialog.addEventListener("click", function (event) {
    var closer = event.target.closest("[data-close-tab]");
    if (closer) {
      closeTab(closer.getAttribute("data-close-tab"));
      handle.close();
      return;
    }
    if (event.target.closest("[data-new-tab]")) {
      handle.close();
      newTab("");
      return;
    }
    var item = event.target.closest("[data-tab]");
    if (item) {
      handle.close();
      activateTab(item.getAttribute("data-tab"));
    }
  });
}

function openNavSheet() {
  var items = [
    { label: t("navHome"), icon: "home", value: "#/home" },
    { label: t("navBookmarks"), icon: "star", value: "#/bookmarks" },
    { label: t("navHistory"), icon: "clock", value: "#/history" },
    { label: t("navTranslate"), icon: "translate", value: "#/translate" },
    { label: t("navRemote"), icon: "globe", value: "#/remote" },
    { label: t("navDevice"), icon: "device", value: "#/device" },
    { label: t("navSettings"), icon: "settings", value: "#/settings" },
    { label: t("selftestTitle"), icon: "shield", value: "#/selftest" }
  ];
  var navHTML = '<div class="sheet-section">' + esc(t("navSection")) + "</div>" +
    '<div class="sheet-list">' + items.map(function (item) {
      return '<a class="sheet-item" href="' + item.value + '" data-nav-value="' + item.value + '">' + icon(item.icon) + "<span>" + esc(item.label) + "</span></a>";
    }).join("") + "</div>";

  var themeHTML = '<div class="sheet-section">' + esc(t("appearance")) + "</div>" +
    '<div class="sheet-list"><button class="sheet-item" type="button" data-browser="theme">' +
      icon("sun") + "<span>" + esc(t("themeLabel2")) + "</span></button></div>";

  var pageHTML = "";
  if (currentRoute === "viewer") {
    var tab = activeTab();
    var canBack = !!(tab && tab.index > 0);
    var canForward = !!(tab && tab.index < tab.history.length - 1);
    var scaleOn = state.settings.viewerScale === "desktop";
    var actions = [
      { act: "back", label: t("back"), icon: "back", disabled: !canBack },
      { act: "forward", label: t("forward"), icon: "forward", disabled: !canForward },
      { act: "reload", label: t("reload"), icon: "refresh", disabled: false },
      { act: "external", label: t("openExternal"), icon: "external", disabled: false },
      { act: "translate", label: t("translatePageMenu"), icon: "translate", disabled: !tab || !tab.url },
      { act: "remote-chrome", label: t("remoteChrome"), icon: "globe", disabled: false },
      { act: "remote-open", label: t("openInRemote"), icon: "globe", disabled: !tab || !tab.url },
      { act: "scale", label: t("scaleButton") + (scaleOn ? " ✓" : ""), icon: "desktop", disabled: false },
      { act: "copy", label: t("copyLink"), icon: "copy", disabled: !tab || !tab.url }
    ];
    pageHTML = '<div class="sheet-section">' + esc(t("thisPage")) + "</div>" +
      '<div class="sheet-list">' + actions.map(function (item) {
        return '<button class="sheet-item" type="button" data-browser="' + item.act + '"' + (item.disabled ? ' aria-disabled="true"' : "") + ">" +
          icon(item.icon) + "<span>" + esc(item.label) + "</span></button>";
      }).join("") + "</div>";
  }

  var body = currentRoute === "viewer" ? (pageHTML + themeHTML + navHTML) : (navHTML + themeHTML);

  var handle = openDialog({ title: t("menu"), body: body });
  handle.dialog.addEventListener("click", function (event) {
    if (event.target.closest("[data-nav-value]")) { handle.close(); return; }
    var btn = event.target.closest("[data-browser]");
    if (!btn) { return; }
    if (btn.getAttribute("aria-disabled") === "true") { return; }
    var act = btn.getAttribute("data-browser");
    handle.close();
    var current = activeTab();
    if (act === "back") { navBack(); }
    else if (act === "forward") { navForward(); }
    else if (act === "reload") { reloadPage(); }
    else if (act === "external") {
      if (current && current.url) { window.open(current.url, "_blank", "noopener,noreferrer"); }
    } else if (act === "translate") {
      if (current && current.url) {
        state.translate.url = current.url;
        location.hash = "#/translate";
      }
    } else if (act === "remote-chrome") {
      location.hash = "#/remote";
    } else if (act === "remote-open") {
      if (current && current.url) { openRemoteWithUrl(current.url); }
    } else if (act === "scale") {
      toggleDesktopScale();
    } else if (act === "copy") {
      if (current && current.url) {
        copyText(current.url).then(function (ok) {
          toast(ok ? t("linkCopied") : t("exportFailed"), ok ? "ok" : "bad");
        });
      }
    } else if (act === "theme") {
      setSetting("theme", document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark");
    }
  });
}

/* ---------------- 设置 ---------------- */
function setSetting(key, value) {
  if (key === "fontScale") { value = Number(value) || 100; }
  state.settings[key] = value;
  writeJSON(KEYS.settings, state.settings);
  applySettings(state.settings);
  applyI18n(document);
  updateSidebarDevice();
  renderTabs();
  updateStarState();
  if (currentRoute !== "viewer") {
    renderContent(currentRoute);
  }
  document.title = currentRoute === "viewer" ?
    (activeTab() && activeTab().title ? activeTab().title + " · " : "") + t("appName") :
    t("appName") + " · " + pageTitle(currentRoute);
  toast(t("saved"));
}

/* ---------------- 书签操作 ---------------- */
function addBookmark(prefill) {
  bookmarkDialog(prefill || null).then(function (item) {
    if (!item) { return; }
    state.bookmarks.unshift({
      id: uid("bm"),
      title: item.title,
      url: item.url,
      createdAt: Date.now()
    });
    persistBookmarks();
    toast(t("bookmarkAdded"));
    updateStarState();
    if (currentRoute !== "viewer") { renderContent(currentRoute); }
  });
}

function editBookmark(id) {
  var item = null;
  for (var i = 0; i < state.bookmarks.length; i++) {
    if (state.bookmarks[i].id === id) { item = state.bookmarks[i]; break; }
  }
  if (!item) { return; }
  bookmarkDialog(item).then(function (result) {
    if (!result) { return; }
    item.title = result.title;
    item.url = result.url;
    persistBookmarks();
    toast(t("bookmarkUpdated"));
    updateStarState();
    renderContent(currentRoute);
  });
}

function deleteBookmark(id) {
  confirmDialog({
    title: t("delete"),
    message: t("delete") + "？",
    confirmText: t("delete"),
    danger: true
  }).then(function (ok) {
    if (!ok) { return; }
    state.bookmarks = state.bookmarks.filter(function (item) { return item.id !== id; });
    persistBookmarks();
    toast(t("deleted"));
    updateStarState();
    renderContent(currentRoute);
  });
}

function bookmarkCurrent() {
  var tab = activeTab();
  if (!tab || !tab.url) {
    toast(t("emptyUrl"), "warn");
    return;
  }
  if (findBookmark(tab.url)) {
    toast(t("alreadyBookmarked"), "warn");
    updateStarState();
    return;
  }
  state.bookmarks.unshift({ id: uid("bm"), title: tab.title || titleOf(tab.url), url: tab.url, createdAt: Date.now() });
  persistBookmarks();
  toast(t("bookmarkAdded"));
  updateStarState();
}

/* ---------------- 数据导入导出 ---------------- */
function exportData() {
  var payload = {
    app: "fn-browser",
    version: APP_VERSION,
    exportedAt: new Date().toISOString(),
    settings: state.settings,
    bookmarks: state.bookmarks,
    history: state.history
  };
  try {
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    var link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "fn-browser-data-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 1500);
    toast(t("exportData"));
  } catch (err) {
    toast(t("exportFailed"), "bad");
  }
}

function importData(file) {
  if (!file) { return; }
  var reader = new FileReader();
  reader.onload = function () {
    var payload = null;
    try {
      payload = JSON.parse(String(reader.result || "{}"));
    } catch (err) {
      toast(t("importFailed"), "bad");
      return;
    }
    if (!payload || typeof payload !== "object" || !Array.isArray(payload.bookmarks)) {
      toast(t("importFailed"), "bad");
      return;
    }
    confirmDialog({
      title: t("importJson"),
      message: t("importJson") + "？",
      confirmText: t("confirm")
    }).then(function (ok) {
      if (!ok) { return; }
      if (payload.settings && typeof payload.settings === "object") {
        state.settings = Object.assign({}, DEFAULT_SETTINGS, payload.settings);
        writeJSON(KEYS.settings, state.settings);
      }
      state.bookmarks = payload.bookmarks.filter(function (item) {
        return item && normalizeUrl(item.url);
      }).map(function (item) {
        return {
          id: item.id || uid("bm"),
          title: String(item.title || hostOf(item.url)),
          url: normalizeUrl(item.url) || item.url,
          createdAt: Number(item.createdAt) || Date.now()
        };
      });
      persistBookmarks();
      if (Array.isArray(payload.history)) {
        state.history = payload.history.filter(function (item) {
          return item && typeof item.url === "string";
        }).slice(0, 400).map(function (item) {
          return {
            id: item.id || uid("his"),
            url: item.url,
            title: String(item.title || hostOf(item.url)),
            ts: Number(item.ts) || Date.now()
          };
        });
        writeJSON(KEYS.history, state.history);
      }
      toast(t("imported"));
      applySettings(state.settings);
      applyI18n(document);
      renderTabs();
      updateStarState();
      renderContent(currentRoute === "viewer" ? "home" : currentRoute);
    });
  };
  reader.readAsText(file);
}

function resetData() {
  confirmDialog({
    title: t("resetData"),
    message: t("privacyText") + "\n\n" + t("resetData") + "？",
    confirmText: t("resetData"),
    danger: true
  }).then(function (ok) {
    if (!ok) { return; }
    try {
      [KEYS.settings, KEYS.bookmarks, KEYS.history, KEYS.tabs, KEYS.flags].forEach(function (key) {
        localStorage.removeItem(key);
        sessionStorage.removeItem(key);
      });
    } catch (err) { /* 忽略 */ }
    location.reload();
  });
}

/* ---------------- 自检 ---------------- */
function runChecks() {
  toast(t("selftestRunning"), "warn");
  runSelftest().then(function (result) {
    state.selftest = result;
    if (currentRoute !== "selftest") {
      location.hash = "#/selftest";
    } else {
      renderContent("selftest");
    }
  }).catch(function () {
    toast(t("checkFail"), "bad");
  });
}

/* ---------------- 服务状态 ---------------- */
function checkServer() {
  var started = performance.now();
  fetch("healthz", { cache: "no-store" }).then(function (response) {
    var ms = Math.round(performance.now() - started);
    if (response.ok) {
      toast(t("serviceOk", { ms: ms }), "ok");
    } else {
      toast(t("serverBad") + " (HTTP " + response.status + ")", "bad");
    }
  }).catch(function () {
    toast(t("serverBad"), "bad");
  });
}

/* ---------------- 事件 ---------------- */
function bindEvents() {
  document.addEventListener("click", function (event) {
    var target = event.target.closest("[data-action]");
    if (!target) { return; }
    var action = target.getAttribute("data-action");
    var id = target.getAttribute("data-id");
    var value = target.getAttribute("data-value");

    if (action === "new-tab") { newTab(""); return; }
    if (action === "open-url") { openUrl(target.getAttribute("data-url")); return; }
    if (action === "activate-tab") { activateTab(id); return; }
    if (action === "close-tab") { closeTab(id); return; }
    if (action === "open-tabs") { openTabsSheet(); return; }
    if (action === "open-nav") { openNavSheet(); return; }
    if (action === "toggle-theme") {
      setSetting("theme", document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark");
      return;
    }
    if (action === "set-theme") { setSetting("theme", value); return; }
    if (action === "set-font") { setSetting("fontScale", value); return; }
    if (action === "set-lang") { setSetting("lang", value); return; }
    if (action === "set-layout") { setSetting("layout", value); return; }
    if (action === "set-search") { setSetting("search", value); return; }
    if (action === "set-open") { setSetting("openMode", value); return; }
    if (action === "toggle-recent") {
      setSetting("showRecent", !state.settings.showRecent);
      return;
    }
    if (action === "add-bookmark") { addBookmark(null); return; }
    if (action === "edit-bookmark") { editBookmark(id); return; }
    if (action === "delete-bookmark") { deleteBookmark(id); return; }
    if (action === "delete-history") {
      state.history = state.history.filter(function (item) { return item.id !== id; });
      writeJSON(KEYS.history, state.history);
      toast(t("deleted"));
      renderContent(currentRoute);
      return;
    }
    if (action === "clear-history") {
      confirmDialog({ title: t("clearHistory"), message: t("confirmClearHistory"), confirmText: t("clearHistory"), danger: true })
        .then(function (ok) {
          if (!ok) { return; }
          state.history = [];
          writeJSON(KEYS.history, state.history);
          toast(t("historyCleared"));
          renderContent(currentRoute);
        });
      return;
    }
    if (action === "export-data") { exportData(); return; }
    if (action === "import-data") {
      var fileInput = qs("#import-file");
      if (fileInput) { fileInput.click(); }
      return;
    }
    if (action === "reset-data") { resetData(); return; }
    if (action === "check-server") { checkServer(); return; }
    if (action === "run-selftest") { runChecks(); return; }
    if (action === "copy-report") {
      if (!state.selftest) { return; }
      copyText(reportText(state.selftest)).then(function (ok) {
        toast(ok ? t("reportCopied") : t("exportFailed"), ok ? "ok" : "bad");
      });
      return;
    }
    if (action === "load-preview") {
      state.previewLoaded = true;
      renderContent("device");
      requestAnimationFrame(function () { Views.mountPreview(); });
      return;
    }
    if (action === "remote-chrome") { openRemoteChrome(); return; }
    if (action === "copy-current-url") {
      copyText(location.origin + location.pathname + location.search + location.hash).then(function (ok) {
        toast(ok ? t("networkCopied") : t("exportFailed"), ok ? "ok" : "bad");
      });
      return;
    }
    if (action === "translate-text") { startTranslate(); return; }
    if (action === "translate-swap") { swapTranslation(); return; }
    if (action === "translate-copy") {
      if (!state.translate.result) { return; }
      copyText(state.translate.result).then(function (ok) {
        toast(ok ? t("translateCopied") : t("exportFailed"), ok ? "ok" : "bad");
      });
      return;
    }
    if (action === "translate-clear") {
      state.translate.source = "";
      state.translate.result = "";
      state.translate.status = "";
      state.translate.error = "";
      state.translate.detected = "";
      renderContent("translate");
      return;
    }
    if (action === "translate-use-current") {
      var currentTab = activeTab();
      var urlInput = qs("#translate-url");
      if (currentTab && currentTab.url && urlInput) {
        urlInput.value = currentTab.url;
        state.translate.url = currentTab.url;
      } else {
        toast(t("emptyUrl"), "warn");
      }
      return;
    }
    if (action === "translate-page-baidu") { openTranslatePage("baidu"); return; }
    if (action === "translate-page-google") { openTranslatePage("google"); return; }
    if (action === "toggle-desktop-scale") { toggleDesktopScale(); return; }
    if (action === "set-viewerScale") {
      state.settings.viewerScale = value === "desktop" ? "desktop" : "fit";
      writeJSON(KEYS.settings, state.settings);
      applyScaleMode();
      if (currentRoute === "settings") { renderContent("settings"); }
      return;
    }
    if (action === "dismiss-notice") { dismissNotice(); return; }
    if (action === "open-external") {
      var tab = activeTab();
      if (!tab || !tab.url) { toast(t("emptyUrl"), "warn"); return; }
      window.open(tab.url, "_blank", "noopener,noreferrer");
      return;
    }
    if (action === "bookmark-current") { bookmarkCurrent(); return; }
    if (action === "dismiss-hint") {
      state.flags.viewerHintDismissed = true;
      saveFlags(state.flags);
      var hint = qs("#viewer-hint");
      if (hint) { hint.hidden = true; }
      return;
    }
    if (action === "nav-back") { navBack(); return; }
    if (action === "nav-forward") { navForward(); return; }
    if (action === "reload") { reloadPage(); return; }
  });

  document.addEventListener("submit", function (event) {
    if (event.target.id === "omnibox-form") {
      event.preventDefault();
      var input = qs("#omnibox");
      if (input) { submitOmnibox(input.value); }
      return;
    }
    if (event.target.id === "home-search") {
      event.preventDefault();
      var field = event.target.querySelector("input");
      if (field) { submitOmnibox(field.value); }
      return;
    }
  });

  document.addEventListener("change", function (event) {
    var setting = event.target.closest("[data-setting]");
    if (setting) {
      setSetting(setting.getAttribute("data-setting"), setting.value);
      return;
    }
    if (event.target.id === "import-file") {
      importData(event.target.files && event.target.files[0]);
      event.target.value = "";
      return;
    }
    if (event.target.id === "translate-src") {
      state.translate.srcLang = event.target.value;
      return;
    }
    if (event.target.id === "translate-tgt") {
      state.translate.tgtLang = event.target.value;
      return;
    }
  });

  var bmTimer = 0;
  var histTimer = 0;
  document.addEventListener("input", function (event) {
    if (event.target.id === "bm-search") {
      state.bmQuery = event.target.value;
      clearTimeout(bmTimer);
      bmTimer = setTimeout(function () { rerenderKeepingFocus("bm-search"); }, 160);
      return;
    }
    if (event.target.id === "hist-search") {
      state.histQuery = event.target.value;
      clearTimeout(histTimer);
      histTimer = setTimeout(function () { rerenderKeepingFocus("hist-search"); }, 160);
      return;
    }
    if (event.target.id === "translate-source") {
      state.translate.source = event.target.value;
      var count = qs("#translate-count");
      if (count) { count.textContent = event.target.value.length + "/3000"; }
      return;
    }
    if (event.target.id === "translate-url") {
      state.translate.url = event.target.value;
    }
  });

  window.addEventListener("fnb:open-normal", function (event) {
    var target = event && event.detail ? event.detail.url : "";
    location.hash = "#/viewer";
    if (target) { navigate(target); }
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Enter" || event.key === " ") {
      var tabNode = event.target.closest('[data-action="activate-tab"]');
      if (tabNode) {
        event.preventDefault();
        activateTab(tabNode.getAttribute("data-id"));
        return;
      }
    }
    var mod = event.ctrlKey || event.metaKey;
    if (!mod) { return; }
    var key = String(event.key || "").toLowerCase();
    if (key === "l") {
      event.preventDefault();
      var input = qs("#omnibox");
      if (input) { input.focus(); input.select(); }
      return;
    }
    if (key === "t") {
      event.preventDefault();
      newTab("");
      return;
    }
    if (key === "r" && currentRoute === "viewer") {
      event.preventDefault();
      reloadPage();
    }
  });

  var frame = qs("#viewer-frame");
  if (frame && !frameBound) {
    frameBound = true;
    frame.addEventListener("load", function () {
      hideLoading();
      var tab = activeTab();
      if (!tab) { return; }
      try {
        var title = frame.contentDocument && frame.contentDocument.title;
        if (title && title !== tab.title) {
          tab.title = title;
          renderTabs();
        }
      } catch (err) { /* 跨域时无法读取标题 */ }
    });
  }

  window.addEventListener("hashchange", route);

  document.addEventListener("keydown", function (event) {
    if (document.documentElement.getAttribute("data-layout") !== "tv") { return; }
    var tag = String((event.target && event.target.tagName) || "").toLowerCase();
    if (tag === "select" || tag === "textarea") { return; }
    var map = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };
    var direction = map[event.key];
    if (!direction) { return; }
    // 输入框内保留左右方向键移动光标，上下键用于离开输入框
    if (tag === "input" && (direction === "left" || direction === "right")) { return; }
    event.preventDefault();
    moveFocus(direction);
  });

  Device.onChange(function () {
    updateSidebarDevice();
    if (state.settings.layout === "auto" && document.documentElement.getAttribute("data-preview") !== "1") {
      document.documentElement.setAttribute("data-layout", resolveLayout("auto"));
    }
    if (currentRoute === "device") {
      renderContent("device");
      if (state.previewLoaded) { requestAnimationFrame(function () { Views.mountPreview(); }); }
    }
    if (currentRoute === "viewer") { applyScaleMode(); }
  });

  try {
    var darkQuery = matchMedia("(prefers-color-scheme: dark)");
    darkQuery.addEventListener("change", function () {
      if (state.settings.theme === "auto") { applySettings(state.settings); }
    });
  } catch (err) { /* 忽略 */ }

  window.addEventListener("resize", function () {
    if (state.previewLoaded && currentRoute === "device") {
      Views.mountPreview();
    }
    if (currentRoute === "viewer") {
      applyScaleMode();
    }
  }, { passive: true });
}

function focusables() {
  var vw = window.innerWidth;
  var vh = window.innerHeight;
  return qsa('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]').filter(function (el) {
    if (el.closest("[hidden]")) { return false; }
    var rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) { return false; }
    if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= vw || rect.top >= vh) { return false; }
    var style = getComputedStyle(el);
    return style.visibility !== "hidden" && Number(style.opacity) > 0;
  });
}

function moveFocus(direction) {
  var all = focusables();
  if (!all.length) { return; }
  var current = document.activeElement;
  if (!current || current === document.body || all.indexOf(current) < 0) {
    all[0].focus();
    return;
  }
  var base = current.getBoundingClientRect();
  var cx = base.left + base.width / 2;
  var cy = base.top + base.height / 2;
  var best = null;
  var bestScore = Infinity;
  all.forEach(function (el) {
    if (el === current) { return; }
    var rect = el.getBoundingClientRect();
    var x = rect.left + rect.width / 2;
    var y = rect.top + rect.height / 2;
    var dx = x - cx;
    var dy = y - cy;
    if (direction === "left" && dx > -4) { return; }
    if (direction === "right" && dx < 4) { return; }
    if (direction === "up" && dy > -4) { return; }
    if (direction === "down" && dy < 4) { return; }
    var primary = direction === "left" || direction === "right" ? Math.abs(dx) : Math.abs(dy);
    var secondary = direction === "left" || direction === "right" ? Math.abs(dy) : Math.abs(dx);
    var score = primary + secondary * 2;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  });
  if (best) {
    best.focus();
    try { best.scrollIntoView({ block: "nearest", inline: "nearest" }); } catch (err) { /* 忽略 */ }
  }
}

function rerenderKeepingFocus(inputId) {
  var input = qs("#" + inputId);
  var value = input ? input.value : "";
  var pos = input ? input.selectionStart : 0;
  renderContent(currentRoute);
  var next = qs("#" + inputId);
  if (next) {
    next.value = value;
    next.focus();
    try { next.setSelectionRange(pos, pos); } catch (err) { /* 忽略 */ }
  }
}

/* ---------------- 启动 ---------------- */
function loadServerDefaults() {
  return fetch("api/config", { cache: "no-store" }).then(function (response) {
    return response.ok ? response.json() : null;
  }).then(function (config) {
    if (!config || !config.defaults) { return; }
    var stored = readJSON(KEYS.settings, null);
    if (stored) { return; }
    if (["bing", "baidu", "google"].indexOf(config.defaults.search) >= 0) {
      state.settings.search = config.defaults.search;
    }
    if (["auto", "light", "dark"].indexOf(config.defaults.theme) >= 0) {
      state.settings.theme = config.defaults.theme;
    }
    writeJSON(KEYS.settings, state.settings);
    applySettings(state.settings);
  }).catch(function () { /* 离线或直开文件时忽略 */ });
}

async function init() {
  Device.init();
  await loadServerDefaults();
  applySettings(state.settings);
  applyI18n(document);
  restoreTabs();

  var bootSub = qs("#boot-sub");
  if (bootSub) { bootSub.textContent = t("loading"); }

  renderTabs();
  updateStarState();
  bindEvents();
  route();
  updateSidebarDevice();

  setTimeout(function () {
    var boot = qs("#boot");
    if (boot) { boot.classList.add("is-hidden"); }
  }, 260);

  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    navigator.serviceWorker.register("sw.js").catch(function () { /* 注册失败不影响使用 */ });
  }

  window.fnb = {
    version: APP_VERSION,
    build: BUILD,
    state: state,
    navigate: navigate,
    snapshot: function () { return Device.snapshot(); }
  };
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
