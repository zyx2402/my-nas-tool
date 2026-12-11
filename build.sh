#!/bin/bash
# 构建 fn-browser 的 fpk 安装包
set -eu

cd "$(dirname "$0")"

VERSION="$(awk -F'=' '/^version[[:space:]]*=/{gsub(/[[:space:]]/, "", $2); print $2; exit}' manifest)"
if [ -z "$VERSION" ]; then
  echo "无法从 manifest 读取版本号" >&2
  exit 1
fi

if ! command -v fnpack >/dev/null 2>&1; then
  echo "未找到 fnpack，请先安装 fnpack 1.3.x 并放入 PATH" >&2
  exit 1
fi

rm -rf app/server/__pycache__
find app -type d -name __pycache__ -prune -exec rm -rf {} + 2>/dev/null || true
find . -name '.DS_Store' -delete 2>/dev/null || true

mkdir -p dist
rm -f dist/*.fpk dist/*.sha256

SIGN=0
if [ "$#" -gt 0 ] && [ "$1" = "--sign" ]; then
  SIGN=1
fi

cd dist
if [ "$SIGN" -eq 1 ]; then
  echo "使用已导入的开发者证书签名构建..."
  fnpack build -d ..
else
  echo "构建未签名包（仅本地调试，正式分发请先导入证书并用 --sign）..."
  fnpack build --nosign -d ..
fi

cd ..
cp dist/fn-browser.fpk "dist/fn-browser-$VERSION.fpk"
rm -f dist/fn-browser.fpk
( cd dist && sha256sum "fn-browser-$VERSION.fpk" > "fn-browser-$VERSION.fpk.sha256" )

echo "完成: dist/fn-browser-$VERSION.fpk"
echo "SHA256: $(cd dist && cat "fn-browser-$VERSION.fpk.sha256")"
