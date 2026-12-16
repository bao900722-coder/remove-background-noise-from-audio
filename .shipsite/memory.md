# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
- 2026-12-15 · 业主提供了 Waffo 店铺 ID：STO_2yqFBZXazy3p8IgBcfcrnX — owner's words: "正式收款用 Waffo 店铺 ID STO_2yqFBZXazy3p8IgBcfcrnX，店铺域名已添加 https://audio.yizuolab.com/，站长确认过。" (from dijiang:turn_40f3e5d6d05c4ddd91a8)

## Never do
_(none yet)_

## Product decisions
- 2026-12-14 · Paywall moments per pricing contract: WaitCompare beside the on-device progress bar after wait_offer_after_seconds=15, OfferCard at the result only for video audio track cleaning (Studio); both have paid_seconds=null so  — why: Pricing contract (monetization/1.3) defines the moments with paid_seconds:null; WaitCompare renders nothing while a side's seconds are unknown, so the honest free-first state is no card, wired to appear on its own once cloud connects. (from run_57aa45aa-f60)

## Open issues
- 2026-12-16 · orq_r9jo2b21lq (站长平台 Bot's 2 daily tasks stopped) runs in the owner's Grok automation, not in this site: no bot or daily-task code exists in worker.mjs/repo (its cron only sweeps abandoned checkouts) and check_site_setup — why: Owner reported the stopped daily tasks on 2026-12-16; a repair run searched the plan, repo and owner accounts, found no such bot anywhere it can operate, and deferred the request rather than inventing an unplanned cron feature. (from run_49eea81f-531)
- 2026-12-15 · Account flow (item [account access]) verified end-to-end: mock e2e on backend/api.mjs passes 21 checks (start 302+state cookie, callback rejects wrong/missing state and never grants from URL, UTF-8 session roundtrip, res — why: Closes the 1101 open-issue verification gap and the post-launch account-access item; nothing in the flow needed a code change. (from run_6f87794b-aec)
- 2026-12-15 · QA keeps finding: commerce:site-payment-redirect: the site's checkout session (GET /api/pay/checkout) did not reach Waffo's hosted checkout (at /api/pay/checkout, HTTP 200): Checkout isn't connected yet The paid plans ar — why: it blocked 2 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 2×] (from run_5b8c06c4-d75)
- 2026-12-15 · Google sign-in 1101 (orq_r1dj3km296) fixed in code: authCallback/readSession in backend/api.mjs now use UTF-8-safe byte-wise base64url (btoa/atob threw InvalidCharacterError on non-Latin1 profile names); only live verifi — why: Owner hit Cloudflare Error 1101 at /api/auth/google/callback after token exchange; node test proved old btoa throws on Chinese payloads and the new encode/decode roundtrips them while decoding legacy ASCII cookies; fix is in the passing build-check commit but  (from run_a250724e-4f1)
- 2026-12-15 · Live payments still OFF: backend/api.mjs /api/pay/* stubs confirmed as the repair target (live GET /api/pay/status → 404; project prj_1e7cccce-c6a correct in all three [vars] tables of wrangler.toml, WAFFO_STORE_ID=STO_2 — why: Repair run 2026-12-15 ended on run budget before any edit: nothing implemented, no secrets piped, no webhook, no catalog changes, nothing deployed. Next payments run: implement handler in backend/api.mjs, then catalog → pipe secrets to production → storeWebhoo (from run_2ad36d40-552)
- 2026-12-15 · Live payments blocked on site code: deployed backend/api.mjs /api/pay/* are stubs — payCheckout/payWebhook return payments_not_configured (guard wants STRIPE_SECRET_KEY/PAYMENT_SECRET_KEY, never Waffo) and /api/pay/statu — why: Repair run 2026-12-15: task's stop-case "handler points elsewhere" verified on the live domain (GET /api/pay/status → 404 not_found; /api/pay/plan → checkout_available:false, provider waffo). Next payments run must first implement the Waffo handler (checkout/s (from run_9e2802b2-278)
- 2026-12-15 · Free-first floor free_first_entry_points: the Google sign-in control waits for the payment platform to connect (P26 hides a CTA into an unfinished flow). components/AccountArea.tsx and /api/auth/* are live and ready; the — why: Repair 2026-12-15: rendering <AccountArea /> at header actions (orq_rullaiuyup) fails every build check while Waffo payments are unconnected; when the platform turns sign-in on, re-add <AccountArea /> in SiteChrome.tsx actions after the header-cta (phone menu  (from run_d037f7c5-d4b)
- 2026-12-15 · Free-first floor free_first_entry_points blocks the owner's Google sign-in button: floor premise is "domain OR Google sign-in OR payment platform not connected", and Waffo payments are unconnected (/api/pay/status → {"er — why: Repair run 2026-12-15: <AccountArea /> rendered in SiteChrome.tsx header actions and verified live (desktop + mobile Playwright), but quick_check/run_build_check fail on the floor at SiteChrome.tsx:46; editing lib/site-config.json freeFirstLaunch does not chan (from run_4c595e30-b0b)
- 2026-12-14 · 谷歌站长（GSC）接入：站点侧已全部就绪（域名 audio.yizuolab.com 已解析上线、sitemap.xml、robots.txt、GA4 G-1G4PDVFC5X 已在生产页加载），等站长本人在 search.google.com/search-console 登录并添加属性；URL 前缀属性可用「Google Analytics」法一键验证（站长需有该 GA4 资源编辑权限），域名属性则把 GSC 给的 DNS TXT  — why: 站长 B1 请求（登录并授权 Google Search Console）只能由站长用其 Google 账号完成，站点侧无法代登录；已连续两个版本被提醒，本版本已备齐站点侧并发给操作说明。 (from run_ced4a036-3f1)
- 2026-12-14 · 本站设计阶段 render_draft 无法出图：站长 Cloudflare 浏览器当日额度耗尽（owner_browser_unavailable:daily_allowance_spent）。首页首屏只经 self_check_draft 静态校验，未经视觉渲染验证，构建阶段需留意首屏布局与状态切换。 — why: render_draft 返回 owner_browser_unavailable:daily_allowance_spent，视觉验收缺口已记录。 (from run_b3744628-e3e-design)

## Lessons
_(none yet)_
