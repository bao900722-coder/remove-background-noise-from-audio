import { chromium, webkit } from "playwright";
import { writeFileSync, readFileSync } from "node:fs";
import path from "node:path";

const URL0 = process.env.SHIPSITE_URL || "http://localhost:4173";
const BROWSER = process.env.SHIPSITE_BROWSER || "chromium";
const FIX = (() => {
  const raw = process.env.SHIPSITE_FIXTURES;
  if (!raw) return null;
  try {
    return raw.trim().startsWith("{") ? JSON.parse(raw) : JSON.parse(readFileSync(raw, "utf8"));
  } catch (e) {
    console.error("fixture manifest unreadable:", String(e).slice(0, 160));
    return null;
  }
})();
const fixturePath = (tool = "denoise-audio") => {
  const a = FIX && FIX.assignments && FIX.assignments.find((x) => x.tool === tool);
  const f = a ? FIX.fixtures[a.fixture] : null;
  return f ? path.join(process.cwd(), FIX.dir, f.file) : null;
};

const results = { controls: [], downloads: [], share: { ok: true, skipped: true }, realInput: [], overflow: [], consoleErrors: [], failedRequests: [] };
let ok = true;
const fail = (msg) => { ok = false; results.consoleErrors.push("SCRIPT: " + msg); };

function shortWav(seconds = 30, rate = 32000) {
  const n = seconds * rate, data = Buffer.alloc(n * 4);
  for (let i = 0; i < n; i++) {
    const v = Math.round(12000 * Math.sin(2 * Math.PI * 220 * i / rate) + 3000 * Math.sin(2 * Math.PI * 210 * i / rate) * (0.5 + 0.5 * Math.sin(2 * Math.PI * 0.5 * i / rate)));
    data.writeInt16LE(Math.max(-32000, Math.min(32000, v)), i * 4);
    data.writeInt16LE(Math.max(-32000, Math.min(32000, v)), i * 4 + 2);
  }
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + data.length, 4); h.write("WAVE", 8);
  h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

async function driveTool(page, { url, inputSel, outState = "success", timeout = 480000 }) {
  await page.goto(URL0 + url, { waitUntil: "domcontentloaded" });
  return { page };
}

async function pickAndReady(page, sel, file) {
  for (let i = 0; i < 5; i++) {
    await page.setInputFiles(sel, file);
    try {
      await page.waitForSelector('[data-tool-primary]:not([aria-disabled="true"])', { timeout: 20000 });
      return;
    } catch (e) { /* hydration may have swallowed the change event; retry */ }
  }
  throw new Error("primary never became ready after file pick");
}

