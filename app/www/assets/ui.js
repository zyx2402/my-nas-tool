/* 飞牛浏览器 · 通用界面组件：图标、提示、对话框、抽屉与多语言填充 */
import { qs, qsa, esc, t, normalizeUrl } from "./core.js";

export function icon(name, cls) {
  return '<svg class="ico ' + (cls || "") + '" aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
}

export function applyI18n(root) {
  qsa("[data-i18n]", root).forEach(function (node) {
    var key = node.getAttribute("data-i18n");
    if (key) { node.textContent = t(key); }
  });
  qsa("[data-i18n-placeholder]", root).forEach(function (node) {
    var key = node.getAttribute("data-i18n-placeholder");
    if (key) { node.setAttribute("placeholder", t(key)); }
  });
  qsa("[data-i18n-title]", root).forEach(function (node) {
    var key = node.getAttribute("data-i18n-title");
    if (key) { node.setAttribute("title", t(key)); }
  });
  qsa("[data-i18n-aria]", root).forEach(function (node) {
    var key = node.getAttribute("data-i18n-aria");
    if (key) { node.setAttribute("aria-label", t(key)); }
  });
}

function dismissToast(node) {
  if (!node || !node.parentNode) { return; }
  node.style.opacity = "0";
  node.style.transform = "translateY(6px)";
  setTimeout(function () {
    if (node.parentNode) { node.parentNode.removeChild(node); }
  }, 220);
}

export function toast(message, kind) {
  var host = qs("#toast-host");
  if (!host) { return; }
  var nodes = Array.prototype.slice.call(host.children);
  var last = nodes[nodes.length - 1];
  if (last && last.getAttribute("data-msg") === String(message)) {
    clearTimeout(last._timer);
    last._timer = setTimeout(function () { dismissToast(last); }, 3200);
    return;
  }
  if (host.children.length >= 3) {
    host.removeChild(host.firstElementChild);
  }
  var node = document.createElement("div");
  node.className = "toast toast-" + (kind || "ok");
  node.setAttribute("data-msg", String(message));
  node.innerHTML = icon(kind === "bad" ? "alert" : (kind === "warn" ? "info" : "check")) +
    "<span>" + esc(message) + "</span>";
  host.appendChild(node);
  node._timer = setTimeout(function () { dismissToast(node); }, 3200);
}

export function openDialog(options) {
  var host = qs("#dialog-host");
  var dialog = document.createElement("dialog");
  dialog.className = "sheet";
  var title = options.title || "";
  var body = options.body || "";
  var foot = options.foot || "";
  dialog.innerHTML =
    '<div class="sheet-card">' +
      '<div class="sheet-head">' +
        '<h2 class="sheet-title">' + esc(title) + "</h2>" +
        '<button class="icon-btn" type="button" data-close aria-label="' + esc(t("close")) + '">' + icon("close") + "</button>" +
      "</div>" +
      '<div class="sheet-body">' + body + "</div>" +
      (foot ? '<div class="sheet-foot">' + foot + "</div>" : "") +
    "</div>";
  host.appendChild(dialog);

  function close(result) {
    if (dialog.open) { dialog.close(); }
    if (typeof options.onClose === "function") { options.onClose(result); }
  }

  dialog.addEventListener("click", function (event) {
    if (event.target === dialog) { close(); }
    var closer = event.target.closest("[data-close]");
    if (closer) { close(); }
  });
  dialog.addEventListener("close", function () {
    if (dialog.parentNode) { dialog.parentNode.removeChild(dialog); }
  });
  dialog.addEventListener("cancel", function (event) {
    event.preventDefault();
    close();
  });

  dialog.showModal();
  if (typeof options.onMount === "function") { options.onMount(dialog, close); }
  var first = dialog.querySelector("input, select, textarea, button:not([data-close])");
  if (first && first.tagName !== "BUTTON") {
    setTimeout(function () { first.focus(); }, 40);
  }
  return { dialog: dialog, close: close };
}

export function sheetMenu(options) {
  return new Promise(function (resolve) {
    var items = (options.items || []).map(function (item) {
      return '<button class="sheet-item" type="button" data-value="' + esc(item.value) + '">' +
        icon(item.icon || "chevron") +
        "<span>" + esc(item.label) + "</span>" +
        (item.hint ? "<small>" + esc(item.hint) + "</small>" : "") +
      "</button>";
    }).join("");
    var body = '<div class="sheet-list">' + items + "</div>";
    var handle = openDialog({
      title: options.title,
      body: body,
      onMount: function (dialog, close) {
        dialog.addEventListener("click", function (event) {
          var btn = event.target.closest("[data-value]");
          if (!btn) { return; }
          close(btn.getAttribute("data-value"));
          resolve(btn.getAttribute("data-value"));
        });
      },
      onClose: function (result) {
        if (result === undefined) { resolve(""); }
      }
    });
    return handle;
  });
}

