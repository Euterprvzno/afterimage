#!/usr/bin/env bash
# 发布：把 _site 同步到 gh-pages 分支（worktree），只推变更
# 用法：npm run deploy              构建 + 自检 + 发布 + 核对线上
#       npm run deploy -- --no-build  已经构建过/自检过，直接同步发布
#       npm run deploy -- --no-verify 不发完核对（CDN 慢的时候想先走）
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ "${1:-}" != "--no-build" ]]; then
  npm run build
  node tools/check.mjs
fi

WT=".deploy-gh-pages"
git config http.version HTTP/1.1
git config http.postBuffer 524288000

git fetch -q origin gh-pages
git worktree remove --force "$WT" 2>/dev/null || true
rm -rf "$WT"
git worktree add -q -f -B gh-pages "$WT" origin/gh-pages

rsync -a --delete --exclude=.git "$PWD/_site/" "$WT/"
: > "$WT/.nojekyll"

if git -C "$WT" diff --cached --quiet && git -C "$WT" diff --quiet; then
  echo "没有变化，不用发"
else
  git -C "$WT" add -A
  git -C "$WT" -c user.name="$(git config user.name)" -c user.email="$(git config user.email)" \
    commit -q -m "deploy $(date '+%Y-%m-%d %H:%M')"
  # 网络偶尔抽风（HTTP2 framing / connection reset），重试几次
  for i in 1 2 3 4 5; do
    if git -C "$WT" push -q origin gh-pages; then
      echo "已发布到 gh-pages"
      break
    fi
    echo "推送失败，第 $i 次，等 5 秒重试…"
    sleep 5
  done
fi

git worktree remove --force "$WT"

NO_VERIFY=0
for a in "${@:-}"; do [ "$a" = "--no-verify" ] && NO_VERIFY=1; done
if [ "$NO_VERIFY" = 0 ]; then
  node tools/verify-live.mjs
fi
