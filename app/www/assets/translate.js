/* 飞牛浏览器 · 翻译：MyMemory 文本翻译 + 百度 / Google 网页翻译入口 */
import { t, esc } from "./core.js";
import { icon } from "./ui.js";

export var LANGS = [
  { code: "zh-CN", key: "langZh" },
  { code: "en", key: "langEn" },
  { code: "ja", key: "langJa" },
  { code: "ko", key: "langKo" },
  { code: "fr", key: "langFr" },
  { code: "de", key: "langDe" },
  { code: "ru", key: "langRu" },
  { code: "es", key: "langEs" },
  { code: "pt", key: "langPt" },
  { code: "it", key: "langIt" },
  { code: "ar", key: "langAr" }
];

export function langName(code) {
  for (var i = 0; i < LANGS.length; i++) {
    if (LANGS[i].code === code) { return t(LANGS[i].key); }
  }
  return code || "";
}

export function detectLang(text) {
  var value = String(text || "");
  if (/[\u3040-\u30ff]/.test(value)) { return "ja"; }
  if (/[\uac00-\ud7af]/.test(value)) { return "ko"; }
  if (/[\u3400-\u9fff]/.test(value)) { return "zh-CN"; }
  if (/[\u0600-\u06ff]/.test(value)) { return "ar"; }
  if (/[\u0400-\u04ff]/.test(value)) { return "ru"; }
  return "en";
}

function isSupported(code) {
  for (var i = 0; i < LANGS.length; i++) {
    if (LANGS[i].code === code) { return true; }
  }
  return false;
}

var textEncoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;

function bytesOf(text) {
  if (textEncoder) { return textEncoder.encode(text).length; }
  return text.length * 3;
}

function splitChunks(text, maxBytes) {
  var chunks = [];
  var start = 0;
  var lastBreak = -1;
  var bytes = 0;
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    bytes += bytesOf(ch);
    if (/[\s\u3002\uff01\uff1f.!?;\uff1b\u3001\uff0c,\n]/.test(ch)) { lastBreak = i; }
    if (bytes > maxBytes) {
      var end = lastBreak > start ? lastBreak + 1 : i;
      chunks.push(text.slice(start, end));
      start = end;
      i = end - 1;
      lastBreak = -1;
      bytes = 0;
    }
  }
  if (start < text.length) { chunks.push(text.slice(start)); }
  return chunks.filter(function (item) { return item.trim().length > 0; });
}

async function requestChunk(chunk, source, target) {
  var url = "https://api.mymemory.translated.net/get?q=" + encodeURIComponent(chunk) +
    "&langpair=" + encodeURIComponent(source + "|" + target);
  var controller = null;
  var timer = 0;
  if (typeof AbortController !== "undefined") {
    controller = new AbortController();
    timer = setTimeout(function () { controller.abort(); }, 15000);
  }
  var response;
  try {
    response = await fetch(url, {
      cache: "no-store",
      signal: controller ? controller.signal : undefined
    });
  } catch (err) {
    throw new Error("network");
  } finally {
    if (timer) { clearTimeout(timer); }
  }
  if (!response.ok) {
    throw new Error(response.status === 429 ? "quota" : "http_" + response.status);
  }
  var data = null;
  try {
    data = await response.json();
  } catch (err) {
    throw new Error("network");
  }
  var translated = data && data.responseData && data.responseData.translatedText;
  if (!translated) { throw new Error("failed"); }
  if (/MYMEMORY WARNING|QUOTA|INVALID/i.test(translated)) { throw new Error("quota"); }
  return translated;
}

export async function translateText(text, srcLang, tgtLang) {
  var value = String(text || "").trim();
  if (!value) { throw new Error("empty"); }
  if (value.length > 3000) { throw new Error("too_long"); }

  var source = srcLang === "auto" ? detectLang(value) : srcLang;
  if (!isSupported(source)) { source = "en"; }
  var target = tgtLang || "zh-CN";
  if (!isSupported(target)) { target = "zh-CN"; }
  if (target === source) {
    target = source === "zh-CN" ? "en" : "zh-CN";
  }

  var chunks = splitChunks(value, 440);
  if (!chunks.length) { throw new Error("empty"); }
  var results = [];
  for (var i = 0; i < chunks.length; i++) {
    results.push(await requestChunk(chunks[i], source, target));
    if (i < chunks.length - 1) {
      await new Promise(function (resolve) { setTimeout(resolve, 220); });
    }
  }
  return {
    text: results.join(" "),
    source: source,
    target: target,
    chunks: chunks.length
  };
}

export function pageTranslateUrl(url, engine) {
  if (engine === "google") {
    return "https://translate.google.com/translate?sl=auto&tl=zh-CN&u=" + encodeURIComponent(url);
  }
  return "https://fanyi.baidu.com/transpage?query=" + encodeURIComponent(url) +
    "&source=url&ie=utf8&from=auto&to=zh";
}

function langOptions(selected, includeAuto) {
  var html = "";
  if (includeAuto) {
    html += '<option value="auto"' + (selected === "auto" ? " selected" : "") + ">" + esc(t("translateAuto")) + "</option>";
  }
  for (var i = 0; i < LANGS.length; i++) {
    var lang = LANGS[i];
    html += '<option value="' + lang.code + '"' + (selected === lang.code ? " selected" : "") + ">" + esc(t(lang.key)) + "</option>";
  }
  return html;
}

