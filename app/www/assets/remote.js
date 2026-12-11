/* 飞牛浏览器 · 内置远程浏览器（NAS 上的 Chromium + CDP 画面/输入转发） */
import { t, esc, clamp } from "./core.js";
import { icon, openDialog, toast } from "./ui.js";

var alive = false;
var seq = 0;
var timer = 0;
var controller = null;
var state = {
  width: 1280,
  height: 800,
  url: ""
};
var pendingUrl = "";
var viewportBound = false;
var fsHideTimer = 0;
var selectMode = false;
var selecting = false;
var selectionStart = null;
var selectionClientStart = null;

function el(id) {
  return document.getElementById(id);
}

function jsonPost(path, body) {
  return fetch(path, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json", "X-FNB-Remote": "1" },
    body: JSON.stringify(body || {})
  }).then(function (response) {
    return response.json().then(function (data) {
      data.__status = response.status;
      return data;
    });
  });
}

function frameRequest(since, signal) {
  return fetch("api/remote/frame?since=" + since, {
    cache: "no-store",
    signal: signal,
    headers: { "X-FNB-Remote": "1" }
  }).then(function (response) {
    return response.json().then(function (data) {
      data.__status = response.status;
      return data;
    });
  });
}

function syncViewportHeight() {
  var vv = window.visualViewport;
  var height = vv ? vv.height : window.innerHeight;
  document.documentElement.style.setProperty("--vvh", height + "px");
  var open = !!(vv && vv.height < window.innerHeight - 120);
  document.body.classList.toggle("keyboard-open", open);
}

function bindViewportHeight() {
  if (viewportBound) { return; }
  viewportBound = true;
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", syncViewportHeight);
    window.visualViewport.addEventListener("scroll", syncViewportHeight);
  }
  window.addEventListener("resize", syncViewportHeight);
  syncViewportHeight();
}

function fullscreenTarget() {
  var view = el("view-remote");
  return view ? view.querySelector(".remote-page") : null;
}

function showFullscreenControls() {
  var controls = el("remote-fs-controls");
  if (!controls) { return; }
  controls.classList.add("is-visible");
  clearTimeout(fsHideTimer);
  fsHideTimer = setTimeout(function () {
    controls.classList.remove("is-visible");
  }, 3500);
}

function hideFullscreenControls() {
  clearTimeout(fsHideTimer);
  var controls = el("remote-fs-controls");
  if (controls) { controls.classList.remove("is-visible"); }
}

function toggleFullscreenControls() {
  var controls = el("remote-fs-controls");
  if (!controls) { return; }
  if (controls.classList.contains("is-visible")) {
    hideFullscreenControls();
  } else {
    showFullscreenControls();
  }
}

function nativeFullscreen() {
  return !!(document.fullscreenElement || document.webkitFullscreenElement);
}

function pseudoFullscreen() {
  return document.body.classList.contains("remote-pseudo-fullscreen");
}

function updateFullscreenButton() {
  var button = document.querySelector('[data-action="remote-fullscreen"]');
  if (!button) { return; }
  button.innerHTML = icon(nativeFullscreen() || pseudoFullscreen() ? "compress" : "expand");
  button.title = nativeFullscreen() || pseudoFullscreen() ? t("remoteExitFullscreen") : t("remoteFullscreen");
}

function showFullscreenHint() {
  openDialog({
    title: t("remoteFullscreenBlocked"),
    body: '<p class="page-sub">' + esc(t("remoteFullscreenBlockedBody")) + "</p>",
    foot: '<button class="btn btn-ghost" type="button" data-close>' + esc(t("cancel")) + "</button>" +
      '<button class="btn btn-primary" type="button" data-fs-new>' + esc(t("remoteOpenFullscreenWindow")) + "</button>",
    onMount: function (dialog, close) {
      var button = dialog.querySelector("[data-fs-new]");
      if (button) {
        button.addEventListener("click", function () {
          close();
          var win = null;
          try { win = window.open(location.href, "_blank"); } catch (err) { win = null; }
          if (!win) { toast(t("remoteChromeBlocked"), "warn"); }
        });
      }
    }
  });
}

