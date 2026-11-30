#!/usr/bin/env bash
# 发布：构建 _site，再把产物强推到 gh-pages 分支（GitHub Pages 从那里读）
set -euo pipefail
cd "$(dirname "$0")/.."

npm run build

tmp=$(mktemp -d)
git -C "$tmp" init -q -b gh-pages
cp -R _site/. "$tmp"/
: > "$tmp/.nojekyll"
git -C "$tmp" add -A
git -C "$tmp" -c user.name="$(git config user.name)" -c user.email="$(git config user.email)" \
  commit -q -m "deploy $(date '+%Y-%m-%d %H:%M')"
git -C "$tmp" -c http.version=HTTP/1.1 -c http.postBuffer=524288000 \
  push --force "$(git remote get-url origin)" gh-pages
rm -rf "$tmp"
echo "已发布到 gh-pages"
