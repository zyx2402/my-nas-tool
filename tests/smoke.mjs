import assert from "node:assert/strict";
import { chromium, devices } from "playwright";

const BASE = process.env.FNB_BASE || "http://127.0.0.1:18860/";
let passed = 0;

function ok(name, detail) {
  passed += 1;
  console.log("PASS", name, detail === undefined ? "" : detail);
}

async function overflow(page) {
  return page.evaluate(function () {
    var main = document.getElementById("main");
    var doc = document.documentElement;
    var a = doc.scrollWidth - doc.clientWidth;
    var b = main ? main.scrollWidth - main.clientWidth : 0;
    return Math.max(a, b);
  });
}

async function goHash(page, hash) {
  await page.evaluate(function (value) { window.location.hash = value; }, hash);
  await page.waitForTimeout(350);
}

async function runSelftest(page) {
  await goHash(page, "#/selftest");
  await page.click('#view-selftest [data-action="run-selftest"]');
  for (let i = 0; i < 100; i += 1) {
    const done = await page.evaluate(function () {
      return !!(window.fnb && window.fnb.state.selftest);
    });
    if (done) { break; }
    await page.waitForTimeout(200);
  }
  return page.evaluate(function () {
    var s = window.fnb.state.selftest;
    return { pass: s.pass, warn: s.warn, fail: s.fail, info: s.info, bad: s.results.filter(function (r) { return r.status === "fail"; }) };
  });
}

const browser = await chromium.launch();
try {
  // 桌面
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "zh-CN", acceptDownloads: true });
  const page = await desktop.newPage();
  const errors = [];
  page.on("pageerror", function (err) { errors.push(err.message); });
  page.on("console", function (msg) { if (msg.type() === "error") { errors.push(msg.text()); } });

  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.waitForTimeout(300);
  assert.equal(await page.getAttribute("html", "data-layout"), "desktop");
  assert.equal(await overflow(page), 0);
  ok("desktop layout and no overflow");

  const self = await runSelftest(page);
  assert.equal(self.fail, 0, JSON.stringify(self.bad));
  assert.equal(self.warn, 0);
  ok("desktop selftest", "pass=" + self.pass + " warn=" + self.warn + " fail=" + self.fail);

  await goHash(page, "#/device");
  await page.click('#view-device [data-action="load-preview"]');
  await page.waitForTimeout(2000);
  const frames = page.frames().filter(function (f) { return f.url().indexOf("preview=1") >= 0; });
  assert.equal(frames.length, 3);
  const layouts = [];
  for (const frame of frames) {
    layouts.push(await frame.evaluate(function () { return document.documentElement.getAttribute("data-layout"); }));
  }
  assert.deepEqual(layouts.sort(), ["desktop", "phone", "tablet"]);
  ok("preview frames", layouts.join(","));

  await goHash(page, "#/settings");
  const downloadPromise = page.waitForEvent("download", { timeout: 8000 });
  await page.click('#view-settings [data-action="export-data"]');
  const download = await downloadPromise;
  assert.ok(download.suggestedFilename().indexOf(".json") > 0);
  ok("export download", download.suggestedFilename());

  assert.deepEqual(errors, []);
  ok("desktop console clean");
  await desktop.close();

  // 手机
  const phone = await browser.newContext(Object.assign({}, devices["iPhone 13"], { locale: "zh-CN" }));
  const mobile = await phone.newPage();
  await mobile.goto(BASE, { waitUntil: "networkidle" });
  await mobile.waitForTimeout(300);
  assert.equal(await mobile.getAttribute("html", "data-layout"), "phone");
  assert.equal(await overflow(mobile), 0);
  const nav = await mobile.evaluate(function () { return getComputedStyle(document.querySelector(".bottomnav")).display; });
  assert.equal(nav, "grid");
  ok("phone layout and bottom nav");

  const phoneSelf = await runSelftest(mobile);
  assert.equal(phoneSelf.fail, 0, JSON.stringify(phoneSelf.bad));
  assert.equal(phoneSelf.warn, 0);
  ok("phone selftest", "pass=" + phoneSelf.pass + " info=" + phoneSelf.info);

  await mobile.goto(BASE, { waitUntil: "networkidle" });
  await mobile.fill("#omnibox", "中文 搜索");
  await mobile.press("#omnibox", "Enter");
  await mobile.waitForTimeout(800);
  const src = await mobile.evaluate(function () { return document.getElementById("viewer-frame").getAttribute("src") || ""; });
  assert.ok(src.indexOf("bing.com/search?q=") > 0, src);
  assert.ok(decodeURIComponent(src).indexOf("中文 搜索") > 0);
  ok("chinese search", src.slice(0, 60));
  await phone.close();

  // 小屏长书签
  const small = await browser.newContext({ viewport: { width: 320, height: 568 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "zh-CN" });
  const tiny = await small.newPage();
  await tiny.goto(BASE + "#/bookmarks", { waitUntil: "networkidle" });
  await tiny.click('#view-bookmarks [data-action="add-bookmark"]');
  await tiny.fill("#bm-title", "这是一个非常非常长的中文书签名称用于测试换行与截断不会破坏布局ABC");
  await tiny.fill("#bm-url", "https://example.com/a/very/long/path/segment?query=%E4%B8%AD%E6%96%87&x=1");
  await tiny.click('[data-act="save"]');
  await tiny.waitForTimeout(400);
  assert.equal(await overflow(tiny), 0);
  ok("320px long bookmark no overflow");
  await small.close();

  // 电视
  const tvCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale: "zh-CN", userAgent: "Mozilla/5.0 (SMART-TV; Linux; Tizen 6.0) AppleWebKit/537.36 (KHTML, like Gecko) 85.0.4183.93/6.0 TV Safari/537.36" });
  const tv = await tvCtx.newPage();
  await tv.goto(BASE, { waitUntil: "networkidle" });
  assert.equal(await tv.getAttribute("html", "data-layout"), "tv");
  await tv.keyboard.press("ArrowDown");
  await tv.waitForTimeout(150);
  const focused = await tv.evaluate(function () { return document.activeElement.id; });
  assert.equal(focused, "omnibox");
  ok("tv layout and arrow-key focus");
  await tvCtx.close();

  console.log("ALL PASS:", passed);
} finally {
  await browser.close();
}
