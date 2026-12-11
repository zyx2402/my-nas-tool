#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""浏览器静态站点服务：只依赖 Python 标准库，无需 pip 安装任何东西。"""

from __future__ import annotations

import argparse
import functools
import http.server
import json
import os
import signal
import socketserver
import stat
import sys
import threading
import time
import urllib.parse

from remote import REMOTE, is_allowed as remote_allowed

APP_NAME = "fn-browser"
APP_VERSION = "1.0.0"
START_TS = time.time()
LOG_LOCK = threading.Lock()

TEXT_TYPES = {
    "text/html",
    "text/css",
    "text/plain",
    "text/javascript",
    "application/javascript",
    "application/json",
    "application/manifest+json",
    "image/svg+xml",
}

SECURITY_HEADERS = (
    ("Content-Security-Policy",
     "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
     "img-src 'self' data: blob: https:; font-src 'self' data:; "
     "connect-src 'self' https:; frame-src http: https:; worker-src 'self'; "
     "manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; "
     "frame-ancestors 'self'"),
    ("X-Content-Type-Options", "nosniff"),
    ("X-Frame-Options", "SAMEORIGIN"),
    ("Referrer-Policy", "strict-origin-when-cross-origin"),
    ("Permissions-Policy", "geolocation=(), camera=(), microphone=(), payment=()"),
    ("Cross-Origin-Opener-Policy", "same-origin-allow-popups"),
)


