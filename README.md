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

3. 提交、推送，Actions 两分钟内重建成站：

   ```bash
   git add -A && git commit -m "add: ..." && git push
   ```

## 本地看

```bash
npm install
npm run import   # 首次，或库里有新片
npm run build
npx serve _site  # 或 python3 -m http.server -d _site 4173
```

## 结构

```
photos/<类>/<年>/      母版，进仓库（2420 长边以内的 JPEG）
data/categories.json   类名、slug、简介、顺序——改这里就改了站上的文字
tools/import.mjs       从 iCloud 库导入母版
tools/build.mjs        出四档 WebP、LQIP、主色、清单、静态页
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
