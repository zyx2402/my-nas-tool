# -*- coding: utf-8 -*-
"""内置远程浏览器：在 NAS 上运行 headless Chromium，通过 CDP 转发画面和输入。"""
from __future__ import annotations

import base64
import json
import os
import platform
import re
import shutil
import socket
import struct
import subprocess
import threading
import time
import urllib.parse
import urllib.request

APP_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WIDTH = 1280
HEIGHT = 800
IDLE_SECONDS = 1800

OPEN_SAME_TAB = "(function () {\n  var rawOpen = window.open;\n  window.open = function (url, name, features) {\n    if (url) {\n      try { window.location.assign(url); } catch (err) { window.location.href = url; }\n      return window;\n    }\n    return rawOpen.apply(window, arguments);\n  };\n  document.addEventListener(\"click\", function (event) {\n    var link = event.target && event.target.closest ? event.target.closest('a[target=\"_blank\"], a[target=\"_new\"]') : null;\n    if (link && link.href) {\n      event.preventDefault();\n      window.location.assign(link.href);\n    }\n  }, true);\n})();"


def _var_dir():
    value = os.environ.get("FNB_VAR") or os.path.join(APP_ROOT, "var")
    os.makedirs(value, exist_ok=True)
    return value


def _binary():
    explicit = os.environ.get("FNB_REMOTE_BIN", "").strip()
    candidates = []
    if explicit:
        candidates.append(explicit)
    candidates.append(os.path.join(APP_ROOT, "browser", "headless_shell"))
    for name in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome"):
        found = shutil.which(name)
        if found:
            candidates.append(found)
    for path in candidates:
        if path and os.path.isfile(path) and os.access(path, os.X_OK):
            return path
    return ""


def _free_port():
    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    sock.close()
    return port


def _recv_exact(sock, size):
    data = b""
    while len(data) < size:
        chunk = sock.recv(size - len(data))
        if not chunk:
            raise EOFError("socket closed")
        data += chunk
    return data


