# Memory Test Challenge MVP + GA4 验收报告（第 3 轮修复）

**日期：** 2026-12-10  
**分支：** `cursor/memory-test-challenge-mvp-3982`  
**基线提交（main）：** `84ba37dff7fdaa6f90af834bf8114a201d93fb73`  
**上一轮功能提交：** `29190107018aa5b19b499be63d753819e1026ff2`  
**部署状态：** 仅推送功能分支；**未合并 main、未部署生产**（推送 main 会自动部署）

---

## 本轮验收问题与结论

### 1. 跨工具 `share_entry` 污染 — **已修复**

**现象：** 好友在 Memory Test 完成挑战后，同标签页打开 Reaction Time / Number Memory 等页面，其 `test_started` / `test_completed` / `tool_used` 仍带 `share_entry=yes`。

**根因：** `lr_share_entry` 按会话残留；`lr-analytics.js` 仅在 `play_mode === 'normal'` 时排除，而其他技能页多数事件不传 `play_mode`。

**修复：**
- `share_entry` 绑定工具：`lr_share_entry_tool`（仅 `memory_test`）
- 加载非归因工具页时主动 `clearShareEntry`
- `shouldAttachShareEntry`：仅 Memory Test + 挑战相关 `play_mode` / 事件才附带；缺省 `play_mode` 的普通事件不继承
- 非 Memory 技能页的 `test_*` / `tool_used` 默认 `play_mode=normal`

### 2. 刷新重复计数 `share_link_opened` — **已修复**

**现象：** 刷新或新标签重开同一挑战链接，打开次数 1→2→3，夸大裂变转化。

**修复：**
- `localStorage` 记录 `lr_chal_open_<seed_gen>` 打开次数
- 事件增加 `visit_kind`（`unique` | `repeat`）与 `open_count_bucket`
- 总打开、唯一访问、回访可区分；病毒转化应看 `visit_kind=unique`

### 3. 刷新后重新获得「首次公平挑战」资格 — **已修复**

**现象：** 好友完成公平挑战后刷新，再次被当作首次公平挑战，重发 `challenge_started`，成绩可被当作公平结果转发。

**修复：**
- 公平挑战结束后写入 `lr_chal_done_<seed_gen>`
- 再次打开同一链接 → 仅练习模式横幅/CTA；不发 `challenge_started`
- 练习分仍不可生成公平挑战链接（保持上一轮拦截）

### 4. 其他约束 — **保持**

- 练习分不能生成公平挑战链接
- 客户端成绩未验证免责声明保留
- 无服务端（MVP）
- 自动化测试拦截/阻断 GA4，**零未拦截 collect** 发往 `G-M7ZMBBB3WB`
- 粘性顶栏遮挡按钮导致的 e2e 中断：点击前滚出顶栏并 `force` 关键 CTA

---

## 测试结果

| 套件 | 结果 |
| --- | --- |
| `npm run check` | 通过（content / generator / engine / memory-challenge unit） |
| `node scripts/memory-challenge-unit-test.js` | 通过（含跨工具归因、visit_kind、完成后练习资格） |
| `node scripts/memory-challenge-e2e.mjs` | **69 passed, 0 failed** |
| `node scripts/memory-challenge-cross-browser.mjs` | **5/5 通过**（Chromium 桌面、Pixel 7、iPhone 13、Firefox、WebKit） |
| GA4 collect | **unblocked=0**（全部 abort） |

### 回归覆盖（本轮新增）

- 跨页导航后 `share_entry` 清除且事件不污染
- 同浏览器新标签打开 → `visit_kind=repeat`
- 刷新打开计数与完成后练习-only 引导
- 退出挑战 / 无效链接 / 干净 URL 清归因
- 重复挑战（完成后再次打开）不可转发为公平首战

---

## SEO / 性能 / 移动端（相对 `origin/main` = `84ba37d`）

五个技能页（Memory / Reaction / CPS / Number Memory / Aim）静态对比：

| 项 | 结果 |
| --- | --- |
| URL / Title / Meta Description | 无差异 |
| H1–H3 / Canonical / JSON-LD | 无差异 |
| 正文内链（未删除 main 已有链接） | 无差异 |
| 新增 JS+CSS | **24004 bytes**（&lt; 25KB） |

截图见 `artifacts/screenshots/`（桌面发送方、移动好友结果、练习结果、退出普通局、跨浏览器刷新练习态等）。

---

## 本轮修改文件

- `public/assets/js/lr-analytics.js`
- `public/assets/js/lr-share.js`
- `public/assets/css/lr-share.css`
- `public/tools/memory-test/index.html`
- `public/tools/reaction-time-test/index.html`（cache `?v=20261210c`）
- `public/tools/cps-test/index.html`
- `public/tools/number-memory-test/index.html`
- `public/tools/aim-trainer/index.html`
- `scripts/memory-challenge-unit-test.js`
- `scripts/memory-challenge-e2e.mjs`
- `scripts/memory-challenge-cross-browser.mjs`（新增）
- `docs/MEMORY_TEST_CHALLENGE_TEST_REPORT_2026-12-10.md`
- `docs/MEMORY_TEST_CHALLENGE_MVP_2026-12-10.md`

## 产物

- 测试构建包：`artifacts/letsrandomize-memory-challenge-mvp-public.zip`（`public/`）
- E2E JSON：`artifacts/reports/e2e-report.json`
- 跨浏览器 JSON：`artifacts/reports/cross-browser-report.json`
- SEO diff：`artifacts/reports/seo-diff-vs-main.json`

## 部署确认

- PR #1 保持 **open / unmerged**
- **未** push `main`，**未**触发生产自动部署