async function runDenoise(page, file, label, expectDur) {
  const t0 = Date.now();
  await page.goto(URL0 + "/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector('input[data-tool-input="source"]', { timeout: 15000 });
  await pickAndReady(page, 'input[data-tool-input="source"]', file);
  await page.click('[data-tool-primary]');
  await page.waitForSelector('[data-tool-output][data-state="success"]', { timeout: 480000 });
  const secs = (Date.now() - t0) / 1000;
  const durText = await page.textContent('[data-tool-output] .stats dd, [data-tool-output] .result-answer');
  const dl = page.waitForEvent("download", { timeout: 60000 });
  await page.click('[data-tool-output] a.download');
  const download = await dl;
  const fp = path.join(".cache", `den-${label}.wav`);
  await download.saveAs(fp);
  const { readFileSync } = await import("node:fs");
  const buf = readFileSync(fp);
  const riff = buf.subarray(0, 4).toString() === "RIFF" && buf.subarray(8, 12).toString() === "WAVE";
  const dataBytes = buf.readUInt32LE(40);
  const dur = dataBytes / 4 / 32000; // heuristics only; real rate read below
  // read actual rate
  const rate = buf.readUInt32LE(24);
  const ch = buf.readUInt16LE(22);
  const realDur = dataBytes / (rate * ch * 2);
  const durOk = Math.abs(realDur - expectDur) < 5;
  results.downloads.push({ name: "denoise-wav-" + label, ok: riff && durOk, type: "RIFF/WAVE", bytes: buf.length, detail: `${realDur.toFixed(1)}s vs ${expectDur}s` });
  if (!riff || !durOk) fail(`denoise download ${label}: riff=${riff} dur=${realDur}`);
  results.controls.push({ name: "denoise run " + label, ok: true, detail: `result in ${secs.toFixed(0)}s` });
  // play/pause both tracks, seek
  for (const sel of ["[data-play-before]", "[data-play-after]"]) {
    const btn = page.locator(sel).first();
    await btn.scrollIntoViewIfNeeded();
    await btn.click();
    await page.waitForTimeout(700);
    const playing = await btn.evaluate((b) => {
      const a = b.closest(".track")?.querySelector("audio");
      return a ? { paused: a.paused, t: a.currentTime } : null;
    });
    if (!playing || playing.paused || playing.t <= 0) fail(`denoise ${sel} not playing`);
    await btn.click();
    await page.waitForTimeout(300);
    const paused = await btn.evaluate((b) => b.closest(".track")?.querySelector("audio")?.paused);
    if (!paused) fail(`denoise ${sel} did not pause`);
    results.controls.push({ name: "denoise play/pause " + sel, ok: !!playing, detail: JSON.stringify(playing) });
  }
  // seek on the before track
  const seek = page.locator('[data-play-before]').first().locator("..").locator('input[type="range"]').first();
  await seek.focus();
  for (let i = 0; i < 15; i++) await seek.press("ArrowRight");
  const at = await page.evaluate(() => document.querySelector(".track audio")?.currentTime ?? -1);
  results.controls.push({ name: "denoise seek", ok: at > 0.5, detail: "currentTime=" + at });
  if (!(at > 0.5)) fail("denoise seek failed");
  // strength slider if present
  const slider = page.locator('input[type="range"]').first();
  // reset
  const resetBtn = page.locator('[data-tool-output] button:has-text("Start over"), [data-tool-output] button.quiet-reset, [data-tool-output] button.ss-secondary').first();
  if (await resetBtn.count()) { await resetBtn.click(); results.controls.push({ name: "denoise reset", ok: true, detail: "" }); }
  return secs;
}

async function runInvert(page, file, label, expectDur) {
  const t0 = Date.now();
  await page.goto(URL0 + "/audio-invert-online/", { waitUntil: "domcontentloaded" });
  const input = page.locator('input[type="file"]').first();
  await input.setInputFiles(file);
  await page.click('[data-tool-primary]');
  await page.waitForSelector('[data-tool-output]', { timeout: 120000 });
  const secs = (Date.now() - t0) / 1000;
  results.controls.push({ name: "invert run " + label, ok: true, detail: `result in ${secs.toFixed(0)}s` });
  const playBtns = page.locator('[data-tool-output] button[aria-label]');
  const n = await playBtns.count();
  for (let i = 0; i < Math.min(2, n); i++) {
    const b = playBtns.nth(i);
    await b.scrollIntoViewIfNeeded();
    await b.click();
    await page.waitForTimeout(600);
    const st = await b.evaluate((el) => {
      const a = el.closest(".track")?.querySelector("audio");
      return a ? { paused: a.paused, t: a.currentTime, label: el.getAttribute("aria-label") } : null;
    });
    if (!st || st.paused || st.t <= 0) fail(`invert track ${i} not playing`);
    await b.click();
    await page.waitForTimeout(300);
    const paused = await b.evaluate((el) => el.closest(".track")?.querySelector("audio")?.paused);
    if (!paused) fail(`invert track ${i} did not pause`);
    results.controls.push({ name: `invert play/pause ${i}`, ok: !!st && !st.paused, detail: st ? st.label : "" });
  }
  const dl = page.waitForEvent("download", { timeout: 60000 });
  await page.click('[data-tool-output] a[data-download="wav"]');
  const download = await dl;
  const fp = path.join(".cache", `inv-${label}.wav`);
  await download.saveAs(fp);
  const { readFileSync } = await import("node:fs");
  const buf = readFileSync(fp);
  const riff = buf.subarray(0, 4).toString() === "RIFF" && buf.subarray(8, 12).toString() === "WAVE";
  const rate = buf.readUInt32LE(24), ch = buf.readUInt16LE(22);
  const dur = buf.readUInt32LE(40) / (rate * ch * 2);
  const durOk = Math.abs(dur - expectDur) < 5;
  results.downloads.push({ name: "invert-wav-" + label, ok: riff && durOk, type: "RIFF/WAVE", bytes: buf.length, detail: `${dur.toFixed(1)}s` });
  if (!riff || !durOk) fail(`invert download ${label}: riff=${riff} dur=${dur}`);
  const reset = page.locator('[data-tool-output] button.ss-secondary').first();
  if (await reset.count()) await reset.click();
}

async function collectPage(page, route) {
  await page.goto(URL0 + route, { waitUntil: "domcontentloaded" });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (over > 2) { results.overflow.push(route + " +" + over); fail("overflow on " + route); }
}

(async () => {
  writeFileSync(path.join(".cache", "short30.wav"), shortWav());
  const browserType = BROWSER === "webkit" ? webkit : chromium;
  const browser = await browserType.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("Report Only") && !m.text().includes("report-only")) results.consoleErrors.push(m.text().slice(0, 160)); });
  page.on("requestfailed", (r) => { if (r.url().includes(URL0.replace(/^https?:\/\//, "")) && !/^blob:/.test(r.url()) && !/aborted|abort/i.test(r.failure()?.errorText || "")) results.failedRequests.push(r.url().slice(0, 120)); });
  page.on("response", (r) => { if (r.url().startsWith(URL0) && r.status() >= 400) results.failedRequests.push(r.status() + " " + r.url().slice(0, 120)); });

  const real = fixturePath();
  const expectDur = 224; // 3:44 song
  if (real && BROWSER === "chromium") {
    try {
      const secs = await runDenoise(page, real, "real", expectDur);
      results.realInput.push({ tool: "denoise-audio", fixtures: ["come-up-for-air"], ok: true, finished: true, seconds: Math.round(secs), detail: "on-device WAV result + download checked" });
    } catch (e) {
      results.realInput.push({ tool: "denoise-audio", fixtures: ["come-up-for-air"], ok: false, finished: false, detail: String(e).slice(0, 160) });
      fail("denoise real input: " + String(e).slice(0, 200));
    }
    try {
      const secs = await runInvert(page, real, "real", expectDur);
      results.realInput.push({ tool: "invert-polarity", fixtures: ["come-up-for-air"], ok: true, finished: true, seconds: Math.round(secs), detail: "inverted WAV + download checked" });
    } catch (e) {
      results.realInput.push({ tool: "invert-polarity", fixtures: ["come-up-for-air"], ok: false, finished: false, detail: String(e).slice(0, 160) });
      fail("invert real input: " + String(e).slice(0, 200));
    }
    // sample buttons (built-in demo samples)
    for (const [route, sel, outSel] of [["/", '[data-shipsite-sample]', '[data-tool-output][data-state="success"]'], ["/audio-invert-online/", '[data-demo-sample]', '[data-tool-output]']]) {
      try {
        await page.goto(URL0 + route, { waitUntil: "domcontentloaded" });
        await page.click(sel);
        await page.waitForSelector(outSel, { timeout: 240000 });
        results.controls.push({ name: "sample " + route, ok: true, detail: "sample result shown" });
        const reset = page.locator('button.quiet-reset, button.ss-secondary').first();
        if (await reset.count()) await reset.click();
      } catch (e) { fail("sample " + route + ": " + String(e).slice(0, 120)); }
    }
  }

  // short clip run (30s generated WAV) — proves the full loop again quickly
  try { await runDenoise(page, path.join(".cache", "short30.wav"), "short", 30); } catch (e) { fail("denoise short: " + String(e).slice(0, 160)); }

  // all pages overflow check at 1440
  for (const r of ["/", "/audio-invert-online/", "/how-to-remove-background-noise-from-audio/", "/audacity-noise-reduction/", "/remove-background-noise-in-premiere-pro/", "/pricing/", "/refund/", "/terms/", "/cookies/", "/contact/", "/privacy/"]) {
    await collectPage(page, r);
  }
  // contact form
  try {
    await page.goto(URL0 + "/contact/", { waitUntil: "load" });
    await page.fill('form[data-shipsite-contact] input[name="email"]', "qa@example.com");
    await page.fill('form[data-shipsite-contact] textarea[name="message"]', "Automated verify-live check message.");
    await page.click('form[data-shipsite-contact] button[type="submit"]');
    await page.waitForFunction(
      () => /stored|sent|thank|could not|failed/i.test(document.querySelector('[data-shipsite-status]')?.textContent || ""),
      { timeout: 30000 }
    );
    const st = await page.textContent('[data-shipsite-status]');
    results.controls.push({ name: "contact form", ok: /stored|sent|thank/i.test(st || ""), detail: (st || "").slice(0, 80) });
    if (!/stored|sent|thank/i.test(st || "")) fail("contact form status: " + st);
  } catch (e) { fail("contact form: " + String(e).slice(0, 160)); }

  // pricing toggle
  try {
    await page.goto(URL0 + "/pricing/", { waitUntil: "domcontentloaded" });
    const hasCheckout = await page.locator('[data-shipsite-checkout]').count();
    results.controls.push({ name: "pricing checkout links", ok: hasCheckout > 0, detail: hasCheckout + " links" });
    const toggles = page.locator('button:has-text("Yearly"), button:has-text("Annual"), button:has-text("yearly")');
    if (await toggles.count()) { await toggles.first().click(); await page.waitForTimeout(400); results.controls.push({ name: "pricing toggle", ok: true, detail: "switched" }); }
  } catch (e) { fail("pricing: " + String(e).slice(0, 160)); }

  await ctx.close();

  // phone context: core job without GPU APIs
  if (BROWSER === "chromium") {
    const pctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await pctx.addInitScript(() => { try { delete Navigator.prototype.gpu; } catch {} });
    const ppage = await pctx.newPage();
    ppage.on("console", (m) => { if (m.type() === "error" && !m.text().includes("Report Only")) results.consoleErrors.push("PHONE " + m.text().slice(0, 140)); });
    try {
      await runDenoise(ppage, path.join(".cache", "short30.wav"), "phone", 30);
      results.controls.push({ name: "phone denoise", ok: true, detail: "ran without WebGPU" });
    } catch (e) { fail("phone denoise: " + String(e).slice(0, 160)); }
    for (const r of ["/", "/audio-invert-online/", "/pricing/"]) {
      await ppage.goto(URL0 + r, { waitUntil: "domcontentloaded" });
      const over = await ppage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (over > 2) { results.overflow.push("phone " + r + " +" + over); fail("phone overflow " + r); }
    }
    await pctx.close();
  }

  await browser.close();
  console.log("VERIFY_LIVE " + JSON.stringify(results));
  process.exit(ok ? 0 : 1);
})();