class CDP:
    """最小 WebSocket 客户端 + Chrome DevTools Protocol 调用。"""

    def __init__(self, ws_url, on_event=None):
        parsed = urllib.parse.urlsplit(ws_url)
        host = parsed.hostname
        port = parsed.port or 80
        path = parsed.path + (("?" + parsed.query) if parsed.query else "")
        self.sock = socket.create_connection((host, port), timeout=10)
        self.sock.settimeout(10)
        key = base64.b64encode(os.urandom(16)).decode()
        request = (
            "GET %s HTTP/1.1\r\n"
            "Host: %s:%d\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            "Sec-WebSocket-Key: %s\r\n"
            "Sec-WebSocket-Version: 13\r\n"
            "Origin: http://localhost\r\n"
            "\r\n"
        ) % (path, host, port, key)
        self.sock.sendall(request.encode())
        response = b""
        while b"\r\n\r\n" not in response:
            response += self.sock.recv(4096)
        if b" 101 " not in response.split(b"\r\n", 1)[0]:
            raise RuntimeError("CDP handshake failed: " + response.split(b"\r\n", 1)[0].decode("latin1"))

        self.sock.settimeout(None)
        self.on_event = on_event
        self._send_lock = threading.Lock()
        self._id_lock = threading.Lock()
        self._pending_lock = threading.Lock()
        self._pending = {}
        self._responses = {}
        self._next_id = 0
        self._closed = False
        self._reader = threading.Thread(target=self._read_loop, daemon=True)
        self._reader.start()

    def _send_frame(self, opcode, payload):
        mask = os.urandom(4)
        length = len(payload)
        header = bytearray([0x80 | opcode])
        if length < 126:
            header.append(0x80 | length)
        elif length < 65536:
            header.append(0x80 | 126)
            header += struct.pack(">H", length)
        else:
            header.append(0x80 | 127)
            header += struct.pack(">Q", length)
        masked = bytes(byte ^ mask[index % 4] for index, byte in enumerate(payload))
        with self._send_lock:
            if self._closed:
                return
            self.sock.sendall(bytes(header) + mask + masked)

    def _send_json(self, payload):
        self._send_frame(0x1, json.dumps(payload).encode("utf-8"))

    def send_only(self, method, params=None):
        with self._id_lock:
            self._next_id += 1
            message_id = self._next_id
        self._send_json({"id": message_id, "method": method, "params": params or {}})
        return message_id

    def call(self, method, params=None, timeout=15):
        if self._closed:
            raise RuntimeError("CDP closed")
        with self._id_lock:
            self._next_id += 1
            message_id = self._next_id
        event = threading.Event()
        with self._pending_lock:
            self._pending[message_id] = event
        self._send_json({"id": message_id, "method": method, "params": params or {}})
        if not event.wait(timeout):
            with self._pending_lock:
                self._pending.pop(message_id, None)
                self._responses.pop(message_id, None)
            raise TimeoutError("CDP timeout: " + method)
        with self._pending_lock:
            response = self._responses.pop(message_id, {})
        if "error" in response:
            raise RuntimeError(str(response["error"]))
        return response.get("result", {})

    def _read_frame(self):
        first = _recv_exact(self.sock, 2)
        first_byte, second_byte = first[0], first[1]
        opcode = first_byte & 0x0F
        masked = bool(second_byte & 0x80)
        length = second_byte & 0x7F
        if length == 126:
            length = struct.unpack(">H", _recv_exact(self.sock, 2))[0]
        elif length == 127:
            length = struct.unpack(">Q", _recv_exact(self.sock, 8))[0]
        mask = _recv_exact(self.sock, 4) if masked else None
        data = _recv_exact(self.sock, length) if length else b""
        if mask:
            data = bytes(byte ^ mask[index % 4] for index, byte in enumerate(data))
        return bool(first_byte & 0x80), opcode, data

    def _read_loop(self):
        buffer = b""
        buffer_opcode = 0
        while not self._closed:
            try:
                fin, opcode, data = self._read_frame()
            except Exception:
                self._closed = True
                return
            if opcode == 0x8:
                self._closed = True
                return
            if opcode == 0x9:
                try:
                    self._send_frame(0xA, data)
                except Exception:
                    pass
                continue
            if opcode == 0xA:
                continue
            if opcode in (0x1, 0x2):
                buffer = data
                buffer_opcode = opcode
            elif opcode == 0x0:
                buffer += data
            else:
                continue
            if not fin:
                continue
            payload = buffer
            buffer = b""
            if buffer_opcode != 0x1:
                continue
            try:
                message = json.loads(payload.decode("utf-8"))
            except Exception:
                continue
            if "id" in message:
                message_id = message["id"]
                with self._pending_lock:
                    event = self._pending.pop(message_id, None)
                    if event is not None:
                        self._responses[message_id] = message
                if event is not None:
                    event.set()
            elif self.on_event is not None:
                try:
                    self.on_event(message)
                except Exception:
                    pass

    def close(self):
        if self._closed:
            return
        self._closed = True
        try:
            self._send_frame(0x8, b"")
        except Exception:
            pass
        try:
            self.sock.shutdown(socket.SHUT_RDWR)
        except Exception:
            pass
        try:
            self.sock.close()
        except Exception:
            pass


