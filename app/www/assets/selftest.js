/* 飞牛浏览器 · 排版自检：把「不出现排版乱码」拆成可复核的断言 */
import { t, nowStamp, glyphSupported, Device } from "./core.js";

function visible(el) {
  if (!el || !el.getBoundingClientRect) { return false; }
  var rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) { return false; }
  var style = getComputedStyle(el);
  return style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) > 0;
}

function rgbOf(value) {
  var match = String(value || "").match(/rgba?\(([^)]+)\)/i);
  if (!match) { return null; }
  var parts = match[1].split(",").map(function (item) { return parseFloat(item); });
  if (parts.length < 3) { return null; }
  return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
}

function luminance(rgb) {
  function channel(v) {
    v = v / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

function contrastRatio(a, b) {
  var l1 = luminance(a);
  var l2 = luminance(b);
  var light = Math.max(l1, l2);
  var dark = Math.min(l1, l2);
  return (light + 0.05) / (dark + 0.05);
}

function readVarColor(varName, prop) {
  var probe = document.createElement("div");
  probe.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none";
  probe.style.setProperty(prop, "var(" + varName + ")");
  document.body.appendChild(probe);
  var value = getComputedStyle(probe)[prop === "background-color" ? "backgroundColor" : "color"];
  probe.remove();
  return value;
}

function mainOverflow() {
  var main = document.getElementById("main");
  if (!main) { return 0; }
  return Math.max(0, main.scrollWidth - main.clientWidth);
}

function touchTargetCheck() {
  if (!matchMedia("(pointer: coarse)").matches) {
    return { status: "info", detail: "当前为鼠标 / 触控板环境，未触发触控目标检查" };
  }
  var selectors = ".btn:not(.btn-sm), .icon-btn, .nav-item, .bottom-item, .omnibox, .setting-control .input";
  var nodes = document.querySelectorAll(selectors);
  var small = [];
  Array.prototype.forEach.call(nodes, function (node) {
    if (!visible(node)) { return; }
    var rect = node.getBoundingClientRect();
    if (rect.width < 44 || rect.height < 44) {
      small.push((node.getAttribute("aria-label") || node.textContent || node.tagName).trim().slice(0, 18));
    }
  });
  if (!small.length) {
    return { status: "pass", detail: t("touchTargetsOk") };
  }
  return { status: "warn", detail: t("touchTargetsBad", { n: small.length }) + "：" + small.slice(0, 5).join(" / ") };
}

function textSpillCheck() {
  var nodes = document.querySelectorAll(".page-title, .section-title, .fact-value, .check-title, .setting-title, .row-sub, .hero-title, .page-sub, .empty-title");
  var spill = [];
  Array.prototype.forEach.call(nodes, function (node) {
    if (!visible(node)) { return; }
    var style = getComputedStyle(node);
    if (style.overflowX === "hidden" || style.overflowX === "clip") { return; }
    if (node.scrollWidth > node.clientWidth + 2) {
      spill.push((node.textContent || "").trim().slice(0, 24));
    }
  });
  if (!spill.length) {
    return { status: "pass", detail: "关键文本均在容器内换行，没有溢出容器" };
  }
  return { status: "fail", detail: spill.length + " 处文本超出容器：" + spill.slice(0, 4).join(" / ") };
}

function clipCheck() {
  var nodes = document.querySelectorAll(".row-title, .tile-name, .tab-title");
  var clipped = 0;
  Array.prototype.forEach.call(nodes, function (node) {
    if (!visible(node)) { return; }
    var style = getComputedStyle(node);
    var line = parseFloat(style.lineHeight);
    if (!line) { return; }
    if (node.clientHeight + 1 < line) { clipped += 1; }
  });
  if (!clipped) {
    return { status: "pass", detail: t("clipOk") };
  }
  return { status: "fail", detail: t("clipBad", { n: clipped }) };
}

async function serviceCheck() {
  var started = performance.now();
  try {
    var response = await fetch("healthz", { cache: "no-store", headers: { Accept: "application/json" } });
    var ms = Math.round(performance.now() - started);
    if (!response.ok) {
      return { status: "fail", detail: t("serviceBad") + " (HTTP " + response.status + ")" };
    }
    var csp = response.headers.get("content-security-policy") || "";
    var nosniff = response.headers.get("x-content-type-options") || "";
    var ok = csp.indexOf("default-src 'self'") >= 0 && nosniff.toLowerCase() === "nosniff";
    return {
      status: ok ? "pass" : "warn",
      detail: ok ? t("headersOk") + " · " + t("serviceOk", { ms: ms }) :
        t("headersBad") + " (CSP=" + (csp ? "有" : "无") + ", nosniff=" + (nosniff || "无") + ")"
    };
  } catch (err) {
    return { status: "warn", detail: t("serviceBad") };
  }
}

function fontScaleCheck() {
  var root = document.documentElement;
  var before = root.style.getPropertyValue("--fs");
  var overflowBefore = mainOverflow();
  try {
    root.style.setProperty("--fs", "1.25");
    void root.offsetWidth;
    var overflow = mainOverflow();
    if (overflow > 1) {
      return { status: "fail", detail: t("fontScaleBad", { n: 125 }) + " (" + overflow + "px)" };
    }
    return { status: "pass", detail: t("fontScaleOk", { n: 125 }) + "（缩放后 0px 溢出）" };
  } finally {
    if (before) { root.style.setProperty("--fs", before); } else { root.style.removeProperty("--fs"); }
    void root.offsetWidth;
    if (overflowBefore > 1) {
      /* 保持原状，不做额外处理 */
    }
  }
}

function contrastCheck() {
  var textColor = readVarColor("--text", "color");
  var bgColor = readVarColor("--surface", "background-color");
  var a = rgbOf(textColor);
  var b = rgbOf(bgColor);
  if (!a || !b) {
    return { status: "info", detail: "无法解析颜色值" };
  }
  var ratio = contrastRatio(a, b);
  var rounded = Math.round(ratio * 100) / 100;
  if (ratio >= 4.5) {
    return { status: "pass", detail: t("contrastOk", { ratio: rounded }) };
  }
  return { status: "fail", detail: t("contrastBad", { ratio: rounded }) };
}

function safeAreaCheck() {
  var layout = document.documentElement.getAttribute("data-layout");
  var main = document.getElementById("main");
  var nav = document.querySelector(".bottomnav");
  if (layout !== "phone" || !nav) {
    return { status: "info", detail: "当前布局不使用底部导航，安全区由顶栏处理" };
  }
  var mainPad = parseFloat(getComputedStyle(main).paddingBottom) || 0;
  var navHeight = nav.getBoundingClientRect().height;
  if (mainPad + 0.5 >= navHeight) {
    return { status: "pass", detail: "内容区底部留白 " + Math.round(mainPad) + "px ≥ 底部导航 " + Math.round(navHeight) + "px" };
  }
  return { status: "fail", detail: "内容区底部留白不足，最后一行可能被底部导航遮挡" };
}

function keyboardCheck() {
  // 程序化 focus 不会触发 :focus-visible，无法可靠断言，因此作为信息项说明实现方式
  return { status: "info", detail: "键盘导航时通过 :focus-visible 显示 3px 高对比焦点框" };
}

export async function runSelftest() {
  var d = Device.snapshot();
  var results = [];

  results.push({
    id: "encoding",
    name: "文档编码",
    status: document.characterSet && document.characterSet.toUpperCase() === "UTF-8" ? "pass" : "fail",
    detail: document.characterSet ? "charset = " + document.characterSet : "缺少 charset 声明"
  });

  var metaViewport = document.querySelector('meta[name="viewport"]');
  var content = metaViewport ? metaViewport.getAttribute("content") || "" : "";
  var viewportOk = /width=device-width/i.test(content) && /viewport-fit=cover/i.test(content);
  results.push({
    id: "viewport",
    name: "视口声明",
    status: viewportOk ? "pass" : "fail",
    detail: viewportOk ? t("viewportOk") : t("viewportBad") + "：" + (content || "缺失")
  });

  var overflow = mainOverflow();
  results.push({
    id: "overflow",
    name: t("overflowCheck"),
    status: overflow > 1 ? "fail" : "pass",
    detail: overflow > 1 ? t("hasOverflow", { w: overflow }) : t("noOverflow") + "（" + d.width + "px 视口）"
  });

  var spill = textSpillCheck();
  results.push({ id: "spill", name: "文本溢出", status: spill.status, detail: spill.detail });

  var clip = clipCheck();
  results.push({ id: "clip", name: "单行文本高度", status: clip.status, detail: clip.detail });

  var cjk = glyphSupported("\u4e2d") && glyphSupported("\u56fd") && glyphSupported("\u6c38");
  results.push({
    id: "cjk",
    name: t("glyphCheck"),
    status: cjk ? "pass" : "fail",
    detail: cjk ? t("cjkOk") : t("cjkBad")
  });

  var emoji = glyphSupported("\u{1F600}");
  results.push({
    id: "emoji",
    name: t("emojiCheck"),
    status: emoji ? "pass" : "warn",
    detail: emoji ? t("emojiOk") : t("emojiBad")
  });

  var touch = touchTargetCheck();
  results.push({ id: "touch", name: t("touchTargets"), status: touch.status, detail: touch.detail });

  var contrast = contrastCheck();
  results.push({ id: "contrast", name: "对比度", status: contrast.status, detail: contrast.detail });

  var safe = safeAreaCheck();
  results.push({ id: "safe", name: "安全区", status: safe.status, detail: safe.detail });

  var scale = fontScaleCheck();
  results.push({ id: "scale", name: t("fontSize"), status: scale.status, detail: scale.detail });

  var keyboard = keyboardCheck();
  results.push({ id: "keyboard", name: "键盘焦点", status: keyboard.status, detail: keyboard.detail });

  var service = await serviceCheck();
  results.push({ id: "service", name: t("serverStatus"), status: service.status, detail: service.detail });

  results.push({
    id: "lang",
    name: "语言声明",
    status: document.documentElement.lang ? "pass" : "warn",
    detail: "html lang = " + (document.documentElement.lang || "缺失") + " · " + (d.language || "")
  });

  var pass = results.filter(function (item) { return item.status === "pass"; }).length;
  var warn = results.filter(function (item) { return item.status === "warn"; }).length;
  var fail = results.filter(function (item) { return item.status === "fail"; }).length;
  var info = results.filter(function (item) { return item.status === "info"; }).length;
  return {
    results: results,
    pass: pass,
    warn: warn,
    fail: fail,
    info: info,
    time: nowStamp(),
    viewport: d.width + " × " + d.height + " · DPR " + d.dpr
  };
}

export function reportText(state) {
  var lines = [];
  lines.push(t("reportTitle"));
  lines.push(t("time") + ": " + state.time);
  lines.push(t("viewport") + ": " + state.viewport);
  lines.push(t("passCount") + ": " + state.pass + " · " + t("warnCount") + ": " + state.warn + " · " + t("failCount") + ": " + state.fail + " · " + t("checkInfo") + ": " + (state.info || 0));
  lines.push("");
  state.results.forEach(function (item) {
    lines.push("[" + (item.status === "pass" ? "PASS" : (item.status === "fail" ? "FAIL" : "WARN")) + "] " + item.name + " — " + (item.detail || ""));
  });
  return lines.join("\n");
}
