# @aimcram/dsh-plugin

DeepSeek Harness 插件：把**资料**或**一个主题**生成可直接导入 [AimCram](https://www.aimcram.aimlocal.xyz/) 的学习库。

产物是 `kshare-pack/v1` 包（目录 + ZIP），包含章节、题目、知识图谱和来源，校验通过后可在 AimCram 桌面端直接刷题。同一个包也提供 CLI，两种用法产物完全一致。

[![npm](https://img.shields.io/npm/v/@aimcram/dsh-plugin)](https://www.npmjs.com/package/@aimcram/dsh-plugin)
[![license](https://img.shields.io/npm/l/@aimcram/dsh-plugin)](LICENSE)

## 1. 安装到 DeepSeek Harness

要求 DSH ≥ 0.2.0。

```bash
dsh plugin --profile desktop add @aimcram/dsh-plugin
```

也可以在桌面版 **设置 → 插件 → 安装** 里填 `@aimcram/dsh-plugin`；本地开发则填包根目录：

```bash
dsh plugin --profile desktop add /path/to/aimcram-agent
```

装完**完全退出并重启** Harness，然后：

- 对话里直接说需求，模型会调用对应工具
- 输入 `/`，菜单里出现 `/aimcram`
- 不确定是否装好，发一句「用 study_library_doctor 自检」

从旧包名迁移：

```bash
dsh plugin --profile desktop remove @aimcram/agent
dsh plugin --profile desktop add @aimcram/dsh-plugin
```

## 2. 在 Harness 里使用

最简用法是直接说人话：

```
把 ~/notes/架构.md 生成学习库，主题「系统架构设计」，每节 5 道题
```

需要精确控制时点名工具：

| 工具 | 作用 |
|---|---|
| `study_library_generate` | 生成：本地资料 / 联网主题 / 混合 |
| `study_library_bundle` | 多个学习库打成 ZIP 合集 |
| `study_library_verify` | 校验包或合集 |
| `study_library_doctor` | 检查依赖、OCR、模型与抓取配置 |
| `aimcram_import` | 用户明确要求时，唤起 AimCram 导入 |

### 斜杠命令

```
/aimcram 系统架构设计
```

按联网模式生成，产物写到当前会话目录的 `out/`，不弹权限确认。命令只接受主题；需要指定来源、页数、题量时改用 `study_library_generate`。

### 三种模式

| 模式 | 输入 | 说明 |
|---|---|---|
| `sources` | 文档 / 图片 / 网页链接 | 只整理给定材料 |
| `web` | 一个主题 | 联网检索、抓取、去重、筛选 |
| `combined` | 材料 + 主题 | 先整理材料，再联网补充 |

`sources` 支持本地文件、图片、URL、`text:内联文本`、`@clipboard`；相对路径按会话工作目录解析，省略 `outDir` 时写到 `<会话目录>/out`。生成和打包默认弹一次权限确认，选「允许」即可。

## 3. 集成到 AimCram App

生成的产物就是 App 的学习库包，不需要格式转换。

- **自动导入**：对话里说「把这个学习库导入 AimCram」，插件通过 `aimcram://import?path=<包目录>` 唤起 App
- **手动导入**：AimCram →「导入学习库」→ 选 `out/<slug>-<version>/` 文件夹；合集选 `.zip`

要求 AimCram ≥ 1.0.4（支持 `aimcram://` 协议）。未安装时 `aimcram_import` 只返回官网地址，不会尝试其它打开方式。

下载：[macOS DMG](https://www.aimcram.aimlocal.xyz/AimCram-macos-arm64.dmg) · [Windows ZIP](https://www.aimcram.aimlocal.xyz/AimCram-windows-x64.zip)

## 4. 官网与商店展示

- 官网插件区：<https://www.aimcram.aimlocal.xyz/#agent>
- npm：<https://www.npmjs.com/package/@aimcram/dsh-plugin>
- 源码：<https://github.com/shawnkuku/aimcram-agent>
- DSH 插件商店：dshmarket.com 的数据源是 [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 的 `data/plugins/`；已提交收录条目 [PR #22229](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/22229)，合并后即可在市场中搜索到。仅发布 npm 或添加 `dsh-plugin` topic 不会自动上架

## 5. 用 CLI（可选）

不装插件也能跑，要求 Node.js ≥ 20：

```bash
npx @aimcram/dsh-plugin doctor
npx @aimcram/dsh-plugin generate --topic 系统架构设计 --source ./notes.md --out out
npx @aimcram/dsh-plugin batch ./一年级 --category 一年级 --out out   # 每个文件一个科目
npx @aimcram/dsh-plugin verify out/study-xxxx-1.0.0.zip --strict
```

离线试跑（不调用模型）：

```bash
npx @aimcram/dsh-plugin generate --topic 系统架构设计 \
  --source samples/architecture-notes.md --mock --out out
```

本仓库内开发先 `npm install`，再用 `node cli.mjs ...`。Markdown / TXT 不依赖三方库；PDF / HTML / DOCX 解析需要 `pdfjs-dist` / jsdom / mammoth。

常用参数、交互模式、合集与解包说明见 [docs/USAGE.md](docs/USAGE.md)。

## 6. 环境与排错

```bash
export DEEPSEEK_API_KEY=sk-...                 # 联网模式必需；插件内会复用会话模型
export DEEPSEEK_BASE_URL=https://api.deepseek.com   # 可选
export DEEPSEEK_MODEL=deepseek-chat                 # 可选
```

- 不配 Key 也能用 `--mock` 跑通全链路
- macOS OCR 走系统 Vision，首次运行自动编译并缓存；Linux 需 `tesseract` + 中文语言包
- 扫描版 PDF 只检测文本层，先导出图片走 OCR

| 现象 | 处理 |
|---|---|
| `401` / `402` | Key 无效或余额不足；改用本地资料，或先 `--mock` |
| `LA006` | 搜索无结果；换更具体的主题，或用 `--seed` 指定页面 |
| `LA011` | 抓到的内容不可用；`report.json` 会列出被拒页面原因 |
| `LA017` | 权限未允许；在弹窗中选「允许」后重试 |

## 7. 开发

```bash
npm install
npm test          # 115 项：提取 / 抓取 / 组包 / 三模式 / CLI / DSH 插件
node cli.mjs eval # 提取质量评测
```

插件遵循 DSH 的 Cordis 契约：`export const name` / `export const inject = ['tools']` / `export function apply(ctx)`，用 `ctx.tools.register()` 注册工具，`ctx.inject(['commands'], ...)` 延迟注册斜杠命令；激活阶段不加载第三方 DOM 依赖。

## 8. 发布与上架

npm 发版与 dshmarket 收录是两条独立流程；发版不会自动上架，收录后也不再需要为每个版本重复提交。

### 8.1 发布 npm 新版本

发布只认 tag：`.github/workflows/publish.yml` 在 `vX.Y.Z` tag 上运行测试，校验 tag 与 `package.json` 版本一致后执行 `npm publish`，并创建 GitHub Release。

```bash
cd services/aimcram-agent
npm version minor --no-git-tag-version   # 按变更选择 patch / minor / major
npm test

git add package.json package-lock.json README.md
git commit -m "chore(agent): 发布 v1.1.0"
git push origin main                     # 触发 sync-agent，自动同步到独立仓库

# 等 sync-agent 完成后，在独立仓库的 main 提交上打 tag
git fetch agent
git tag v1.1.0 agent/main
git push agent v1.1.0

npm view @aimcram/dsh-plugin version     # 确认已发布
```

> npm / pnpm 对 24 小时内发布的新版本有安装冷却：`dsh plugin add` 默认会落到满 24 小时的最新版；需要立刻试用时写明确版本号（`@1.1.0`），或加 `--config.minimum-release-age=0`。

### 8.2 上架 dshmarket

[dshmarket.com](https://dshmarket.com/) 读取 [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 的 `data/plugins/` 目录，**不会自动抓取 npm 包**。需要向该仓库提交一个条目文件 `data/plugins/shawnkuku__aimcram-agent.yml`：

```yaml
url: https://github.com/shawnkuku/aimcram-agent
name: shawnkuku/aimcram-agent
category: tools
description:
  en: One-line description ending with a period.
  zh: 一句话中文描述。
```

收录要求：仓库公开满 1 天、带 `dsh-plugin` topic、`package.json` 声明 `dsh.bundle`、代码真实可用。PR 合并后条目长期有效；之后发布 npm 新版本无需重新提交，市场展示的是 npm 最新版。

当前收录条目：[PR #22229](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/22229)。

## License

[MIT](LICENSE)
