#!/usr/bin/env bash
# 回滚：把 gh-pages 退到上 n 次发布（默认 1 次）
# 用法：npm run rollback          ← 回上一版
#       npm run rollback 3        ← 回三次之前
#       npm run rollback 2 --dry  ← 只看，不推
set -euo pipefail
cd "$(dirname "$0")/.."

n=1
dry=0
for a in "$@"; do
  case "$a" in
    --dry|--dry-run) dry=1 ;;
    *[!0-9]*) echo "看不懂这个参数：$a"; exit 1 ;;
    *) n=$a ;;
  esac
done

git config http.version HTTP/1.1
for i in 1 2 3 4 5; do
  git fetch -q origin gh-pages && break || { echo "拉取失败，第 $i 次…"; sleep 5; }
done

cur=$(git rev-parse origin/gh-pages)
target=$(git rev-parse "origin/gh-pages~$n" 2>/dev/null || true)
if [ -z "$target" ]; then
  echo "没有第 $n 次之前的发布可退。最近的几次："
  git log --format='  %h  %ad  %s' --date=format:'%m-%d %H:%M' -n 8 origin/gh-pages
  exit 1
fi

echo "当前：$(git log -1 --format='%h %ad %s' --date=format:'%m-%d %H:%M' "$cur")"
echo "退到：$(git log -1 --format='%h %ad %s' --date=format:'%m-%d %H:%M' "$target")"

if [ "$dry" = "1" ]; then
  echo "（--dry：只看不推）"
  exit 0
fi

for i in 1 2 3 4 5; do
  if git push -q --force origin "$target:refs/heads/gh-pages"; then
    echo "退回去了。反悔就把刚才那版推回来："
    echo "  git push -f origin $cur:refs/heads/gh-pages"
    exit 0
  fi
  echo "推送失败，第 $i 次…"
  sleep 5
done
echo "推不上去，网络问题，过会儿再试。"
exit 1
