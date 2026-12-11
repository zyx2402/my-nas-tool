# 自动化测试

本目录的脚本不进入 FPK 安装包，仅用于本地验证。

## 依赖

    npm init -y
    npm i playwright
    npx playwright install chromium

## 运行

先启动应用服务：

    python3 ../app/server/server.py --host 127.0.0.1 --port 18860 --root ../app/www

再运行冒烟测试：

    FNB_BASE=http://127.0.0.1:18860/ node smoke.mjs

## 覆盖范围

- 桌面 1440×900、平板 810×1080、手机 390×664、电视 1920×1080 的布局属性与横向溢出；
- 排版自检失败数为 0；
- 多视口预览的三个 iframe 分别落在 phone / tablet / desktop；
- 中文关键词走搜索引擎而不是被当成域名；
- 320 宽度下的超长书签不撑破页面；
- 导出 JSON 触发下载；
- Service Worker 注册。

测试输出为逐条 PASS，任一断言失败会以非 0 退出。