class AppHandler(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = APP_NAME + "/" + APP_VERSION
    sys_version = ""

    def version_string(self):
        return self.server_version

    def __init__(self, *args, directory=None, log_path=None, **kwargs):
        self.log_path = log_path
        super().__init__(*args, directory=directory, **kwargs)

    # ---- 基础响应 -----------------------------------------------------

    def _common_headers(self):
        for key, value in SECURITY_HEADERS:
            self.send_header(key, value)

    def guess_type(self, path):
        ctype = super().guess_type(path)
        if ctype in TEXT_TYPES and "charset" not in ctype:
            ctype += "; charset=utf-8"
        return ctype

    def _send_json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self._common_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)
        return None

    def _send_error(self, code, message=""):
        if not message:
            message = {404: "页面不存在", 405: "请求方法不支持"}.get(code, "请求失败")
        body = (
            "<!doctype html><html lang=\"zh-CN\"><meta charset=\"utf-8\">"
            "<title>%d</title><body style=\"font-family:sans-serif;padding:2rem\">"
            "<h1>%d</h1><p>%s</p></body></html>" % (code, code, message)
        ).encode("utf-8")
        self.send_response(code)
        self._common_headers()
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)
        return None

    def send_error(self, code, message=None, explain=None):
        # 覆盖基类实现，避免默认错误页缺少安全响应头
        return self._send_error(code, message or "")

    # ---- 路由 ---------------------------------------------------------

    def _hidden_segment(self, path):
        for segment in path.split("/"):
            if segment.startswith("."):
                return True
        return False

    def _looks_like_document(self, path):
        base = path.rsplit("/", 1)[-1]
        if base.startswith("assets/"):
            return False
        return "." not in base

    def send_head(self):
        parsed = urllib.parse.urlsplit(self.path)
        raw_path = parsed.path or "/"
        if "%00" in raw_path:
            return self._send_error(400)
        path = urllib.parse.unquote(raw_path)

        # fnOS 的 /app/<appname>/ 反向代理可能保留前缀，也可能已经剥掉；
        # 两种都兼容，避免在网关路径下静态资源 404。
        app_prefix = "/app/" + APP_NAME
        if path == app_prefix:
            self.send_response(302)
            self._common_headers()
            self.send_header("Location", app_prefix + "/")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return None
        if path.startswith(app_prefix + "/"):
            path = path[len(app_prefix):]

        if path == "/api/remote/frame":
            if not remote_allowed(self.server):
                return self._send_json({"ok": False, "error": "gateway_only"}, 403)
            query = urllib.parse.parse_qs(parsed.query)
            try:
                since = int((query.get("since") or ["0"])[0])
            except ValueError:
                since = 0
            return self._send_json(REMOTE.frame(since, 1.5))
        if path == "/api/remote/status":
            if not remote_allowed(self.server):
                return self._send_json({"ok": False, "error": "gateway_only"}, 403)
            return self._send_json(REMOTE.status())

        if path == "/healthz":
            return self._send_json({
                "ok": True,
                "app": APP_NAME,
                "version": APP_VERSION,
                "uptime": round(time.time() - START_TS, 1),
            })
        if path == "/api/config":
            return self._send_json({
                "app": APP_NAME,
                "version": APP_VERSION,
                "defaults": {
                    "search": os.environ.get("FNB_SEARCH", "bing"),
                    "theme": os.environ.get("FNB_THEME", "auto"),
                },
            })
        if path.startswith("/api/"):
            return self._send_json({"ok": False, "error": "not_found"}, 404)

        if path.endswith("/"):
            path += "index.html"
        if self._hidden_segment(path):
            return self._send_error(404)

        fpath = self.translate_path(path)
        if os.path.isdir(fpath):
            fpath = os.path.join(fpath, "index.html")
        if not os.path.isfile(fpath):
            if self._looks_like_document(path):
                fpath = os.path.join(self.directory, "index.html")
            if not os.path.isfile(fpath):
                return self._send_error(404)
        return self._serve_file(fpath)

    def _serve_file(self, fpath):
        try:
            handle = open(fpath, "rb")
        except OSError:
            return self._send_error(404)
        try:
            info = os.fstat(handle.fileno())
            if not stat.S_ISREG(info.st_mode):
                handle.close()
                return self._send_error(404)
            etag = '"%x-%x"' % (int(info.st_mtime), info.st_size)
            if self.headers.get("If-None-Match") == etag:
                handle.close()
                self.send_response(304)
                self._common_headers()
                self.send_header("ETag", etag)
                self.end_headers()
                return None
            self.send_response(200)
            self._common_headers()
            self.send_header("Content-Type", self.guess_type(fpath))
            self.send_header("Content-Length", str(info.st_size))
            self.send_header("Last-Modified", self.date_time_string(info.st_mtime))
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            return handle
        except Exception:
            handle.close()
            raise

    def _json_body(self):
        try:
            length = int(self.headers.get("Content-Length", "0") or "0")
        except ValueError:
            length = 0
        if length <= 0 or length > 1048576:
            return None
        try:
            return json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception:
            return None

    def do_POST(self):
        parsed = urllib.parse.urlsplit(self.path)
        path = parsed.path or "/"
        app_prefix = "/app/" + APP_NAME
        if path.startswith(app_prefix + "/"):
            path = path[len(app_prefix):]

        if not path.startswith("/api/remote/"):
            return self._send_error(405)
        if not remote_allowed(self.server):
            return self._send_json({"ok": False, "error": "gateway_only"}, 403)
        if self.headers.get("X-FNB-Remote") != "1":
            return self._send_json({"ok": False, "error": "forbidden"}, 403)
        data = self._json_body()
        if data is None:
            return self._send_json({"ok": False, "error": "bad_json"}, 400)

        try:
            if path == "/api/remote/navigate":
                return self._send_json(REMOTE.navigate(data.get("url", "")))
            if path == "/api/remote/home":
                return self._send_json(REMOTE.go_home())
            if path == "/api/remote/focus":
                return self._send_json(REMOTE.focus_state())
            if path == "/api/remote/resize":
                return self._send_json(REMOTE.resize(data.get("width", 1280), data.get("height", 800), data.get("mobile", False)))
            if path == "/api/remote/select":
                return self._send_json(REMOTE.select_text(data.get("x1", 0), data.get("y1", 0), data.get("x2", 0), data.get("y2", 0)))
            if path == "/api/remote/click":
                return self._send_json(REMOTE.click(data.get("x", 0), data.get("y", 0), data.get("button", "left")))
            if path == "/api/remote/scroll":
                return self._send_json(REMOTE.scroll(data.get("x", 0), data.get("y", 0), data.get("deltaX", 0), data.get("deltaY", 0)))
            if path == "/api/remote/key":
                return self._send_json(REMOTE.key(data.get("key", ""), data.get("code", ""), data.get("keyCode", 0), data.get("type", "keyDown")))
            if path == "/api/remote/text":
                return self._send_json(REMOTE.text(data.get("text", "")))
            if path == "/api/remote/back":
                return self._send_json(REMOTE.back())
            if path == "/api/remote/forward":
                return self._send_json(REMOTE.forward())
            if path == "/api/remote/reload":
                return self._send_json(REMOTE.reload())
            if path == "/api/remote/start":
                REMOTE.start()
                return self._send_json(REMOTE.status())
            if path == "/api/remote/stop":
                REMOTE.stop()
                return self._send_json(REMOTE.status())
            return self._send_json({"ok": False, "error": "not_found"}, 404)
        except Exception as exc:
            return self._send_json({"ok": False, "error": str(exc), "status": "error"}, 500)

    def do_PUT(self):
        self._send_error(405)

    def do_DELETE(self):
        self._send_error(405)

    # ---- 日志 ---------------------------------------------------------

    def log_message(self, fmt, *args):
        client = self.client_address[0] if isinstance(self.client_address, tuple) else str(self.client_address)
        line = "%s - - [%s] %s\n" % (
            client,
            self.log_date_time_string(),
            fmt % args,
        )
        if getattr(self, "log_path", None):
            try:
                with LOG_LOCK:
                    with open(self.log_path, "a", encoding="utf-8") as handle:
                        handle.write(line)
            except OSError:
                pass


class ThreadedServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True
    request_queue_size = 64


class ThreadedUnixServer(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True


def main(argv=None):
    parser = argparse.ArgumentParser(description="浏览器静态服务")
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=18760)
    parser.add_argument("--root", required=True)
    parser.add_argument("--log", default="")
    parser.add_argument("--unix-socket", default="")
    parser.add_argument("--version", action="version", version=APP_VERSION)
    args = parser.parse_args(argv)

    root = os.path.abspath(args.root)
    if not os.path.isfile(os.path.join(root, "index.html")):
        print("站点目录缺少 index.html: " + root, file=sys.stderr)
        return 2

    handler = functools.partial(AppHandler, directory=root, log_path=args.log)
    try:
        httpd = ThreadedServer((args.host, args.port), handler)
    except OSError as exc:
        print("监听 %s:%d 失败: %s" % (args.host, args.port, exc), file=sys.stderr)
        return 3

    unixd = None
    unix_path = ""
    if args.unix_socket:
        unix_path = os.path.abspath(args.unix_socket)
        try:
            os.makedirs(os.path.dirname(unix_path), exist_ok=True)
            if os.path.exists(unix_path):
                os.unlink(unix_path)
            unixd = ThreadedUnixServer(unix_path, handler)
            try:
                os.chmod(unix_path, 0o660)
            except OSError:
                pass
            threading.Thread(
                target=unixd.serve_forever,
                kwargs={"poll_interval": 0.5},
                daemon=True,
            ).start()
        except OSError as exc:
            unixd = None
            print("监听 Unix socket %s 失败: %s" % (unix_path, exc), file=sys.stderr)

    def _shutdown(signum, frame):
        threading.Thread(target=httpd.shutdown, daemon=True).start()
        if unixd is not None:
            threading.Thread(target=unixd.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, _shutdown)
    signal.signal(signal.SIGINT, _shutdown)

    print("fn-browser %s listening on %s:%d%s, root=%s" % (
        APP_VERSION, args.host, args.port,
        (", unix=" + unix_path) if unixd is not None else "",
        root), flush=True)
    if args.log:
        try:
            with open(args.log, "a", encoding="utf-8") as handle:
                handle.write("[%s] server start %s:%d%s\n" % (
                    time.strftime("%Y-%m-%d %H:%M:%S"), args.host, args.port,
                    (" unix=" + unix_path) if unixd is not None else ""))
        except OSError:
            pass

    try:
        httpd.serve_forever(poll_interval=0.5)
    finally:
        try:
            REMOTE.stop()
        except Exception:
            pass
        httpd.server_close()
        if unixd is not None:
            unixd.server_close()
            try:
                os.unlink(unix_path)
            except OSError:
                pass
    print("fn-browser stopped", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