function usePseudoFullscreen() {
  document.body.classList.add("remote-pseudo-fullscreen");
  updateFullscreenButton();
  showFullscreenControls();
  if (window.self !== window.top) {
    showFullscreenHint();
  } else {
    toast(t("remotePseudoFullscreen"), "warn");
  }
}

function enterFullscreen() {
  var page = fullscreenTarget();
  if (!page) { return; }
  var request = page.requestFullscreen || page.webkitRequestFullscreen;
  if (!request) {
    usePseudoFullscreen();
    return;
  }
  try {
    var result = request.call(page);
    if (result && typeof result.then === "function") {
      result.then(function () { updateFullscreenButton(); showFullscreenControls(); }).catch(function () { usePseudoFullscreen(); });
    } else {
      setTimeout(function () {
        if (!nativeFullscreen()) { usePseudoFullscreen(); }
        else { updateFullscreenButton(); showFullscreenControls(); }
      }, 350);
    }
  } catch (err) {
    usePseudoFullscreen();
  }
}

function exitFullscreen() {
  if (document.fullscreenElement && document.exitFullscreen) {
    document.exitFullscreen().catch(function () {});
  } else if (document.webkitFullscreenElement && document.webkitExitFullscreen) {
    document.webkitExitFullscreen();
  }
  document.body.classList.remove("remote-pseudo-fullscreen");
  hideFullscreenControls();
  updateFullscreenButton();
}

function showPlaceholder(text, isError) {
  var box = el("remote-placeholder");
  if (!box) { return; }
  if (!text) { box.hidden = true; return; }
  box.hidden = false;
  box.className = "remote-placeholder" + (isError ? " is-error" : "");
  box.innerHTML = (isError ? icon("alert") : '<span class="spinner"></span>') + "<p>" + esc(text) + "</p>";
}

function setStatus(text) {
  var box = el("remote-status");
  if (!box) { return; }
  box.textContent = text || "";
  box.hidden = !text;
}

function mapPoint(event) {
  var img = el("remote-screen");
  if (!img) { return { x: 0, y: 0 }; }
  var rect = img.getBoundingClientRect();
  var vw = state.width || 1280;
  var vh = state.height || 800;
  var scale = Math.min(rect.width / vw, rect.height / vh);
  var left = rect.left + (rect.width - vw * scale) / 2;
  var top = rect.top + (rect.height - vh * scale) / 2;
  return {
    x: clamp((event.clientX - left) / scale, 0, vw - 1),
    y: clamp((event.clientY - top) / scale, 0, vh - 1)
  };
}

function sendKey(key, code, keyCode) {
  jsonPost("api/remote/key", { key: key, code: code || key, keyCode: keyCode || 0, type: "keyDown" }).catch(function () {});
  jsonPost("api/remote/key", { key: key, code: code || key, keyCode: keyCode || 0, type: "keyUp" }).catch(function () {});
}

function resetViewport() {
  state.width = 1280;
  state.height = 800;
  jsonPost("api/remote/resize", { width: 1280, height: 800, mobile: false }).catch(function () {});
}

function blurKeyboard() {
  var kb = el("remote-keyboard");
  if (kb && document.activeElement === kb) { kb.blur(); }
}

function blurLocalInputs() {
  var active = document.activeElement;
  if (active && (active.id === "remote-url" || active.id === "remote-keyboard")) {
    active.blur();
  }
}

function updateSelectButtons() {
  var buttons = document.querySelectorAll('[data-action="remote-select"], [data-action="remote-fs-select"]');
  for (var i = 0; i < buttons.length; i += 1) {
    buttons[i].classList.toggle("is-active", selectMode);
    buttons[i].title = selectMode ? t("remoteSelectExit") : t("remoteSelect");
  }
}