class RemoteBrowser:
    def __init__(self):
        self._lock = threading.RLock()
        self._cond = threading.Condition(self._lock)
        self._proc = None
        self._cdp = None
        self._status = "stopped"
        self._error = ""
        self._url = ""
        self._loading = False
        self._frame = ""
        self._seq = 0
        self._width = WIDTH
        self._height = HEIGHT
        self._mobile = False
        self._port = 0
        self._target_id = ""
        self._home_target_id = ""
        self._previous_target_id = ""
        self._known_targets = set()
        self._monitoring = False
        self._monitor_gen = 0
        self._last_activity = time.time()
        self._starting = False
        self._last_start_error = 0
        threading.Thread(target=self._idle_loop, daemon=True).start()

    def _payload(self):
        return {
            "status": self._status,
            "error": self._error,
            "seq": self._seq,
            "data": self._frame,
            "url": self._url,
            "loading": self._loading,
            "width": self._width,
            "height": self._height,
            "mobile": self._mobile,
        }

    def touch(self):
        self._last_activity = time.time()

    def _on_event(self, message):
        method = message.get("method", "")
        params = message.get("params", {})
        if method == "Page.screencastFrame":
            data = params.get("data", "")
            session_id = params.get("sessionId", "")
            with self._cond:
                self._frame = data
                self._seq += 1
                self._loading = False
                self._cond.notify_all()
            cdp = self._cdp
            if cdp is not None:
                try:
                    cdp.send_only("Page.screencastFrameAck", {"sessionId": session_id})
                except Exception:
                    pass
            return
        if method == "Page.frameNavigated":
            frame = params.get("frame", {})
            if not frame.get("parentId"):
                with self._cond:
                    self._url = frame.get("url", self._url)
                    self._loading = True
                    self._cond.notify_all()
            return
        if method == "Page.navigatedWithinDocument":
            with self._cond:
                self._url = params.get("url", self._url)
                self._cond.notify_all()
            return
        if method == "Page.loadEventFired":
            with self._cond:
                self._loading = False
                self._cond.notify_all()
            return
        if method == "Inspector.targetCrashed":
            with self._cond:
                self._status = "error"
                self._error = "Chromium 页面崩溃"
                self._cond.notify_all()

    def _start_locked(self):
        self._stop_locked()
        if platform.machine() not in ("x86_64", "AMD64", "amd64"):
            raise RuntimeError("内置 Chromium 仅支持 x86_64")
        binary = _binary()
        if not binary:
            raise RuntimeError("未找到内置 Chromium")
        profile = os.path.join(_var_dir(), "remote-profile")
        os.makedirs(profile, exist_ok=True)
        try:
            os.chmod(profile, 0o700)
        except OSError:
            pass
        log_path = os.path.join(_var_dir(), "remote-browser.log")
        log = open(log_path, "ab", buffering=0)
        port = _free_port()
        args = [
            binary,
            "--no-sandbox",
            "--disable-gpu",
            "--disable-dev-shm-usage",
            "--disable-background-networking",
            "--disable-component-update",
            "--disable-sync",
            "--no-first-run",
            "--no-default-browser-check",
            "--password-store=basic",
            "--use-mock-keychain",
            "--hide-scrollbars",
            "--disable-popup-blocking",
            "--mute-audio",
            "--lang=zh-CN",
            "--accept-lang=zh-CN,zh,en",
            "--window-size=%d,%d" % (WIDTH, HEIGHT),
            "--remote-debugging-port=%d" % port,
            "--remote-allow-origins=*",
            "--user-data-dir=" + profile,
            "about:blank",
        ]
        if os.path.basename(binary) not in ("headless_shell",):
            args.insert(1, "--headless=new")
        env = os.environ.copy()
        env["HOME"] = profile
        env["XDG_CONFIG_HOME"] = profile
        env["XDG_CACHE_HOME"] = profile
        self._url = ""
        self._loading = True
        self._error = ""
        try:
            self._proc = subprocess.Popen(
                args,
                stdout=log,
                stderr=log,
                stdin=subprocess.DEVNULL,
                start_new_session=True,
                env=env,
                cwd=APP_ROOT,
            )
        except Exception as exc:
            raise RuntimeError("启动 Chromium 失败: %s" % exc) from exc
        version_url = "http://127.0.0.1:%d/json/version" % port
        version = None
        for _ in range(100):
            if self._proc.poll() is not None:
                raise RuntimeError("Chromium 启动失败，退出码 %s" % self._proc.returncode)
            try:
                version = json.load(urllib.request.urlopen(version_url, timeout=1))
                break
            except Exception:
                time.sleep(0.15)
        if not version:
            raise RuntimeError("Chromium 调试端口未就绪")
        targets = []
        try:
            targets = json.load(urllib.request.urlopen("http://127.0.0.1:%d/json/list" % port, timeout=2))
        except Exception:
            targets = []
        page_targets = [target for target in targets if target.get("type") == "page"]
        target = page_targets[0] if page_targets else None
        if target is None:
            request = urllib.request.Request(
                "http://127.0.0.1:%d/json/new?about:blank" % port,
                method="PUT",
                headers={"Content-Type": "application/json"},
            )
            target = json.load(urllib.request.urlopen(request, timeout=3))
        ws_url = target.get("webSocketDebuggerUrl", "")
        if not ws_url:
            raise RuntimeError("无法连接 Chromium 页面")
        self._port = port
        self._target_id = target.get("id", "")
        self._home_target_id = self._target_id
        self._known_targets = {item.get("id", "") for item in page_targets if item.get("id")}
        self._known_targets.add(self._target_id)
        self._cdp = CDP(ws_url, on_event=self._on_event)
        self._cdp.call("Page.enable", timeout=10)
        self._cdp.call("Runtime.enable", timeout=10)
        try:
            self._cdp.call("Page.addScriptToEvaluateOnNewDocument", {"source": OPEN_SAME_TAB}, timeout=5)
        except Exception:
            pass
        try:
            self._cdp.call("Browser.setDownloadBehavior", {"behavior": "deny"}, timeout=3)
        except Exception:
            pass
        self._cdp.call("Page.startScreencast", {
            "format": "jpeg",
            "quality": 62,
            "maxWidth": WIDTH,
            "maxHeight": HEIGHT,
            "everyNthFrame": 1,
        }, timeout=10)
        self._status = "ready"
        self._monitoring = True
        self._monitor_gen += 1
        threading.Thread(target=self._monitor_loop, args=(self._monitor_gen,), daemon=True).start()

    def _pages(self):
        if not self._port:
            return []
        data = json.load(urllib.request.urlopen(
            "http://127.0.0.1:%d/json/list" % self._port, timeout=2))
        return [item for item in data if item.get("type") == "page" and item.get("webSocketDebuggerUrl")]

    def _monitor_loop(self, generation):
        while True:
            time.sleep(0.6)
            with self._lock:
                if not self._monitoring or generation != self._monitor_gen or self._status != "ready":
                    return
                current = self._target_id
                known = set(self._known_targets)
            try:
                pages = self._pages()
            except Exception:
                continue
            if not pages:
                continue
            ids = {item.get("id", "") for item in pages}
            new_pages = [item for item in pages if item.get("id", "") not in known]
            candidate = None
            if new_pages:
                candidate = new_pages[-1]
            elif current not in ids:
                candidate = pages[0]
            with self._lock:
                self._known_targets.update(ids)
            if candidate is not None and candidate.get("id", "") != current:
                self._switch_target(candidate, current)

    def _switch_target(self, page, old_id, remember=True):
        ws_url = page.get("webSocketDebuggerUrl", "")
        target_id = page.get("id", "")
        if not ws_url or not target_id:
            return
        try:
            new_cdp = CDP(ws_url, on_event=self._on_event)
            new_cdp.call("Page.enable", timeout=10)
            new_cdp.call("Runtime.enable", timeout=10)
            try:
                new_cdp.call("Page.addScriptToEvaluateOnNewDocument", {"source": OPEN_SAME_TAB}, timeout=5)
            except Exception:
                pass
        except Exception:
            return
        with self._lock:
            if self._target_id != old_id:
                try:
                    new_cdp.close()
                except Exception:
                    pass
                return
            old_cdp = self._cdp
            self._cdp = new_cdp
            self._target_id = target_id
            if remember and old_id and old_id != target_id:
                self._previous_target_id = old_id
            self._known_targets.add(target_id)
            self._url = ""
            self._loading = True
            self._frame = ""
            self._seq += 1
            self._cond.notify_all()
        try:
            new_cdp.call("Page.startScreencast", {
                "format": "jpeg",
                "quality": 62,
                "maxWidth": self._width,
                "maxHeight": self._height,
                "everyNthFrame": 1,
            }, timeout=10)
        except Exception:
            pass
        if old_cdp is not None:
            try:
                old_cdp.close()
            except Exception:
                pass

    def go_home(self):
        try:
            pages = self._pages()
        except Exception:
            pages = []
        target = None
        with self._lock:
            previous = self._previous_target_id
        for page in pages:
            if page.get("id") == previous:
                target = page
                break
        if target is None:
            for page in pages:
                if page.get("id") == self._home_target_id:
                    target = page
                    break
        if target is None and pages:
            target = pages[0]
        if target is not None:
            with self._lock:
                current = self._target_id
                cdp = self._cdp
            if target.get("id") != current:
                self._switch_target(target, current, remember=False)
                with self._lock:
                    self._previous_target_id = ""
            elif cdp is not None:
                try:
                    result = cdp.call("Runtime.evaluate", {
                        "expression": "history.length",
                        "returnByValue": True,
                    }, timeout=3)
                    length = result.get("result", {}).get("value", 0)
                    if isinstance(length, int) and length > 1:
                        cdp.call("Runtime.evaluate", {"expression": "history.back()"}, timeout=3)
                except Exception:
                    pass
        return self.status()

    def start(self):
        with self._lock:
            if self._status == "ready" and self._cdp is not None:
                self.touch()
                return
            if self._starting:
                while self._starting:
                    self._cond.wait(0.25)
                return
            if self._status == "error" and time.time() - self._last_start_error < 5:
                return
            self._starting = True
            self._status = "starting"
            self._cond.notify_all()
        try:
            with self._lock:
                self._start_locked()
        except Exception as exc:
            with self._lock:
                self._status = "error"
                self._error = str(exc)
                self._last_start_error = time.time()
                self._cond.notify_all()
            self._stop_process()
        finally:
            with self._cond:
                self._starting = False
                self._cond.notify_all()

    def _stop_process(self):
        cdp = self._cdp
        self._cdp = None
        if cdp is not None:
            try:
                cdp.close()
            except Exception:
                pass
        proc = self._proc
        self._proc = None
        if proc is not None:
            try:
                if proc.poll() is None:
                    os.killpg(os.getpgid(proc.pid), 15)
                    try:
                        proc.wait(timeout=5)
                    except Exception:
                        os.killpg(os.getpgid(proc.pid), 9)
            except Exception:
                pass

    def _stop_locked(self):
        self._monitoring = False
        self._monitor_gen += 1
        self._stop_process()
        self._status = "stopped"
        self._url = ""
        self._loading = False
        self._frame = ""
        self._error = ""
        self._port = 0
        self._target_id = ""
        self._home_target_id = ""
        self._previous_target_id = ""
        self._known_targets = set()
        self._seq += 1
        self._cond.notify_all()

    def stop(self):
        with self._lock:
            self._stop_locked()

    def status(self):
        with self._lock:
            return self._payload()

    def frame(self, since=0, timeout=1.5):
        self.touch()
        with self._lock:
            status = self._status
        if status in ("stopped", "error"):
            self.start()
        with self._cond:
            if self._seq <= since and self._status not in ("starting", "error"):
                self._cond.wait(timeout)
            return self._payload()

    def navigate(self, url):
        value = str(url or "").strip()
        if not re.match(r"^https?://", value, re.I):
            value = "http://" + value
        parsed = urllib.parse.urlsplit(value)
        if parsed.scheme not in ("http", "https") or not parsed.hostname:
            raise ValueError("只支持 http/https 地址")
        with self._lock:
            self.touch()
            cdp = self._cdp
            self._url = value
            self._loading = True
            self._cond.notify_all()
        if cdp is None:
            self.start()
            with self._lock:
                cdp = self._cdp
        if cdp is None:
            raise RuntimeError("远程浏览器未启动")
        cdp.call("Page.navigate", {"url": value}, timeout=20)
        return self.status()

    def resize(self, width, height, mobile=False):
        try:
            width = int(width)
            height = int(height)
        except (TypeError, ValueError):
            raise ValueError("无效的视口尺寸")
        width = max(320, min(1920, width))
        height = max(200, min(1200, height))
        with self._lock:
            cdp = self._cdp
        if cdp is None:
            self.start()
            with self._lock:
                cdp = self._cdp
        if cdp is None:
            raise RuntimeError("远程浏览器未启动")
        cdp.call("Emulation.setDeviceMetricsOverride", {
            "width": width,
            "height": height,
            "deviceScaleFactor": 1,
            "mobile": bool(mobile),
            "screenWidth": width,
            "screenHeight": height,
        }, timeout=10)
        try:
            cdp.call("Emulation.setTouchEmulationEnabled", {
                "enabled": bool(mobile),
                "maxTouchPoints": 5,
            }, timeout=5)
        except Exception:
            pass
        try:
            cdp.call("Page.stopScreencast", timeout=5)
        except Exception:
            pass
        cdp.call("Page.startScreencast", {
            "format": "jpeg",
            "quality": 62,
            "maxWidth": width,
            "maxHeight": height,
            "everyNthFrame": 1,
        }, timeout=10)
        with self._cond:
            self._width = width
            self._height = height
            self._mobile = bool(mobile)
            self._frame = ""
            self._seq += 1
            self._cond.notify_all()
        return self.status()

    def focus_state(self):
        with self._lock:
            cdp = self._cdp
        if cdp is None:
            return {"editable": False}
        try:
            result = cdp.call("Runtime.evaluate", {
                "expression": "(function(){var e=document.activeElement;if(!e)return false;if(e.isContentEditable)return true;var t=e.tagName;if(t==='TEXTAREA')return true;if(t==='INPUT'){var k=(e.type||'text').toLowerCase();return ['text','search','email','password','tel','url','number'].indexOf(k)>=0;}return false;})()",
                "returnByValue": True,
            }, timeout=5)
            value = result.get("result", {}).get("value", False)
        except Exception:
            value = False
        return {"editable": bool(value)}

    def select_text(self, x1, y1, x2, y2):
        with self._lock:
            self.touch()
            cdp = self._cdp
            width = self._width
            height = self._height
        if cdp is None:
            raise RuntimeError("远程浏览器未启动")
        def clamp(value, limit):
            try:
                return max(0.0, min(float(value), float(limit) - 1))
            except (TypeError, ValueError):
                return 0.0
        x1, y1, x2, y2 = clamp(x1, width), clamp(y1, height), clamp(x2, width), clamp(y2, height)
        expression = """(function(x1,y1,x2,y2){
          function pos(x,y){
            if(document.caretPositionFromPoint){var p=document.caretPositionFromPoint(x,y);if(p)return {n:p.offsetNode,o:p.offset};}
            if(document.caretRangeFromPoint){var r=document.caretRangeFromPoint(x,y);if(r)return {n:r.startContainer,o:r.startOffset};}
            return null;
          }
          var a=pos(x1,y1),b=pos(x2,y2);
          if(!a||!b)return "";
          try{
            if(a.n===b.n){if(a.o>b.o){var t=a;a=b;b=t;}}
            else if(a.n.compareDocumentPosition(b.n)&2){var u=a;a=b;b=u;}
            function word(ch){return /[A-Za-z0-9_]/.test(ch);}
            try{
              if(a.n.nodeType===3){var ta=a.n.data;while(a.o>0&&word(ta.charAt(a.o-1)))a.o--;}
              if(b.n.nodeType===3){var tb=b.n.data;while(b.o<tb.length&&word(tb.charAt(b.o)))b.o++;}
            }catch(e){}
            var range=document.createRange();
            range.setStart(a.n,a.o);range.setEnd(b.n,b.o);
            var sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);
            return sel.toString();
          }catch(e){return "";}
        })(%s,%s,%s,%s)""" % (x1, y1, x2, y2)
        result = cdp.call("Runtime.evaluate", {"expression": expression, "returnByValue": True}, timeout=5)
        value = result.get("result", {}).get("value", "")
        return {"ok": True, "text": str(value or ""), "status": "ready"}

    def click(self, x, y, button="left"):
        with self._lock:
            self.touch()
            cdp = self._cdp
        if cdp is None:
            raise RuntimeError("远程浏览器未启动")
        params = {"x": float(x), "y": float(y), "button": button, "clickCount": 1}
        cdp.call("Input.dispatchMouseEvent", dict(params, type="mouseMoved", buttons=0), timeout=5)
        cdp.call("Input.dispatchMouseEvent", dict(params, type="mousePressed", buttons=1), timeout=5)
        cdp.call("Input.dispatchMouseEvent", dict(params, type="mouseReleased", buttons=0), timeout=5)
        return self.status()

    def scroll(self, x, y, delta_x, delta_y):
        with self._lock:
            self.touch()
            cdp = self._cdp
        if cdp is None:
            raise RuntimeError("远程浏览器未启动")
        cdp.call("Input.dispatchMouseEvent", {
            "type": "mouseWheel",
            "x": float(x),
            "y": float(y),
            "deltaX": float(delta_x),
            "deltaY": float(delta_y),
        }, timeout=5)
        return self.status()

    def key(self, key, code="", key_code=0, event_type="keyDown"):
        with self._lock:
            self.touch()
            cdp = self._cdp
        if cdp is None:
            raise RuntimeError("远程浏览器未启动")
        params = {
            "type": event_type,
            "key": key,
            "code": code or key,
            "windowsVirtualKeyCode": int(key_code or 0),
            "nativeVirtualKeyCode": int(key_code or 0),
        }
        if key == "Enter" and event_type != "keyUp":
            params["text"] = "\r"
            params["unmodifiedText"] = "\r"
        cdp.call("Input.dispatchKeyEvent", params, timeout=5)
        return self.status()

    def text(self, value):
        value = str(value or "")
        if not value:
            return self._payload()
        with self._lock:
            self.touch()
            cdp = self._cdp
        if cdp is None:
            raise RuntimeError("远程浏览器未启动")
        cdp.call("Input.insertText", {"text": value}, timeout=5)
        return self.status()

    def _eval(self, expression):
        with self._lock:
            self.touch()
            cdp = self._cdp
        if cdp is None:
            raise RuntimeError("远程浏览器未启动")
        cdp.call("Runtime.evaluate", {"expression": expression, "returnByValue": True}, timeout=5)
        return self.status()

    def back(self):
        return self._eval("history.back()")

    def forward(self):
        return self._eval("history.forward()")

    def reload(self):
        with self._lock:
            self.touch()
            cdp = self._cdp
            self._loading = True
            self._cond.notify_all()
        if cdp is None:
            raise RuntimeError("远程浏览器未启动")
        cdp.call("Page.reload", timeout=10)
        return self.status()

    def _idle_loop(self):
        while True:
            time.sleep(60)
            try:
                with self._lock:
                    if self._status == "ready" and time.time() - self._last_activity > IDLE_SECONDS:
                        self._stop_locked()
            except Exception:
                pass


REMOTE = RemoteBrowser()


def is_allowed(server):
    if os.environ.get("FNB_REMOTE_ALLOW_TCP") == "1":
        return True
    return server.__class__.__name__ == "ThreadedUnixServer"
