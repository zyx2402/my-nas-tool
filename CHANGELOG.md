# 变更记录

## 1.0.0（2026-12-12）首个开源版本

- 首次公开源代码：FNOS 浏览器（fn-browser），appname 保持 fn-browser。
- 终端自动识别：手机 / 平板 / 电脑 / 电视，四套布局与安全区适配。
- 浏览：多标签、书签、历史、内网地址补全、禁止嵌入站点通用提示。
- 翻译：MyMemory 文本翻译 + 百度 / Google 网页翻译入口。
- 内置 Chromium 136 远程浏览器：内网 IP、普通/远程双模式、固定 1280×800 电脑模式。
- 远程输入：仅当远程 input / textarea / contenteditable 获焦时弹本地键盘。
- 远程应用兼容：window.open / target=_blank 同标签打开，新目标 CDP 监听切换。
- 远程真正全屏：Fullscreen API，控制条自动隐藏，只保留右上角小控制柄。
- fnOS 网关 iframe 接入、app.sock、TCP 18760 兼容入口。