function clearSelectionBox() {
  var box = el("remote-select-box");
  if (box) { box.hidden = true; }
  selecting = false;
  selectionStart = null;
  selectionClientStart = null;
}

function setSelectMode(active) {
  selectMode = !!active;
  var stage = el("remote-stage");
  if (stage) { stage.classList.toggle("is-selecting", selectMode); }
  updateSelectButtons();
  if (selectMode) {
    blurKeyboard();
    setStatus(t("remoteSelectHint"));
  } else {
    clearSelectionBox();
    setStatus("");
  }
}

function toggleSelectMode() {
  setSelectMode(!selectMode);
}

function updateSelectionBox(clientX, clientY) {
  var stage = el("remote-stage");
  var box = el("remote-select-box");
  if (!stage || !box || !selectionClientStart) { return; }
  var rect = stage.getBoundingClientRect();
  var x1 = Math.max(rect.left, Math.min(selectionClientStart.x, rect.right));
  var y1 = Math.max(rect.top, Math.min(selectionClientStart.y, rect.bottom));
  var x2 = Math.max(rect.left, Math.min(clientX, rect.right));
  var y2 = Math.max(rect.top, Math.min(clientY, rect.bottom));
  box.hidden = false;
  box.style.left = (Math.min(x1, x2) - rect.left) + "px";
  box.style.top = (Math.min(y1, y2) - rect.top) + "px";
  box.style.width = Math.max(2, Math.abs(x2 - x1)) + "px";
  box.style.height = Math.max(2, Math.abs(y2 - y1)) + "px";
}

function showCopyPanel(text) {
  var panel = el("remote-copy-panel");
  var area = el("remote-copy-text");
  var status = el("remote-copy-status");
  if (!panel || !area) { return; }
  area.value = text || "";
  if (status) { status.textContent = ""; }
  panel.hidden = false;
  setSelectMode(false);
}

function closeCopyPanel() {
  var panel = el("remote-copy-panel");
  if (panel) { panel.hidden = true; }
}

function copySelection() {
  var area = el("remote-copy-text");
  var status = el("remote-copy-status");
  var button = document.querySelector('[data-action="remote-copy-apply"]');
  if (!area) { return; }
  var text = area.value || "";
  if (!text) { if (status) { status.textContent = t("remoteSelectEmpty"); } return; }
  function done() {
    if (status) { status.textContent = t("remoteCopied"); }
    if (button) {
      var old = button.textContent;
      button.textContent = t("remoteCopied");
      setTimeout(function () { button.textContent = old; }, 1500);
    }
  }
  function fallback() {
    try {
      area.focus();
      area.select();
      document.execCommand("copy");
      done();
    } catch (err) {
      if (status) { status.textContent = t("remoteCopyFailed"); }
    }
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(fallback);
  } else {
    fallback();
  }
}

function checkRemoteFocus() {
  if (!alive) { return; }
  jsonPost("api/remote/focus", {}).then(function (data) {
    if (!alive) { return; }
    if (data.editable) { focusKeyboard(); } else { blurKeyboard(); }
  }).catch(function () {});
}

function focusKeyboard() {
  var kb = el("remote-keyboard");
  if (!kb) { return; }
  kb.focus({ preventScroll: true });
  setTimeout(function () {
    var stage = el("remote-stage");
    if (stage) { stage.scrollIntoView({ block: "nearest" }); }
    syncViewportHeight();
  }, 180);
}

