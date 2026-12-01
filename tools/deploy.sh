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

# 连 github.com 的 git 口子都可能不稳：取不到就直接走接口，别卡在这儿
if ! git fetch -q origin gh-pages; then
  echo "取不到 gh-pages（github.com 的 git 不通），改走接口发布"
  node tools/deploy-api.mjs || exit 1
  NO_VERIFY=0
  for a in "${@:-}"; do [ "$a" = "--no-verify" ] && NO_VERIFY=1; done
  if [ "$NO_VERIFY" = 0 ]; then
    sleep 20
    node tools/verify-live.mjs
  fi
  exit 0
fi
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
  pushed=0
  for i in 1 2 3 4 5; do
    if git -C "$WT" push -q origin gh-pages; then
      echo "已发布到 gh-pages"
      pushed=1
      break
    fi
    echo "推送失败，第 $i 次，等 5 秒重试…"
    sleep 5
  done
  # github.com 的 git 口子连不上时，改走 api.github.com
  if [ "$pushed" = 0 ]; then
    echo "git 传不上去，改走接口发布"
    node tools/deploy-api.mjs || exit 1
  fi
fi

git worktree remove --force "$WT"

NO_VERIFY=0
for a in "${@:-}"; do [ "$a" = "--no-verify" ] && NO_VERIFY=1; done
if [ "$NO_VERIFY" = 0 ]; then
  node tools/verify-live.mjs
fi
