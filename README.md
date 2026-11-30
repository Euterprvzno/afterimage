# 残影 · Afterimage

自己的照片站。静态页，GitHub Pages 托管，没有后台。

线上：<https://euterprvzno.github.io/afterimage/>

## 一张照片怎么上站

1. 从 `The photo i took/03 整合后/` 挑定稿，导入母版（长边 2400、剥 EXIF）：

   ```bash
   npm run import
   ```

2. 要配文就写同名 `.json`（可选）：

   ```json
   { "title": "雨里两个人", "caption": "2017 年，下班路上" }
   ```

3. 提交源码并发布：

   ```bash
   git add -A && git commit -m "add: ..." && git push
   npm run deploy        # 构建 + 把 _site 推到 gh-pages 分支
   ```

## 本地看

```bash
npm install
npm run import   # 首次，或库里有新片
npm run dev      # 构建 + 起在 4173
npm run check    # 只查产物对不对，不发布
```

## 发布与回滚

```bash
npm run deploy        # 构建 → 自检 → 增量推 gh-pages
npm run rollback      # 线上退回上一次发布
npm run rollback 3    # 退回三次之前
npm run rollback 1 --dry   # 只看会退到哪一版，不推
```

发布前会跑两遍检查：`tools/build.mjs` 管照片本身（文件名、年份目录、类别码对不对），
`tools/check.mjs` 管产物（清单条数、变体缺没缺、封面在不在、首页横卷跨没跨年）。
哪样不对就停下不发。命名确实要硬来，构建时加 `--lenient` 能带着问题出站，但别常干。

## 结构

```
photos/<类>/<年>/      母版，进仓库（2420 长边以内的 JPEG）
data/categories.json   类名、slug、简介、顺序——改这里就改了站上的文字
tools/import.mjs       从 iCloud 库导入母版
tools/build.mjs        出四档 WebP、LQIP、主色、清单、分享图、静态页
tools/check.mjs        发布前自检：清单、变体、封面、横卷
tools/deploy.sh        构建 → 自检 → 增量推 _site 到 gh-pages
tools/rollback.sh      把 gh-pages 退回上几次发布
src/                   页面壳与样式脚本
_site/                 构建产物，不进仓库
```

## 加一个分类

1. `data/categories.json` 加一条（slug 用英文小写）
2. `photos/<slug>/<年>/` 放照片
3. `tools/import.mjs` 的 `CATS` 里加目录映射（导入要用）
4. 构建，站上自动出现

## 注意

- 原始 42MP 图不要提交；跑过 `npm run import` 的就是母版。
- EXIF 默认剥掉，包含 GPS；要用相机参数得另做。
- 人像为主体的照片不上站。
- 单文件 GitHub 限 100 MB，母版远低于此；仓库总量建议 1 GB 内。
- 发布不用 Actions：gh 的 token 缺 `workflow` scope，推不动 `.github/workflows/`。
  想让 CI 自动构建，先 `gh auth refresh -s workflow`，再把 `deploy/pages.yml`
  挪回 `.github/workflows/`，并把 Pages 的来源改成 GitHub Actions。