function bindControls() {
  var view = el("view-remote");
  if (!view) { return; }
  var img = el("remote-screen");
  var kb = el("remote-keyboard");
  var url = el("remote-url");
  var go = view.querySelector('[data-action="remote-go"]');
  var back = view.querySelector('[data-action="remote-back"]');
  var forward = view.querySelector('[data-action="remote-forward"]');
  var reload = view.querySelector('[data-action="remote-reload"]');
  var external = view.querySelector('[data-action="remote-external"]');
  var home = view.querySelector('[data-action="remote-home"]');
  var keyboard = view.querySelector('[data-action="remote-keyboard"]');
  var normal = view.querySelector('[data-action="remote-normal"]');
  var fullscreen = view.querySelector('[data-action="remote-fullscreen"]');
  var exitFs = view.querySelector('[data-action="remote-exit-fullscreen"]');
  var fsBack = view.querySelector('[data-action="remote-fs-back"]');
  var fsHome = view.querySelector('[data-action="remote-fs-home"]');
  var fsKeyboard = view.querySelector('[data-action="remote-fs-keyboard"]');
  var fsSelect = view.querySelector('[data-action="remote-fs-select"]');
  var selectBtn = view.querySelector('[data-action="remote-select"]');
  var copyApply = view.querySelector('[data-action="remote-copy-apply"]');
  var copyClose = view.querySelector('[data-action="remote-copy-close"]');
  var fsToggle = view.querySelector('[data-action="remote-fs-toggle"]');

  function navigate() {
    if (!url) { return; }
    var value = url.value.trim();
    if (!value) { return; }
    setStatus(t("remoteLoading"));
    jsonPost("api/remote/navigate", { url: value }).then(function (data) {
      if (data.status === "error") { showPlaceholder(data.error || t("remoteFailed"), true); }
    }).catch(function () { setStatus(t("remoteFailed")); });
  }

  if (go) { go.addEventListener("click", navigate); }
  if (url) {
    url.addEventListener("keydown", function (event) {
      if (event.key === "Enter") { event.preventDefault(); navigate(); }
    });
  }
  if (back) { back.addEventListener("click", function () { jsonPost("api/remote/back", {}).catch(function () {}); }); }
  if (forward) { forward.addEventListener("click", function () { jsonPost("api/remote/forward", {}).catch(function () {}); }); }
  if (reload) { reload.addEventListener("click", function () { jsonPost("api/remote/reload", {}).catch(function () {}); }); }
  if (external) {
    external.addEventListener("click", function () {
      var target = (state.url || (url ? url.value : "") || "").trim();
      if (!target) { return; }
      window.open(target, "_blank", "noopener,noreferrer");
    });
  }
  if (home) { home.addEventListener("click", function () { jsonPost("api/remote/home", {}).catch(function () {}); }); }
  if (fullscreen) { fullscreen.addEventListener("click", enterFullscreen); }
  if (exitFs) { exitFs.addEventListener("click", exitFullscreen); }
  if (fsBack) { fsBack.addEventListener("click", function () { jsonPost("api/remote/back", {}).catch(function () {}); }); }
  if (fsHome) { fsHome.addEventListener("click", function () { jsonPost("api/remote/home", {}).catch(function () {}); }); }
  if (fsKeyboard) { fsKeyboard.addEventListener("click", focusKeyboard); }
  if (selectBtn) { selectBtn.addEventListener("click", toggleSelectMode); }
  if (fsSelect) { fsSelect.addEventListener("click", toggleSelectMode); }
  if (copyApply) { copyApply.addEventListener("click", copySelection); }
  if (copyClose) { copyClose.addEventListener("click", closeCopyPanel); }
  if (fsToggle) {
    fsToggle.addEventListener("click", function (event) {
      event.stopPropagation();
      toggleFullscreenControls();
    });
  }
  if (keyboard) { keyboard.addEventListener("click", focusKeyboard); }
  if (normal) {
    normal.addEventListener("click", function () {
      window.dispatchEvent(new CustomEvent("fnb:open-normal", { detail: { url: state.url } }));
    });
  }
  if (url) {
    url.addEventListener("focus", function () {
      setTimeout(function () {
        var stage = el("remote-stage");
        if (stage) { stage.scrollIntoView({ block: "nearest" }); }
        syncViewportHeight();
      }, 150);
    });
  }
  if (kb) {
    kb.addEventListener("focus", function () {
      setTimeout(function () {
        var stage = el("remote-stage");
        if (stage) { stage.scrollIntoView({ block: "nearest" }); }
        syncViewportHeight();
      }, 150);
    });
  }
  if (!img) { return; }

  var dragStart = null;
  var dragged = false;

  img.addEventListener("pointerdown", function (event) {
    event.preventDefault();
    if (nativeFullscreen() || pseudoFullscreen()) { hideFullscreenControls(); }
    blurLocalInputs();
    if (selectMode) {
      selecting = true;
      selectionStart = mapPoint(event);
      selectionClientStart = { x: event.clientX, y: event.clientY };
      updateSelectionBox(event.clientX, event.clientY);
      try { img.setPointerCapture(event.pointerId); } catch (err) { /* ignore */ }
      return;
    }
    dragStart = { x: event.clientX, y: event.clientY };
    dragged = false;
    try { img.setPointerCapture(event.pointerId); } catch (err) { /* ignore */ }
  });
  img.addEventListener("pointermove", function (event) {
    if (selecting) {
      event.preventDefault();
      updateSelectionBox(event.clientX, event.clientY);
      return;
    }
    if (!dragStart) { return; }
    var dx = event.clientX - dragStart.x;
    var dy = event.clientY - dragStart.y;
    if (Math.abs(dx) + Math.abs(dy) < 10) { return; }
    if (!dragged) { blurKeyboard(); }
    dragged = true;
    var point = mapPoint(event);
    jsonPost("api/remote/scroll", {
      x: point.x,
      y: point.y,
      deltaX: -dx * 1.6,
      deltaY: -dy * 1.6
    }).catch(function () {});
    dragStart = { x: event.clientX, y: event.clientY };
  });
  img.addEventListener("pointerup", function (event) {
    event.preventDefault();
    if (selecting) {
      var end = mapPoint(event);
      var start = selectionStart;
      clearSelectionBox();
      if (!start) { return; }
      jsonPost("api/remote/select", {
        x1: start.x,
        y1: start.y,
        x2: end.x,
        y2: end.y
      }).then(function (data) {
        if (data && data.text) {
          showCopyPanel(data.text);
        } else {
          setStatus(t("remoteSelectEmpty"));
        }
      }).catch(function () {
        setStatus(t("remoteSelectEmpty"));
      });
      return;
    }
    dragStart = null;
    if (dragged) { dragged = false; return; }
    var point = mapPoint(event);
    jsonPost("api/remote/click", { x: point.x, y: point.y, button: "left" }).then(function () {
      setTimeout(checkRemoteFocus, 180);
    }).catch(function () {});
  });
  img.addEventListener("pointercancel", function () {
    clearSelectionBox();
    dragStart = null;
    dragged = false;
  });
  img.addEventListener("wheel", function (event) {
    event.preventDefault();
    blurLocalInputs();
    var point = mapPoint(event);
    jsonPost("api/remote/scroll", {
      x: point.x,
      y: point.y,
      deltaX: event.deltaX,
      deltaY: event.deltaY
    }).catch(function () {});
  }, { passive: false });

  if (kb) {
    kb.addEventListener("input", function () {
      var value = kb.value;
      kb.value = "";
      if (value) { jsonPost("api/remote/text", { text: value }).catch(function () {}); }
    });
    kb.addEventListener("keydown", function (event) {
      var special = {
        Enter: 13, Backspace: 8, Tab: 9, Escape: 27, Delete: 46,
        ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40,
        Home: 36, End: 35, PageUp: 33, PageDown: 34
      };
      if (special[event.key]) {
        event.preventDefault();
        sendKey(event.key, event.code, special[event.key]);
      }
    });
  }
}

