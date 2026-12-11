/* 早期引导：在样式绘制前写入主题、布局、语言与字号，避免首屏抖动。 */
(function () {
  "use strict";
  var root = document.documentElement;
  var settings = null;
  try {
    var raw = window.localStorage.getItem("fnb.settings.v1");
    if (raw) { settings = JSON.parse(raw); }
  } catch (err) {
    settings = null;
  }
  if (!settings || typeof settings !== "object") { settings = {}; }

  var dark = false;
  try {
    dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch (err2) { dark = false; }

  var themeSetting = settings.theme === "dark" || settings.theme === "light" ? settings.theme : "auto";
  var theme = themeSetting === "auto" ? (dark ? "dark" : "light") : themeSetting;
  root.setAttribute("data-theme", theme);
  root.setAttribute("data-theme-setting", themeSetting);

  var ua = navigator.userAgent || "";
  var isTV = /SMART-TV|SmartTV|Tizen|Web0S|WebOS|BRAVIA|NetCast|HbbTV|Android TV|GoogleTV|AFT[BM]|Fire TV|Roku|AppleTV/i.test(ua);
  var isPhone = /iPhone|iPod|Windows Phone|IEMobile/i.test(ua) ||
    (/Android/i.test(ua) && /Mobile/i.test(ua)) ||
    (/HarmonyOS/i.test(ua) && /Mobile/i.test(ua));
  var isTablet = /iPad/i.test(ua) ||
    (/Android/i.test(ua) && !/Mobile/i.test(ua)) ||
    (/HarmonyOS/i.test(ua) && !/Mobile/i.test(ua)) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var width = 1024;
  try {
    width = Math.min(window.innerWidth || 1024, root.clientWidth || 1024);
  } catch (err3) { width = 1024; }

  var forced = settings.layout === "phone" || settings.layout === "tablet" ||
    settings.layout === "desktop" || settings.layout === "tv" ? settings.layout : "auto";
  var layout;
  if (forced !== "auto") {
    layout = forced;
  } else if (isTV) {
    layout = "tv";
  } else if (isPhone) {
    layout = "phone";
  } else if (isTablet) {
    layout = "tablet";
  } else if (width < 600) {
    layout = "phone";
  } else if (width < 1024) {
    layout = "tablet";
  } else {
    layout = "desktop";
  }
  root.setAttribute("data-layout", layout);
  root.setAttribute("data-layout-setting", forced);

  var lang = settings.lang === "en-US" ? "en-US" : (settings.lang === "zh-CN" ? "zh-CN" : "");
  if (!lang) {
    var navLang = navigator.language || "zh-CN";
    lang = /^zh/i.test(navLang) ? "zh-CN" : "en-US";
  }
  root.setAttribute("lang", lang);
  root.setAttribute("data-lang", lang);

  var scale = Number(settings.fontScale);
  if (!(scale >= 80 && scale <= 150)) { scale = 100; }
  root.setAttribute("data-font", String(scale));
  root.style.setProperty("--fs", String(scale / 100));

  if (window.CSS && window.CSS.supports && window.CSS.supports("height", "100dvh")) {
    root.setAttribute("data-dvh", "1");
  }
  if (window.CSS && window.CSS.supports && window.CSS.supports("container-type", "inline-size")) {
    root.setAttribute("data-cq", "1");
  }
  root.setAttribute("data-js", "1");

  try {
    var params = new URLSearchParams(window.location.search || "");
    if (params.get("preview") === "1") {
      root.setAttribute("data-preview", "1");
      var forcedPreview = params.get("layout");
      if (forcedPreview === "phone" || forcedPreview === "tablet" ||
          forcedPreview === "desktop" || forcedPreview === "tv") {
        root.setAttribute("data-layout", forcedPreview);
      }
    }
  } catch (err4) { /* 忽略 */ }
})();
