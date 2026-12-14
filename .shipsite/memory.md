# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
_(none yet)_

## Never do
_(none yet)_

## Product decisions
- 2026-12-14 · Paywall moments per pricing contract: WaitCompare beside the on-device progress bar after wait_offer_after_seconds=15, OfferCard at the result only for video audio track cleaning (Studio); both have paid_seconds=null so  — why: Pricing contract (monetization/1.3) defines the moments with paid_seconds:null; WaitCompare renders nothing while a side's seconds are unknown, so the honest free-first state is no card, wired to appear on its own once cloud connects. (from run_57aa45aa-f60)

## Open issues
- 2026-12-14 · 谷歌站长（GSC）接入：站点侧已全部就绪（域名 audio.yizuolab.com 已解析上线、sitemap.xml、robots.txt、GA4 G-1G4PDVFC5X 已在生产页加载），等站长本人在 search.google.com/search-console 登录并添加属性；URL 前缀属性可用「Google Analytics」法一键验证（站长需有该 GA4 资源编辑权限），域名属性则把 GSC 给的 DNS TXT  — why: 站长 B1 请求（登录并授权 Google Search Console）只能由站长用其 Google 账号完成，站点侧无法代登录；已连续两个版本被提醒，本版本已备齐站点侧并发给操作说明。 (from run_ced4a036-3f1)
- 2026-12-14 · 本站设计阶段 render_draft 无法出图：站长 Cloudflare 浏览器当日额度耗尽（owner_browser_unavailable:daily_allowance_spent）。首页首屏只经 self_check_draft 静态校验，未经视觉渲染验证，构建阶段需留意首屏布局与状态切换。 — why: render_draft 返回 owner_browser_unavailable:daily_allowance_spent，视觉验收缺口已记录。 (from run_b3744628-e3e-design)

## Lessons
_(none yet)_