function poll() {
  if (!alive) { return; }
  controller = new AbortController();
  frameRequest(seq, controller.signal).then(function (data) {
    if (!alive) { return; }
    if (data.__status === 403 || data.error === "gateway_only") {
      showPlaceholder(t("remoteGatewayOnly"), true);
      setStatus("");
      alive = false;
      return;
    }
    if (data.width) { state.width = data.width; }
    if (data.height) { state.height = data.height; }
    if (data.seq) { seq = data.seq; }
    if (data.url) {
      state.url = data.url;
      var input = el("remote-url");
      if (input && document.activeElement !== input) { input.value = data.url; }
    }
    if (data.data) {
      var img = el("remote-screen");
      if (img) {
        img.src = "data:image/jpeg;base64," + data.data;
        img.hidden = false;
        showPlaceholder("");
      }
    }
    if (data.status === "starting") {
      showPlaceholder(t("remoteStarting"));
      setStatus(t("remoteStarting"));
    } else if (data.status === "error") {
      showPlaceholder(data.error || t("remoteFailed"), true);
      setStatus("");
      alive = false;
      return;
    } else if (data.status === "ready") {
      if (data.data) { setStatus(data.loading ? t("remoteLoading") : ""); }
      else { showPlaceholder(t("remoteLoading")); }
      if (pendingUrl) {
        var target = pendingUrl;
        pendingUrl = "";
        var input = el("remote-url");
        if (input) { input.value = target; }
        setStatus(t("remoteLoading"));
        jsonPost("api/remote/navigate", { url: target }).catch(function () {});
      }
    }
    timer = setTimeout(poll, data.data ? 40 : 140);
  }).catch(function (err) {
    if (!alive || (err && err.name === "AbortError")) { return; }
    showPlaceholder(t("remoteOffline"), true);
    setStatus("");
    timer = setTimeout(poll, 1600);
  });
}

