# Memory Test Challenge MVP + GA4 验收报告

**日期：** 2026-12-10  
**分支：** `cursor/memory-test-challenge-mvp-3982`  
**部署状态：** 仅推送功能分支；**未合并 main、未部署生产**（推送 main 会自动部署）

---

## 最新清理轮（DeepSeek 复审残留）

| 项 | 结论 |
| --- | --- |
| M-2 GA4 零泄漏断言 | **已补全**：abort 路径记录 `blocked_ga` / `blocked_script`；`requestfinished` 检测 collect+script；fulfill 探针只走 `requestfinished`（不在 route 里记账），证明断言可失败；从不 `continue` 到生产 GA4 |
| L-8 单测 | **已补全**：加载产品 `lr-share.js` + `lr-analytics.js`；去掉恒真断言与本地逻辑副本 |
| 中途清空 hash | **已修复**：取消 flash/input 定时器，退出后不再回显 “Your turn!” |
| e2e 稳定性 | 连续 12 次（串行+并行）全过 |
| SEO | 相对 `origin/main` title/meta/canonical/H1/JSON-LD/sitemap/robots 无差异 |

---

## 测试结果（当前）

| 套件 | 结果 |
| --- | --- |
| `npm run check` | 通过 |
| `node scripts/memory-challenge-unit-test.js` | 通过（产品 codec + LRAnalytics 归因） |
| `node scripts/memory-challenge-e2e.mjs` | **75 passed, 0 failed**（含 mid-game hash clear、GA requestfinished 正负探针） |
| e2e ×12（4 serial + 8 parallel） | **12/12 PASS** |
| `node scripts/memory-challenge-cross-browser.mjs` | Chromium 桌面 / Pixel 7 / iPhone 13 / Firefox / WebKit |
| GA4 | abort：`unblocked_collect=0`、`unblocked_script=0`，且 `blocked_ga`/`blocked_script` > 0；探针：`requestfinished` 可检出 script+collect（本地 fulfill，零生产流量） |

---

## 约束保持

- 练习分不能生成公平挑战链接
- 客户端成绩未验证免责声明保留（self-reported）
- 挑战在浏览器本地、无服务端排行榜（MVP）
- 自动化测试拦截 GA4/GTM，不向 `G-M7ZMBBB3WB` 发送测试流量
- 不改 SEO 静态内容（title/meta/canonical/heading/JSON-LD/sitemap/robots）

---

## SEO / 性能（相对 `origin/main`）

| 项 | 结果 |
| --- | --- |
| URL / Title / Meta Description / robots / og | 无差异 |
| H1–H3 / Canonical / JSON-LD | 无差异 |
| sitemap.xml / robots.txt | 无差异 |
| 新增 JS+CSS | **24004 bytes**（&lt; 25KB） |

---

## 部署确认

- PR #1 保持 **open / unmerged**
- **未** push `main`，**未**触发生产自动部署
