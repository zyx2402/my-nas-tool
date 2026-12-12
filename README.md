# 浏览器（fn-browser）

> 面向飞牛 fnOS 的自适应浏览器式 Web 门户，内置 Chromium 远程浏览器。  
> **开发者：** [zyx2402](https://github.com/zyx2402)  
> **发布者：** 纯粹小白爱折腾  
> **开源地址：** <https://github.com/zyx2402/my-nas-tool>  
> **Bug 反馈：** 请到 GitHub Issues 提交，附上 fnOS 版本、设备型号、复现步骤和截图。

![版本](https://img.shields.io/badge/version-1.0.0-0f766e)
![平台](https://img.shields.io/badge/fnOS-%E2%89%A5%201.2.0-0ea5e9)
![架构](https://img.shields.io/badge/arch-x86__64-64748b)
![License](https://img.shields.io/badge/license-MIT-16a34a)

---

## 1. 项目简介

**浏览器（fn-browser）** 是一个运行在飞牛 fnOS 上的浏览器式 Web 应用。它不是简单地把一个网址塞进 iframe，而是：

- 打开时自动识别手机、平板、电脑、电视，切换四套布局；
- 提供地址栏、多标签、书签、历史、翻译、排版自检；
- 内置一份 Chromium 136 headless shell，在 NAS 上真实渲染网页，再把画面和输入转发到浏览器；
- 普通模式打不开的内网 IP、禁止嵌入站点、需要完整浏览器能力的页面，可以切到远程模式；
- 远程桌面支持真正全屏、按需弹出手机键盘、新窗口/新标签兼容。

项目面向 **fnOS x86_64**，入口通过 fnOS 网关 iframe 暴露，同时保留 18760 局域网直连入口。

> 本项目与飞牛（fnOS）官方无隶属关系，不代表官方产品。

---

## 2. 功能介绍

### 2.1 终端识别与自适应布局

| 能力 | 说明 |
| --- | --- |
| 多源识别 | UA、Client Hints、屏幕尺寸、触控/指针、DPR、网络、语言、时区综合判断 |
| 四套布局 | 手机底部导航、平板侧边栏、桌面双栏、电视大屏 |
| 安全区 | 适配刘海屏、圆角、底部手势条和横屏 |
| 手动覆盖 | 设置页可强制切换手机/平板/电脑/电视 |
| 旋转策略 | 旋转设备不切换布局，避免横竖屏跳动 |
| 多视口预览 | 设置页可预览手机、平板、桌面尺寸 |

### 2.2 浏览

- 地址栏、多标签、前进/后退/刷新；
- 书签、历史、搜索、导入/导出（JSON）；
- 内网地址自动补 http://；
- HTTPS 下打开 HTTP 页面提示混合内容，可新标签打开；
- 公网域名访问内网 IP 时提示 VPN / 内网穿透；
- 跨站打开 NAS 地址时提示登录 Cookie 限制；
- 禁止嵌入站点不再弹窗/自动外开，空白时用底部通用提示或菜单“新标签打开”。

### 2.3 翻译

- 文本翻译：MyMemory 免费接口，自动检测中英，支持 11 种语言、3000 字符分段；
- 网页翻译：一键打开百度 / Google 翻译页；
- 首页、侧栏和网页菜单均可进入。

### 2.4 排版自检

- 检查横向溢出、文字截断、CJK 字形覆盖、Emoji、触控目标、对比度；
- 检查服务安全响应头；
- 生成可复制的排版报告。

### 2.5 内置远程浏览器

- FPK 自带 Chromium 136 headless shell，在 NAS 上真实渲染；
- 可打开 192.168.x.x、10.x.x.x 等内网地址；
- 远程桌面固定 **1280×800 电脑模式**，不做手机/桌面视口切换；
- 普通模式 / 远程模式可带着当前 URL 互切；
- 远程输入：只有远程 input / textarea / contenteditable 获得焦点时才弹本地键盘；点空白、按钮、拖动滚动会关闭键盘；
- 远程应用兼容：window.open / target=_blank 默认同标签打开；仍新开的目标由 CDP 监听自动切换；“返回远程桌面”优先回上一目标，同标签时 history.back；
- 真正全屏：Fullscreen API 隐藏浏览器与 fnOS 界面；控制条 3.5 秒自动隐藏，只保留右上角小控制柄；不再放 URL 输入/文本，横屏不遮挡桌面图标；
- 触摸选字：工具栏/全屏浮层“选择文字”，拖动后弹出复制面板；服务端用 caretPositionFromPoint + Range 选中，支持跨行/跨元素，复制到本机剪贴板；
- iframe 未授权全屏或浏览器不支持元素全屏时，降级沉浸式并提示用新窗口打开。

### 2.6 fnOS 网关接入

- 应用入口为 iframe 类型；
- gatewayPrefix = /app/fn-browser；
- gatewaySocket = app.sock；
- 外网通过 fnOS 远程访问 Web 界面打开，不依赖局域网 IP；
- 同时监听 TCP 18760，方便局域网直连；
- 远程 API 仅通过 fnOS 网关/Unix socket 开放，TCP 直连默认返回 403；调试可设 FNB_REMOTE_ALLOW_TCP=1。

---

## 3. 运行原理

### 3.1 总体结构

    浏览器（fnOS iframe / 18760）
            │
            ├── app/www          静态前端（HTML/CSS/ES Modules）
            │     ├── app.js     路由、标签、书签、历史、设置
            │     ├── core.js    终端识别、i18n、存储、URL 处理
            │     ├── views.js   首页/书签/历史/翻译/远程/终端/设置
            │     ├── translate.js
            │     ├── remote.js  远程画面、输入、全屏
            │     └── selftest.js
            │
            ├── app/server/server.py   Python 标准库 HTTP 服务
            │     ├── 静态资源 / 子路径 / 网关前缀
            │     ├── /api/config /healthz
            │     └── /api/remote/*   远程浏览器 API
            │
            └── app/browser/headless_shell  Chromium 136
                  └── remote.py 启动 Chromium，通过 CDP 转发画面/输入

### 3.2 终端识别

前端读取 UA、Client Hints、screen、matchMedia、navigator.maxTouchPoints、DPR、语言、时区等信号，按优先级打分，得到 phone/tablet/desktop/tv；用户手动覆盖优先于自动识别。

### 3.3 普通模式

普通模式使用 iframe 加载目标页面，保留多标签；遇到 X-Frame-Options / CSP frame-ancestors 时浏览器会拒绝显示。应用不内置站点名单、不自动 window.open，由用户通过底部提示或菜单手动处理。

### 3.4 远程模式

1. remote.py 启动 headless_shell，开启 --remote-debugging-port；
2. Python 通过 WebSocket 连接 CDP；
3. Page.startScreencast 输出 JPEG 帧，前端轮询 /api/remote/frame；
4. 点击/滚动/键盘通过 Input.dispatchMouseEvent、Input.dispatchKeyEvent、Input.insertText 注入；
5. 输入焦点通过 Runtime.evaluate 检查 document.activeElement，决定是否弹本地键盘；
6. 新窗口/新标签通过 /json/list 发现，CDP 重新连接并切换 screencast；
7. 全屏由前端对 .remote-page 调用 requestFullscreen。

### 3.5 数据存储

- 书签、历史、设置、标签页保存在浏览器 localStorage；
- 远程 Chromium 使用 NAS 上的独立 profile，登录 Cookie 留在 NAS；
- 服务日志写入 TRIM_PKGVAR/fn-browser.log 和 remote-browser.log；
- 不上传书签、历史或设置到任何服务器。

更详细说明见 [运行原理](docs/运行原理.md)。

---

## 4. 运行环境

### 必需

- 飞牛 fnOS **≥ 1.2.0**；
- **x86_64** CPU（内置 Chromium headless shell 仅提供 x86_64）；
- Python 3（fnOS 自带，标准库即可，无需 pip）；
- 至少 **500 MB** 可用空间（安装包约 104 MB，安装后约 314 MB Chromium + 运行数据）；
- 远程模式建议 **2 GB 以上内存**；
- 端口 **18760** 可用；
- 通过 fnOS 网关打开时，需要 fnOS 远程访问/应用中心入口。

### 浏览器

- Android Chrome / Edge、桌面 Chrome / Edge、现代 Safari；
- 真正全屏依赖 Fullscreen API；iOS Safari 不支持普通元素全屏时会降级沉浸式；
- fnOS 将应用放在未授权 fullscreen 的 iframe 中时，会降级并提示用新窗口打开。

### 可选

- 翻译文本使用 MyMemory，需要 NAS 能访问外网；
- 网页翻译跳转百度/Google，需要客户端能访问对应站点；
- FPK Studio（打包用，非运行必需）。

详见 [运行环境](docs/运行环境.md)。

---

## 5. 安装

1. 从 [GitHub Releases](https://github.com/zyx2402/my-nas-tool/releases) 下载 fn-browser-1.0.0.fpk；
2. 飞牛管理后台 → 应用中心 → 手动安装本地包；
3. 选择安装存储卷，确认安装；
4. 从应用中心/桌面打开“浏览器”；
5. 局域网也可直接访问：http://NAS地址:18760/。

> 当前 1.0.0 Release 包已使用 fnOS 开发者证书签名（META-INF/signature.json、META-INF/developer.crt）。源码仓库只包含代码，不包含开发者私钥；自行从源码构建时，如未导入自己的证书则产物未签名，部分 fnOS 版本可能拒绝安装。

### 从源码构建

    cd fn-browser
    ./build.sh              # 需要 fnpack，输出 dist/fn-browser-1.0.0.fpk

首次从 Git 克隆时需要补齐 Chromium：

    ./scripts/fetch-browser.sh

### 使用 FPK Studio 打包

1. 在 fnOS 应用中心安装并启动 **Fpk Studio**；
2. 导入 fn-browser-1.0.0.fpk 或项目目录；
3. 检查 manifest：版本、开发者、发布者、应用说明；
4. 选择平台 all / x86_64，打包；
5. 产物在 FPK Studio 输出目录。

> 1.0.0 Release 包已签名。源码仓库不包含开发者私钥；自行打包时，在 FPK Studio 中导入自己的 .key / .crt 并开启“签名打包”。未导入证书时 FPK Studio 会使用 --nosign，不能提交飞牛应用中心上架。

---

## 6. 使用说明

- **普通模式**：适合普通网站、内网 NAS 管理页、可 iframe 的页面；
- **远程模式**：适合 GitHub、内网 IP、需要完整浏览器的页面；
- **切换**：网页菜单“用远程浏览器打开”/远程页“普通模式”；
- **全屏**：远程工具栏“全屏”；右上角小控制柄点开后退出/后退/回桌面/键盘；
- **键盘**：远程输入框获焦才弹；工具栏键盘按钮可手动打开；
- **书签/历史**：设置页可导出/导入 JSON；
- **翻译**：侧栏“翻译”或网页菜单“翻译此页”。

---

## 7. 安全、隐私与限制

- 远程 Chromium 以应用用户运行，下载被禁用，音频静音，空闲 30 分钟停止；
- 远程 API 默认仅网关/Unix socket 可用；
- 应用不提供绕过 X-Frame-Options / CSP 的代理；
- 翻译文本会发送到 MyMemory，网页翻译会打开第三方站点；
- 远程浏览器中的登录 Cookie 保存在 NAS 的 profile，请自行保护 NAS 账号；
- 不支持文件上传、摄像头/麦克风、系统下载、DRM 视频等完整浏览器能力；
- 仅 x86_64；ARM 设备不可用；
- JPEG 画面转发帧率有限，不适合高帧率视频/游戏；
- 跨域 iframe 内的输入框可能识别不到焦点，可用键盘按钮手动打开。

---

## 8. 免责声明

> 本项目为个人开源项目，按“现状”提供，不提供任何明示或暗示的担保。

1. **无官方关系**：本项目与飞牛（fnOS）官方无隶属、合作或背书关系；名称、商标归各自权利人。
2. **使用风险**：安装、配置、远程浏览、登录第三方站点、暴露端口等行为由使用者自行承担风险。
3. **数据与安全**：请自行备份数据、设置强密码、限制 18760 的公网暴露；远程浏览器可能保留 Cookie/登录态。
4. **合规**：请遵守当地法律、目标网站服务条款、版权与网络安全规定；不得用于未授权访问、爬取、绕过访问控制或侵权。
5. **第三方**：Chromium、MyMemory、百度/Google 翻译等第三方服务的可用性、内容与隐私政策不由本项目控制。
6. **责任限制**：作者与发布者不对因使用或无法使用本项目造成的直接/间接损失、数据丢失、服务中断或法律风险承担责任。
7. **无维护承诺**：不保证持续更新、兼容所有 fnOS 版本或修复所有问题。

完整版见 [免责声明](docs/免责声明.md)。

---

## 9. 开源许可与反馈

- 源码许可：**MIT License**，见 [LICENSE](LICENSE)；
- Chromium 以 BSD 风格许可证分发，见 app/browser/NOTICE.txt；
- 开发者：**zyx2402**；
- 发布者：**纯粹小白爱折腾**；
- 开源地址：<https://github.com/zyx2402/my-nas-tool>；
- Bug / 建议：请提 [GitHub Issue](https://github.com/zyx2402/my-nas-tool/issues)，附 fnOS 版本、设备型号、复现步骤、日志与截图；
- 安全漏洞：请不要公开提 Issue，先通过 GitHub 私信/安全公告联系。

---

## 10. 目录结构

    fn-browser/
    ├── manifest                  fnOS 应用清单
    ├── app/
    │   ├── browser/              Chromium headless shell（Git 中不提交二进制）
    │   ├── server/               Python HTTP / 远程 CDP 服务
    │   ├── ui/config             网关 iframe 入口配置
    │   └── www/                  前端静态资源
    ├── cmd/                      安装/启动/停止/升级脚本
    ├── config/                   权限与资源声明
    ├── wizard/                   安装向导
    ├── docs/                     功能、原理、环境、免责声明、测试报告
    ├── scripts/fetch-browser.sh  下载 Chromium
    ├── tests/smoke.mjs           Playwright 冒烟测试
    ├── build.sh
    └── LICENSE

---

## 11. 测试

- Playwright 冒烟：布局、终端识别、自检、导出、手机/电视、CJK 搜索、长书签；
- 远程：画面、点击、滚动、键盘、全屏、目标切换；
- 详细结果见 [测试报告](docs/测试报告.md)。

---

## 12. 致谢

- 飞牛 fnOS 提供的应用平台；
- Chromium / Playwright；
- MyMemory 翻译接口；
- 所有提交 Issue、PR 和测试反馈的用户。