["fullscreenchange", "webkitfullscreenchange"].forEach(function (name) {
  document.addEventListener(name, function () {
    if (nativeFullscreen() || pseudoFullscreen()) {
      showFullscreenControls();
    } else {
      hideFullscreenControls();
    }
    updateFullscreenButton();
  });
});

export function renderRemote(ctx) {
  return '' +
    '<div class="remote-page">' +
      '<div class="remote-toolbar">' +
        '<button class="icon-btn" type="button" data-action="remote-back" title="' + esc(t("remoteBack")) + '">' + icon("back") + "</button>" +
        '<button class="icon-btn" type="button" data-action="remote-forward" title="' + esc(t("remoteForward")) + '">' + icon("forward") + "</button>" +
        '<button class="icon-btn" type="button" data-action="remote-reload" title="' + esc(t("remoteReload")) + '">' + icon("refresh") + "</button>" +
        '<div class="remote-address">' +
          '<input class="input remote-url" id="remote-url" type="text" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="http://192.168.4.4/">' +
          '<button class="btn btn-primary btn-sm" type="button" data-action="remote-go">' + esc(t("remoteGo")) + "</button>" +
        "</div>" +
        '<button class="icon-btn" type="button" data-action="remote-keyboard" title="' + esc(t("remoteKeyboard")) + '">' + icon("edit") + "</button>" +
        '<button class="icon-btn" type="button" data-action="remote-select" title="' + esc(t("remoteSelect")) + '">' + icon("select") + "</button>" +
        '<button class="icon-btn" type="button" data-action="remote-external" title="' + esc(t("remoteExternal")) + '">' + icon("external") + "</button>" +
        '<button class="icon-btn" type="button" data-action="remote-home" title="' + esc(t("remoteHome")) + '">' + icon("home") + "</button>" +
        '<button class="icon-btn" type="button" data-action="remote-fullscreen" title="' + esc(t("remoteFullscreen")) + '">' + icon("expand") + "</button>" +
        '<button class="icon-btn" type="button" data-action="remote-normal" title="' + esc(t("remoteNormal")) + '">' + icon("desktop") + "</button>" +
      "</div>" +
      '<div class="remote-stage" id="remote-stage">' +
        '<img id="remote-screen" class="remote-screen" alt="' + esc(t("remoteTitle")) + '" draggable="false" hidden>' +
        '<div class="remote-placeholder" id="remote-placeholder"><span class="spinner"></span><p>' + esc(t("remoteStarting")) + "</p></div>" +
        '<div class="remote-status" id="remote-status" hidden></div>' +
        '<div class="remote-fs-controls" id="remote-fs-controls">' +
          '<button class="icon-btn" type="button" data-action="remote-exit-fullscreen" title="' + esc(t("remoteExitFullscreen")) + '">' + icon("compress") + "</button>" +
          '<button class="icon-btn" type="button" data-action="remote-fs-back" title="' + esc(t("remoteBack")) + '">' + icon("back") + "</button>" +
          '<button class="icon-btn" type="button" data-action="remote-fs-home" title="' + esc(t("remoteHome")) + '">' + icon("home") + "</button>" +
          '<button class="icon-btn" type="button" data-action="remote-fs-keyboard" title="' + esc(t("remoteKeyboard")) + '">' + icon("edit") + "</button>" +
          '<button class="icon-btn" type="button" data-action="remote-fs-select" title="' + esc(t("remoteSelect")) + '">' + icon("select") + "</button>" +
        "</div>" +
        '<button class="remote-fs-handle" type="button" data-action="remote-fs-toggle" title="' + esc(t("remoteFullscreenControls")) + '">' + icon("compress") + "</button>" +
        '<div class="remote-select-box" id="remote-select-box" hidden></div>' +
        '<div class="remote-copy-panel" id="remote-copy-panel" hidden>' +
          '<div class="remote-copy-card">' +
            '<h3>' + esc(t("remoteCopyTitle")) + '</h3>' +
            '<textarea id="remote-copy-text" readonly spellcheck="false"></textarea>' +
            '<p class="remote-copy-status" id="remote-copy-status"></p>' +
            '<div class="remote-copy-actions">' +
              '<button class="btn btn-primary btn-sm" type="button" data-action="remote-copy-apply">' + esc(t("remoteCopy")) + "</button>" +
              '<button class="btn btn-ghost btn-sm" type="button" data-action="remote-copy-close">' + esc(t("remoteCopyClose")) + "</button>" +
            "</div>" +
          "</div>" +
        "</div>" +
      "</div>" +
      '<textarea id="remote-keyboard" class="remote-keyboard" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="' + esc(t("remoteKeyboard")) + '"></textarea>' +
      '<p class="remote-hint">' + esc(t("remoteHint")) + "</p>" +
    "</div>";
}

