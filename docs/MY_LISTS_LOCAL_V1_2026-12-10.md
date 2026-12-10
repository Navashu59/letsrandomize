# My Lists Local v1 交付报告

日期：2026-12-10  
分支：`feature/my-lists-local-v1`（独立于 `main`，**未合并、未部署**）  
基线：`origin/main` @ `84ba37d`  
未触碰：`cursor/memory-test-challenge-mvp-3982`、PR #1

## 1. 方案

按产品报告推荐实现 **入口方案 B + 共享组件 C**：

- 在 List Randomizer、Random Team Generator、Spin the Wheel 的输入区注入 `My lists` / `Save list`
- 共享模块：`public/assets/js/lr-lists.js` + `public/assets/css/lr-lists.css`
- **不**新增可索引的 My Lists 页面，不改 sitemap / robots / 主导航

## 2. 功能范围（v1）

| 能力 | 状态 |
| --- | --- |
| 保存 / 命名 / 编辑 / 删除 / 复制名单 | 有 |
| 三工具间载入与重复载入 | 有 |
| 载入 Undo（10 秒） | 有 |
| Team「本次缺席」chips（不写回名单） | 有 |
| Wheel「Remove winner」不写回名单，可 Restore full list | 有 |
| JSON 备份 / 导入（含同名冲突处理） | 有 |
| 存储不可用 / 配额满 / 损坏数据降级提示 | 有 |
| 账号 / 云同步 / 付费 | **不做** |

数据键：`localStorage.lr_lists_v1`（schema `lr.lists` version 1）。名单内容**永不**发送到 GA4。

## 3. 埋点（仅枚举参数）

复用各页已有 `app.js` 的 `App.trackEvent` / `App.trackToolUse`，不重复加载 gtag。

新增事件：`list_saved`、`list_loaded`、`repeat_list_use`、`list_return_visit`、`list_deleted`、`lists_exported`、`lists_imported`、`list_save_failed`、`list_cross_tool_load`。

参数约定：
- `tool_name`：发生该动作的当前工具（保存 / 删除 / 失败 / 回访等统一用这个字段）
- `source_tool` / `target_tool`：仅跨工具载入时使用（名单来源工具 → 当前工具）
- 其余仅为枚举或分桶：`list_size_bucket`、`list_count_bucket`、`has_duplicates`、`save_kind`、`reason`、`import_result`

事件语义（避免留存虚高）：
- `list_saved`：一次真实写盘成功后触发（新建或更新）；打开 New list 草稿、取消、关闭未保存都**不**触发
- `list_loaded`：用户从 My lists 把某名单载入当前工具文本框时触发（含 Undo 窗口开始前）
- `repeat_list_use`（产品里的“list reused”口径）：已载入名单后，用户在该工具内再次实际使用该名单（例如生成结果）时触发；不是每次打开页面都发
- `list_return_visit`：浏览器 `lr_first_seen_at` 已超过 12 小时后，当天第一次成功 `list_loaded` 时触发一次（按日历日去重），用于粗粒度回流，不按每次 load 计数

公共字段仍由 `App.trackEvent` 附加 `is_returning_browser`。名单名、条目、名单 ID **永不**进入 GA4。

Team / Wheel 补上 `tool_used`（此前缺失）。

自动化测试拦截 GA collect，并沿真实 `emitList*` → `App.trackEvent` 调用链断言载荷不含测试名单姓名 / ID。

## 4. SEO

脚本：`npm run test:my-lists-seo`  
对照 `origin/main`：三个工具页的 Title、Meta Description、Canonical、H1–H3、JSON-LD **全部一致**。  
结果：`docs/MY_LISTS_SEO_DIFF_2026-12-10.json`

## 5. 性能（新增字节）

| 资源 | raw | gzip |
| --- | --- | --- |
| `lr-lists.js`（terser） | ~39.2 KB | ~11.0 KB |
| `lr-lists.css`（clean-css） | ~6.6 KB | ~1.8 KB |
| **合计** | ~45.8 KB | **~12.8 KB** |

报告中的「gzip ≤ 8 KB」为估算预算；本 v1 含管理弹窗、导入预览与缺席 UI，实测合计约 12.8 KB gzip。Cloudflare 生产环境另有 Brotli。可读源码在仓库非发布目录 `scripts/lr-lists.src.js`（不进入 `public/`，页面不引用；可用 `npm run build:my-lists` 重新压缩生成 `public/assets/js/lr-lists.js`）。

## 6. 测试

- `npm run test:my-lists`：数据层 / 迁移 / 配额 / 损坏恢复 / 导入 / 隐私参数断言  
- `npm run test:my-lists-seo`：SEO 差分  
- `npm run check`：含上述检查  
- `npm run test:my-lists-e2e`：Playwright，Chromium/Firefox/WebKit × 桌面与移动模拟；**拦截** `G-M7ZMBBB3WB` collect

## 7. 明确未做

- 未合并 `main`，未触发 Cloudflare 生产部署  
- 未修改 PR #1 / memory-test 分支  
- 未做 Team 高级规则、分组历史（报告第 2 批）  
- 未改 Spin the Wheel FAQ 正文（需单独批准）  
- 未改隐私政策正文（现有 Local Storage 段落已覆盖）

## 8. 本地预览

```bash
cd public
python3 -m http.server 8080
# 打开 http://127.0.0.1:8080/tools/list-randomizer/
```

或解压交付的 `public/` 测试包后在同一目录执行上述命令。