function errorText(code) {
  if (code === "empty") { return t("translateEmpty"); }
  if (code === "too_long") { return t("translateTooLong"); }
  if (code === "quota") { return t("translateQuota"); }
  return t("translateFailed");
}

export function renderTranslate(ctx) {
  var tr = ctx.state.translate || {};
  var source = tr.source || "";
  var result = tr.result || "";
  var status = tr.status || "";
  var error = tr.error || "";
  var detected = tr.detected || "";
  var srcLang = tr.srcLang || "auto";
  var tgtLang = tr.tgtLang || "zh-CN";
  var currentUrl = tr.url || ctx.activeUrl || "";

  var resultHTML = "";
  if (status === "loading") {
    resultHTML = '<div class="translate-loading"><span class="spinner"></span><p>' + esc(t("translateTranslating")) + "</p></div>";
  } else if (status === "error") {
    resultHTML = '<div class="translate-error" role="alert">' + esc(errorText(error)) + "</div>";
  } else if (result) {
    resultHTML = '<div class="translate-output" dir="auto">' + esc(result) + "</div>";
  } else {
    resultHTML = '<div class="translate-placeholder">' + esc(t("translateResultPlaceholder")) + "</div>";
  }

  var meta = "";
  if (detected) {
    meta = '<span class="badge">' + esc(t("translateDetected", { lang: langName(detected) })) + "</span>";
    if (detected !== srcLang && srcLang !== "auto") {
      meta += '<span class="badge">' + esc(t("translateAutoSwitched", { lang: langName(tgtLang) })) + "</span>";
    }
  }

  return '' +
    '<div class="page-head">' +
      "<div>" +
        '<h1 class="page-title">' + esc(t("translateTitle")) + "</h1>" +
        '<p class="page-sub">' + esc(t("translateSub")) + "</p>" +
      "</div>" +
    "</div>" +

    '<section class="card translate-card">' +
      '<div class="translate-langs">' +
        '<label class="translate-lang">' +
          '<span>' + esc(t("translateSourceLang")) + "</span>" +
          '<select class="input" id="translate-src">' + langOptions(srcLang, true) + "</select>" +
        "</label>" +
        '<button class="icon-btn translate-swap" type="button" data-action="translate-swap" aria-label="' + esc(t("translateSwap")) + '" title="' + esc(t("translateSwap")) + '">' +
          icon("refresh") +
        "</button>" +
        '<label class="translate-lang">' +
          '<span>' + esc(t("translateTargetLang")) + "</span>" +
          '<select class="input" id="translate-tgt">' + langOptions(tgtLang, false) + "</select>" +
        "</label>" +
      "</div>" +

      '<div class="translate-grid">' +
        '<div class="translate-pane">' +
          '<textarea class="translate-area" id="translate-source" maxlength="3000" dir="auto" placeholder="' + esc(t("translatePlaceholder")) + '">' + esc(source) + "</textarea>" +
          '<div class="translate-meta">' +
            '<span id="translate-count">' + source.length + "/3000</span>" +
            '<button class="text-btn" type="button" data-action="translate-clear">' + icon("trash") + esc(t("translateClear")) + "</button>" +
          "</div>" +
        "</div>" +
        '<div class="translate-pane">' +
          '<div class="translate-result" aria-live="polite">' + resultHTML + "</div>" +
          '<div class="translate-meta">' +
            '<span class="translate-meta-badges">' + meta + "</span>" +
            '<button class="text-btn" type="button" data-action="translate-copy"' + (result ? "" : " disabled") + ">" + icon("copy") + esc(t("translateCopy")) + "</button>" +
          "</div>" +
        "</div>" +
      "</div>" +

      '<div class="translate-actions">' +
        '<button class="btn btn-primary" type="button" data-action="translate-text"' + (status === "loading" ? " disabled" : "") + ">" +
          icon("translate") + esc(status === "loading" ? t("translateTranslating") : t("translateButton")) +
        "</button>" +
        (status === "loading" ? '<span class="translate-status">' + esc(t("translateTranslating")) + "</span>" : "") +
      "</div>" +
      '<p class="page-sub translate-note">' + esc(t("translatePrivacy")) + "</p>" +
      '<p class="page-sub translate-note">' + esc(t("translateQuality")) + "</p>" +
    "</section>" +

    '<section class="card translate-card">' +
      '<div class="section-head" style="margin-bottom:10px">' +
        '<h2 class="section-title">' + esc(t("translatePageTitle")) + "</h2>" +
      "</div>" +
      '<p class="page-sub">' + esc(t("translatePageSub")) + "</p>" +
      '<div class="translate-url-row">' +
        '<input class="input" id="translate-url" type="url" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="https://example.com" value="' + esc(currentUrl) + '">' +
        '<button class="btn btn-ghost btn-sm" type="button" data-action="translate-use-current">' + esc(t("translatePageCurrent")) + "</button>" +
      "</div>" +
      '<div class="page-actions">' +
        '<button class="btn btn-ghost" type="button" data-action="translate-page-baidu">' + icon("external") + esc(t("translatePageBaidu")) + "</button>" +
        '<button class="btn btn-ghost" type="button" data-action="translate-page-google">' + icon("external") + esc(t("translatePageGoogle")) + "</button>" +
      "</div>" +
      '<p class="page-sub translate-note">' + esc(t("translatePageNote")) + "</p>" +
    "</section>";
}