export function startRemote() {
  stopRemote();
  var img = el("remote-screen");
  if (!img) { return; }
  alive = true;
  seq = 0;
  state.width = 1280;
  state.height = 800;
  state.url = "";
  pendingUrl = "";
  try {
    pendingUrl = sessionStorage.getItem("fnb.remote.pending") || "";
    if (pendingUrl) { sessionStorage.removeItem("fnb.remote.pending"); }
  } catch (err) { pendingUrl = ""; }
  var input = el("remote-url");
  if (input && pendingUrl) { input.value = pendingUrl; }
  bindViewportHeight();
  syncViewportHeight();
  bindControls();
  resetViewport();
  poll();
}

export function stopRemote() {
  alive = false;
  clearTimeout(timer);
  timer = 0;
  document.body.classList.remove("keyboard-open");
  document.body.classList.remove("remote-pseudo-fullscreen");
  hideFullscreenControls();
  selectMode = false;
  selecting = false;
  selectionStart = null;
  selectionClientStart = null;
  var selectBox = el("remote-select-box");
  if (selectBox) { selectBox.hidden = true; }
  var copyPanel = el("remote-copy-panel");
  if (copyPanel) { copyPanel.hidden = true; }
  var stageEl = el("remote-stage");
  if (stageEl) { stageEl.classList.remove("is-selecting"); }
  if (document.fullscreenElement && document.exitFullscreen) {
    document.exitFullscreen().catch(function () {});
  }
  if (controller) {
    try { controller.abort(); } catch (err) { /* ignore */ }
    controller = null;
  }
}
