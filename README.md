# 残影 · Afterimage

自己的照片站。静态页，GitHub Pages 托管，没有后台。

线上：<https://euterprvzno.github.io/afterimage/>

## 一条命令

```bash
npm run update
```

导入新母版 → 构建 → 自检 → 推线上，四步串好；哪步挂了就停在那儿，后面不跑。

清单文件名自带内容版本（`data/photos-<hash>.json`）：GitHub Pages 的 CDN 不看查询串，
只有换路径才真换，这样改完文案立刻生效，不会被旧清单糊弄。

只做增量：母版没变的照片不重压，LQIP/主色走缓存（`.cache/build-cache.json`），
`_site` 里的旧变体按需清。加一张新片的实际耗时基本就是"导入一张 + 压四个尺寸 + 推送"。

| 场景 | 用时 |
|---|---|
| 什么都没变，整条跑一遍 | 约 8 秒（大头是 gh-pages 那趟 fetch/push） |
| 冷启动，43 张全压一遍（webp + avif 各六档） | 约 30 秒 |
| 已有产物，只改文案/样式 | 0.1 秒构建 + 推送 |

每档同时出 **webp** 和 **avif**：支持 avif 的浏览器走 avif（同样画质小四成），
其余退回 webp。`_site` 目前 65 MB（webp 43 + avif 22）。

## 新片入库（02 → 03 → 站上）

```bash
# 1. 先看：把一批候选拼成联系表，比一张张点开快得多
npm run sheet -- "<照片库>/02 已处理-未整合/2026-11-30" /tmp/sheets/batch --cols 4 --per 12

# 2. 定：挑中的写成 plan.json（src 是 02 里的文件名，cat 用 slug，subject 是原名那段）
#    [ { "src": "FIX_04_DSC00625.jpg", "cat": "nature", "subject": "DSC00625" } ]

# 3. 归档：复制进 03（续号、记账），02 里的过程稿不动
node tools/integrate.mjs plan.json          # 预演，只打印
node tools/integrate.mjs plan.json --run    # 真复制，记进 _整理索引/moves-YYYYMMDD.csv

# 4. 上站
npm run update
```

一批几十张的时候，"定"这一步最费时间，可以拆开并行：把联系表按页分给几个
subagent，各自只回 JSON（`{src, cat, subject}`），合并成 plan.json 再归档。
判据写在提示里：人像为主体不上站、同构图只留一张、两版修图挑白场干净的那版。

## 本地看

```bash
npm install
npm run dev      # 构建 + 起在 4173
npm run check    # 只查产物对不对，不发布
npm run fresh    # 扔掉 _site 和缓存，从头压一遍
npm run layout   # 开 headless Chrome 量版面（先 npm run serve），抓横向溢出
npm run verify   # 发布后核对线上：清单张数、分类计数、指纹资源、抽检大图
```

## 发布与回滚

```bash
npm run deploy        # 构建 → 自检 → 增量推 gh-pages → 核对线上（最多等 3 分钟）
npm run deploy -- --no-build    # 已经构建过，只同步发布
npm run deploy -- --no-verify   # 不等 CDN，发完就走
npm run rollback      # 线上退回上一次发布
npm run rollback 3    # 退回三次之前
npm run rollback 1 --dry   # 只看会退到哪一版，不推
```

发布前会跑两遍检查：`tools/build.mjs` 管照片本身（文件名、年份目录、类别码对不对），
`tools/check.mjs` 管产物（清单条数、变体缺没缺、封面在不在、首页横卷跨没跨年）。
哪样不对就停下不发。命名确实要硬来，构建时加 `--lenient` 能带着问题出站，但别常干。

并行度都可以调：`npm run update -- --jobs 8`（默认 6，导入大图那步内存吃得凶，别开太大）。

## 结构

