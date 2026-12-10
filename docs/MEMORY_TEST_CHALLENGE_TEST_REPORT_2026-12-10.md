# Memory Test Challenge MVP + GA4 测试报告（更新）

**日期：** 2026-12-10  
**分支：** `cursor/memory-test-challenge-mvp-3982`  
**基线提交：** `84ba37dff7fdaa6f90af834bf8114a201d93fb73`  
**本轮修复基于：** `13d03955d6126569517a3bc7b7d1ca3ee4eadf8e`  
**部署状态：** 仅更新功能分支；**未合并 main、未部署生产**

---

## 本轮审查结论（条目 1–4）

### 1. 练习模式分享逻辑 — **已确认有问题并已修复**

**发现：** Retry（`playMode=practice`）结束后仍展示 “Challenge Another Friend”，且 `onChallengeCta` 使用 `lastCompleted`（含练习成绩/同种子）生成 `#c=` 公平挑战链接，练习分可被当作首次公平挑战传播。

**修复：**
- `lastCompleted.eligibleForChallenge = false`（practice）
- 练习结果 UI：隐藏 Challenge Another Friend；保留 Rematch / Retry / Play Again
- `onChallengeCta` 硬拦截练习成绩并发送 `share_cta_blocked`
- 历史记录继续标注 `practice`；Share Score 文案标明 practice，不含挑战 hash
- 正常新挑战（普通局 / 公平挑战局 / Rematch 完成新序列后）仍可生成链接

### 2. GA4 裂变归因 — **已确认有问题并已修复**

**发现：** `lr_share_entry` 写入 `sessionStorage` 后整段会话常驻，后续普通 `test_*` / `tool_used` 也会带 `share_entry=yes`。

**修复：**
- 新增 `clearShareEntry` / `hasShareEntry`
- 退出挑战、Play Again→普通局、无效链接、无 hash 落地时清除
- `trackEvent`：`play_mode=normal` 时绝不附带 `share_entry`
- 挑战 / 练习 / rematch_prep 在归因活跃时可附带

### 3. `share_completed` 语义 — **已明确（代码+文档）**

- `share_completed` = 本地分享或复制成功（`result_kind: local_action`）
- **不代表**好友访问
- 好友打开以 `share_link_opened` 为准

### 4. 无效链接 / 退出 / 普通重开 / 刷新 — **部分不足，已加固**

| 场景 | 原先 | 现在 |
| --- | --- | --- |
| 无效 `#c=` | 降级普通局，但 hash 时机不稳 | hash 轮询 + `hashchange`；清 hash + 清 `share_entry` + toast |
| 退出挑战 | 清 UI/hash，但 `share_entry` 残留 | 同步清除归因 |
| Play Again / 普通重开 | 可能残留挑战上下文与归因 | `leaveToNormalGame` 全清后开普通局 |
| 无 hash 刷新/落地 | 可能继承旧 `share_entry` | 主动清除 |
| 有效挑战刷新 | 正常 | 保持 `share_link_opened` + 横幅 |

---

## 测试结果

| 套件 | 结果 |
| --- | --- |
| `npm run check` | 通过（含 content / generator / engine / memory-challenge unit） |
| `node scripts/memory-challenge-unit-test.js` | 通过（含练习资格、share_entry 策略、hash 剥离） |
| `node scripts/memory-challenge-e2e.mjs` | **49 passed, 0 failed** |

新增/加强用例覆盖：练习 CTA 隐藏与拦截、分享面板不打开、历史 practice 标签、`share_entry` 落地/退出/Play Again/普通事件、无效链接、干净 URL 清归因、GA4 hash 不泄露。

## SEO Diff（相对 `84ba37d`）

Memory / Reaction / CPS / Number Memory / Aim：**Title、Description、H1–H3、Canonical、JSON-LD、正文内链均无变化。**

## GA4 Hash 泄露

拦截 collect / gtag 请求：**未发现 `#c=` / 挑战载荷**；`cleanPageLocation()` 无 hash。

## 本轮修改文件

- `public/assets/js/lr-analytics.js`
- `public/assets/js/lr-share.js`
- `public/tools/memory-test/index.html`
- `public/tools/reaction-time-test/index.html`（cache `?v=20261210b`）
- `public/tools/cps-test/index.html`
- `public/tools/number-memory-test/index.html`
- `public/tools/aim-trainer/index.html`
- `scripts/memory-challenge-unit-test.js`
- `scripts/memory-challenge-e2e.mjs`
- `docs/MEMORY_TEST_CHALLENGE_TEST_REPORT_2026-12-10.md`
- `docs/MEMORY_TEST_CHALLENGE_MVP_2026-12-10.md`（如有同步）

## 产物

- `/opt/cursor/artifacts/letsrandomize-memory-challenge-mvp-public.zip`
- `/opt/cursor/artifacts/mobile-practice-result.png`
- `/opt/cursor/artifacts/desktop-exit-normal.png`
- `/opt/cursor/artifacts/desktop-sender-result.png`
- `/opt/cursor/artifacts/mobile-friend-result.png`
- 本报告：`docs/MEMORY_TEST_CHALLENGE_TEST_REPORT_2026-12-10.md`

## 已知限制（仍成立）

成绩自报可篡改；Web Share 降级复制；GA4 自定义维度未在后台登记；Memory Test 仍处 SEO 观察期，**勿合并 main**。
