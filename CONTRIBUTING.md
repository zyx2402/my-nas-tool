# 贡献指南

感谢你愿意改进浏览器（fn-browser）。

## 提交 Issue

请附上：

- fnOS 版本、设备型号、CPU 架构；
- 浏览器/客户端版本；
- 复现步骤、预期结果、实际结果；
- 截图或录屏；
- 相关日志：TRIM_PKGVAR/fn-browser.log、TRIM_PKGVAR/remote-browser.log；
- 如果是远程模式，说明是普通模式还是远程模式、是否全屏、是否横屏。

## 提交 PR

1. Fork 仓库并从 main 建分支；
2. 不要提交 app/browser 下的 Chromium 二进制、dist、release、安装包；
3. 前端保持 ES Modules，服务端保持 Python 标准库依赖；
4. 修改后至少运行 tests/smoke.mjs（需要 Playwright）；
5. 说明变更内容、测试方式、是否影响 fnOS 网关/远程 API。

## 安全

不要公开提交安全漏洞；请通过 GitHub 安全公告或私信维护者。