```
photos/<类>/<年>/      母版，进仓库（2400 长边以内的 JPEG）
data/categories.json   类名、slug、简介、顺序——改这里就改了站上的文字
tools/pipeline.mjs     npm run update 的壳：导入→构建→自检→发布，算各步用时
tools/import.mjs       从 iCloud 库导入母版，并行、增量，顺手清理 03 里已删的
tools/build.mjs        六档 WebP/AVIF、LQIP、主色、清单、分享图、静态页；增量 + 并行
tools/check.mjs        发布前自检：清单、变体、封面、横卷
tools/layout-check.mjs 版面体检：几个宽度下量 scrollWidth，抓横向溢出
tools/integrate.mjs    按 plan.json 把定稿复制进 03 并续号记账
tools/contact-sheet.mjs 把一批照片拼成联系表，挑片用
tools/deploy.sh        增量推 _site 到 gh-pages（可 --no-build）
tools/rollback.sh      把 gh-pages 退回上几次发布
src/                   页面壳与样式脚本
_site/                 构建产物，不进仓库
.cache/                构建缓存（LQIP/主色），不进仓库
```

## 加一个分类

1. `data/categories.json` 加一条（slug 用英文小写）
2. `photos/<slug>/<年>/` 放照片
3. `tools/import.mjs` 的 `CATS` 里加目录映射（导入要用）
4. 构建，站上自动出现

## 加载策略（2026-12 起）

- 图片按场景取档：撒桌 ≤480、相册 ≤960、灯箱 ≤2048（手机 1600）；不按屏宽盲目翻倍。
- Service Worker 两套缓存：外壳（html/css/js/清单）随版本换，图片缓存按内容指纹长期保留——发布不再把图片缓存清空。
- 第二次打开：图片零网络请求（`npm run smoke` 会验这一条）。
- 首跨页图 `fetchpriority=high`，其余 `lazy`。
- 回退链：主图 3 秒没到就换小档，不重试同一条 URL；默认不先去 jsDelivr。

## 四道门（发布前必须全绿）

`npm run check`（清单/文件/文案）、`npm run layout`（横向溢出）、
`npm run smoke`（控制台、资源、灯箱、二次零请求）、`npm run speed`（线上抽样计时）。
`npm run deploy` 会再跑一次 check，并做线上核对。

> 刚发完别立刻跑线上冒烟：Pages 还在构建时资源会短暂 404，等 1–2 分钟再跑，或直接看 `deploy` 自带的线上核对。

## 版本记录

- 2026-12-06 11:41（源码 `5ecbb70`，gh-pages `cd5f566`）：分类页按年份分卷——每卷先一页卷首（年份／张数／三张小样），再进照片页；目次点年份直达该卷，计数器按卷显示（如「2025 卷 · 1 / 2 页」）。43 张、6 类不变；线上核对 43 张／257 变体，抽样 5 张 760 档中位 540ms。详见 `reports/2026-12-06-发布记录.md`。

- 2026-12-06：SW 双缓存、首跨页 high、清单 `schema:1`、新增 smoke/speed 两道门、三条工作流（编辑链/巡检/提案）。
- 2026-12-05：第三轮筛片，55 → 43 张；自然封面换 DSC00673。
- 2026-12-03：图片加载优化（档位收敛、撒桌两段式、3 秒退档、Service Worker、debug 面板）。

## 注意

- 原始 42MP 图不要提交；跑过 `npm run import` 的就是母版。
- EXIF 默认剥掉，包含 GPS；要用相机参数得另做。
- 人像为主体的照片不上站。
- 单文件 GitHub 限 100 MB，母版远低于此；仓库总量建议 1 GB 内。
- 发布不用 Actions：gh 的 token 缺 `workflow` scope，推不动 `.github/workflows/`。
  想让 CI 自动构建，先 `gh auth refresh -s workflow`，再把 `deploy/pages.yml`
  挪回 `.github/workflows/`，并把 Pages 的来源改成 GitHub Actions。