export function confirmDialog(options) {
  return new Promise(function (resolve) {
    var title = options.title || t("confirm");
    var message = options.message || "";
    var confirmText = options.confirmText || t("confirm");
    var danger = options.danger === true;
    var foot =
      '<button class="btn btn-ghost" type="button" data-act="cancel">' + esc(t("cancel")) + "</button>" +
      '<button class="btn ' + (danger ? "btn-danger" : "btn-primary") + '" type="button" data-act="ok">' + esc(confirmText) + "</button>";
    var handle = openDialog({
      title: title,
      body: '<p class="page-sub">' + esc(message) + "</p>",
      foot: foot,
      onMount: function (dialog, close) {
        dialog.addEventListener("click", function (event) {
          var btn = event.target.closest("[data-act]");
          if (!btn) { return; }
          close(btn.getAttribute("data-act") === "ok");
        });
      },
      onClose: function (result) {
        resolve(result === true);
      }
    });
    return handle;
  });
}

export function bookmarkDialog(item) {
  return new Promise(function (resolve) {
    var editing = !!item;
    var title = editing ? t("edit") : t("addBookmark");
    var nameValue = editing ? item.title : "";
    var urlValue = editing ? item.url : "";
    var body =
      '<form novalidate>' +
        '<div class="form-field">' +
          '<label for="bm-title">' + esc(t("nameLabel")) + "</label>" +
          '<input class="input" id="bm-title" name="title" type="text" maxlength="80" value="' + esc(nameValue) + '" placeholder="' + esc(t("nameLabel")) + '">' +
        "</div>" +
        '<div class="form-field">' +
          '<label for="bm-url">' + esc(t("urlLabel")) + "</label>" +
          '<input class="input" id="bm-url" name="url" type="url" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" value="' + esc(urlValue) + '" placeholder="https://example.com" required>' +
          '<span class="hint">' + esc(t("invalidUrl")) + "</span>" +
        "</div>" +
        '<p class="form-error" data-error role="alert"></p>' +
      "</form>";
    var foot =
      '<button class="btn btn-ghost" type="button" data-act="cancel">' + esc(t("cancel")) + "</button>" +
      '<button class="btn btn-primary" type="button" data-act="save">' + esc(t("save")) + "</button>";
    openDialog({
      title: title,
      body: body,
      foot: foot,
      onMount: function (dialog, close) {
        var form = qs("form", dialog);
        var urlInput = qs("#bm-url", dialog);
        var nameInput = qs("#bm-title", dialog);
        var errorBox = qs("[data-error]", dialog);
        function submit() {
          var url = normalizeUrl(urlInput.value);
          if (!url) {
            errorBox.textContent = t("invalidUrl");
            urlInput.focus();
            return;
          }
          var name = String(nameInput.value || "").trim();
          close({ title: name || url, url: url });
        }
        form.addEventListener("submit", function (event) {
          event.preventDefault();
          submit();
        });
        dialog.addEventListener("click", function (event) {
          var btn = event.target.closest("[data-act]");
          if (!btn) { return; }
          if (btn.getAttribute("data-act") === "save") { submit(); }
          else { close(null); }
        });
        setTimeout(function () {
          if (urlValue) { urlInput.focus(); urlInput.select(); }
          else { urlInput.focus(); }
        }, 60);
      },
      onClose: function (result) {
        resolve(result && result.url ? result : null);
      }
    });
  });
}

export function copyText(text) {
  var value = String(text || "");
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(value).then(function () { return true; }).catch(function () {
      return legacyCopy(value);
    });
  }
  return Promise.resolve(legacyCopy(value));
}

function legacyCopy(value) {
  try {
    var area = document.createElement("textarea");
    area.value = value;
    area.setAttribute("readonly", "readonly");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    document.body.appendChild(area);
    area.select();
    var ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch (err) {
    return false;
  }
}

export function emptyState(iconName, title, sub, actionHTML) {
  return '<div class="empty">' +
    '<span class="empty-icon">' + icon(iconName) + "</span>" +
    '<p class="empty-title">' + esc(title) + "</p>" +
    '<p class="empty-sub">' + esc(sub) + "</p>" +
    (actionHTML || "") +
  "</div>";
}

export function segmented(name, options, current) {
  return '<div class="seg" role="group" data-seg="' + esc(name) + '">' +
    options.map(function (item) {
      var active = String(item.value) === String(current) ? ' data-active="1"' : "";
      return '<button class="seg-btn" type="button" data-action="set-' + esc(name) + '" data-value="' + esc(item.value) + '"' + active + ' aria-pressed="' + (active ? "true" : "false") + '">' +
        esc(item.label) + "</button>";
    }).join("") +
  "</div>";
}
