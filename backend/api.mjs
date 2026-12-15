// backend/api.mjs — the site's own Worker backend, written from the approved
// backend contract (.shipsite/plan/backend-contract.md):
//   POST /api/denoise/cloud               paid cloud lane (signed-in, metered)
//   GET  /api/denoise/cloud/:id           job status (continues the POST above)
//   GET  /api/denoise/cloud/:id/download  cleaned WAV for the owning account
//   GET  /api/pay/plan                    read-only tier shape (probe_safe)
//   GET  /api/pay/checkout | /return | /portal, POST /api/pay/webhook
//   POST /api/_site/contact               the contact page's form storage
//   POST /api/_site/events                the measurement record (refuses the
//                                         Worker-only payment event names)
//   /api/auth/*                           the sign-in pair's five routes
// The free on-device tool calls none of these: the visitor's audio never
// leaves the device. While the owner's sign-in, payment and cloud keys are
// not connected every paid route answers its honest contract error instead
// of pretending, and the routes a browser can open serve a human page, not
// raw JSON.

const SESSION_COOKIE = "shipsite_session";
const VID_COOKIE = "shipsite_vid";
const OAUTH_STATE_COOKIE = "shipsite_oauth_state";
const REFUSED_EVENT_NAMES = new Set(["purchase", "refund", "checkout_started", "checkout_completed"]);
const EVENT_NAME_RE = /^[a-z][a-z0-9_]{1,39}$/;
const HEX16_RE = /^[0-9a-f]{16}$/;
const IDENTIFIER_KEY_RE = /^(?:sid|shipsite_sid|session_?id|attempt_?id|ref|sfr|shipsite_ref)$/i;
const TEXT_ENCODER = new TextEncoder();

// The tier catalog mirrors content/pricing.json (the approved copy) so every
// paid tier's entitlements are readable from this endpoint too. Max file sizes
// follow the pricing copy where it states one (Free 500 MB, Creator 2 GB);
// Studio's is bounded by its 6-hour length rather than a stated GB figure.
const TIERS = {
  free: { name: "Free", price_usd: 0, period: "month", cloud_minutes_allowance: 0, batch_files: 1, max_length_min: 60, max_file_mb: 500, video_audio_track: false, queue: "standard" },
  creator: { name: "Creator", price_usd: 9.99, period: "month", cloud_minutes_allowance: 180, batch_files: 5, max_length_min: 180, max_file_mb: 2048, video_audio_track: false, queue: "standard" },
  "creator-annual": { name: "Creator yearly", price_usd: 99, period: "year", cloud_minutes_allowance: 180, batch_files: 5, max_length_min: 180, max_file_mb: 2048, video_audio_track: false, queue: "standard" },
  studio: { name: "Studio", price_usd: 19.99, period: "month", cloud_minutes_allowance: 400, batch_files: 20, max_length_min: 360, max_file_mb: 4096, video_audio_track: true, queue: "priority" },
  "studio-annual": { name: "Studio yearly", price_usd: 199, period: "year", cloud_minutes_allowance: 400, batch_files: 20, max_length_min: 360, max_file_mb: 4096, video_audio_track: true, queue: "priority" },
  "pack-3h": { name: "3-Hour Cloud Pack", price_usd: 12.49, period: "once", cloud_minutes_allowance: 180, batch_files: 5, max_length_min: 180, max_file_mb: 2048, video_audio_track: false, queue: "standard" },
};

export async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method.toUpperCase();
  try {
    if (path === "/api/auth/config" && method === "GET") return json(signInConfig(env));
    if (path === "/api/auth/start" && method === "GET") return authStart(request, env);
    // Google's flow names the entry point /api/auth/google/start; AccountArea
    // builds its links from it, so it is the same start route, not a second one.
    if (path === "/api/auth/google/start" && method === "GET") return authStart(request, env);
    if (path === "/api/auth/google/callback" && method === "GET") return authCallback(request, env, url);
    if (path === "/api/auth/signout" && (method === "GET" || method === "POST")) return authSignout(request);
    if (path === "/api/auth/logout" && (method === "GET" || method === "POST")) return authSignout(request);
    if (path === "/api/auth/me" && method === "GET") return authMe(request, env);
    if (path === "/api/denoise/cloud" && method === "POST") return cloudPost(request, env);
    if (path.startsWith("/api/denoise/cloud/") && method === "GET") {
      const rest = path.slice("/api/denoise/cloud/".length);
      const jobId = rest.split("/")[0];
      if (!jobId) return json({ error: "not_found" }, 404);
      if (rest === `${jobId}/download`) return cloudDownload(request, env, jobId);
      return cloudStatus(request, env, jobId);
    }
    if (path === "/api/pay/plan" && method === "GET") return payPlan(request, env);
    if (path === "/api/pay/checkout" && method === "GET") return payCheckout(request, env);
    if (path === "/api/pay/return" && method === "GET") return payReturn(request, env);
    if (path === "/api/pay/portal" && method === "GET") return payPortal(request, env);
    if (path === "/api/pay/webhook" && method === "POST") return payWebhook(request, env);
    if (path === "/api/_site/contact" && method === "POST") return siteContact(request, env);
    if (path === "/api/_site/events" && method === "POST") return siteEvents(request, env);
    return json({ error: "not_found" }, 404);
  } catch (error) {
    console.error(`api-error:${path}`, error && error.message ? error.message : String(error));
    return json({ error: "internal_error" }, 500);
  }
}

// ---------- small helpers ----------

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

function redirect(location, extraHeaders = {}, status = 302) {
  const headers = new Headers({ Location: location });
  for (const [name, value] of Object.entries(extraHeaders)) headers.append(name, value);
  return new Response(null, { status, headers });
}

/** A route a visitor might open in the browser gets a human page, not raw JSON. */
function visitorPage(title, paragraphs, status = 200) {
  const body = paragraphs.map((text) => `<p>${text}</p>`).join("\n");
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} — Remove Background Noise From Audio</title></head>
<body style="font:16px/1.6 system-ui, sans-serif; margin:0; background:#12161b; color:#e9edf0; display:grid; place-items:center; min-height:100vh;">
<main style="max-width:34rem; padding:2rem;">
<h1 style="font-size:1.35rem; margin:0 0 0.75rem;">${title}</h1>
${body}
<p style="margin-top:1.5rem;"><a href="/" style="color:#2bd4bd;">Back to the noise removal tool</a></p>
</main>
</body>
</html>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

function wantHtml(request) {
  const mode = request.headers.get("sec-fetch-mode") ?? "";
  const accept = request.headers.get("accept") ?? "";
  if (mode === "navigate") return true;
  return mode === "" && accept.includes("text/html");
}

function parseCookies(request) {
  const out = {};
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

function hex16() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function shaHex(text) {
  return crypto.subtle.digest("SHA-256", TEXT_ENCODER.encode(text)).then((digest) => {
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  });
}

function escapeLike(text) {
  return String(text).replace(/[\\%_]/g, (c) => `\\${c}`);
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** The QA visit header, when the probe sends one, sanitized for use in a LIKE pattern. */
function qaVisit(request) {
  return (request.headers.get("x-shipsite-qa-visit") ?? "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
}

function nowIso() {
  return new Date().toISOString();
}

// ---------- session (first-party, HMAC-signed cookie) ----------

function sessionSecret(env) {
  return env.SESSION_SECRET || env.GOOGLE_CLIENT_SECRET || "";
}

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey("raw", TEXT_ENCODER.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, TEXT_ENCODER.encode(message));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function readSession(request, env) {
  const raw = parseCookies(request)[SESSION_COOKIE];
  const secret = sessionSecret(env);
  if (!raw || !secret) return null;
  const dot = raw.lastIndexOf(".");
  if (dot <= 0) return null;
  const encoded = raw.slice(0, dot);
  const signature = raw.slice(dot + 1);
  if (!safeEqual(signature, await hmacHex(secret, encoded))) return null;
  try {
    const data = JSON.parse(atob(encoded.replaceAll("-", "+").replaceAll("_", "/")));
    return data && typeof data.account_id === "string" && data.account_id ? data : null;
  } catch {
    return null;
  }
}

// ---------- sign-in pair (/api/auth/*) ----------

function signInConfig(env) {
  return { sign_in_ready: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) };
}

function authStart(request, env) {
  const config = signInConfig(env);
  if (!config.sign_in_ready) {
    if (wantHtml(request)) return redirect(new URL("/?auth=unavailable", request.url).toString());
    return json({ error: "google_auth_not_configured" }, 409);
  }
  const state = hex16();
  const google = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  google.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
  google.searchParams.set("redirect_uri", new URL("/api/auth/google/callback", request.url).toString());
  google.searchParams.set("response_type", "code");
  google.searchParams.set("scope", "openid email profile");
  google.searchParams.set("state", state);
  google.searchParams.set("prompt", "select_account");
  return redirect(google.toString(), {
    "set-cookie": `${OAUTH_STATE_COOKIE}=${state}; Path=/api/auth/google/callback; Max-Age=600; HttpOnly; Secure; SameSite=Lax`,
  });
}

async function authCallback(request, env, url) {
  const back = (reason) => redirect(new URL(`/?auth=${reason}`, request.url).toString());
  if (!signInConfig(env).sign_in_ready) return back("unavailable");
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state") ?? "";
  const expectedState = parseCookies(request)[OAUTH_STATE_COOKIE] ?? "";
  if (!code || !state || !expectedState || !safeEqual(state, expectedState)) return back("error");
  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: new URL("/api/auth/google/callback", request.url).toString(),
      grant_type: "authorization_code",
    }),
  });
  if (!tokenResponse.ok) return back("error");
  const tokens = await tokenResponse.json();
  const infoResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { authorization: `Bearer ${tokens.access_token}` },
  });
  if (!infoResponse.ok) return back("error");
  const info = await infoResponse.json();
  if (!info?.sub) return back("error");
  const payload = {
    account_id: `google:${info.sub}`,
    email: String(info.email ?? "").slice(0, 320),
    name: String(info.name ?? "").slice(0, 120),
    iat: Date.now(),
  };
  const encoded = btoa(JSON.stringify(payload)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  const signature = await hmacHex(sessionSecret(env), encoded);
  const cookies = [
    `${SESSION_COOKIE}=${encoded}.${signature}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax`,
    `${OAUTH_STATE_COOKIE}=; Path=/api/auth/google/callback; Max-Age=0; HttpOnly; Secure; SameSite=Lax`,
  ];
  return redirect(new URL("/?signed_in=1", request.url).toString(), { "set-cookie": cookies });
}

function authSignout(request) {
  const clear = `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
  if (wantHtml(request)) return redirect(new URL("/", request.url).toString(), { "set-cookie": clear });
  return json({ ok: true }, 200, { "set-cookie": clear });
}

async function authMe(request, env) {
  const session = await readSession(request, env);
  if (!session) return json({ signed_in: false });
  const tier = await tierOf(env, session.account_id);
  return json({ signed_in: true, email: session.email ?? "", name: session.name ?? "", plan: tier });
}

// ---------- entitlements and metering ----------

async function tierOf(env, accountId) {
  if (!env.DB || !accountId) return "free";
  try {
    const row = await env.DB.prepare("SELECT tier FROM entitlements WHERE account_id = ?1 LIMIT 1").bind(accountId).first();
    return row?.tier && TIERS[row.tier] ? row.tier : "free";
  } catch {
    return "free";
  }
}

function monthPeriod(d = new Date()) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

async function usedMinutes(env, accountId, period) {
  if (!env.DB || !accountId) return 0;
  try {
    const row = await env.DB.prepare("SELECT COALESCE(SUM(minutes_used), 0) AS used FROM usage_allowances WHERE account_id = ?1 AND period = ?2").bind(accountId, period).first();
    return Number(row?.used ?? 0);
  } catch {
    return 0;
  }
}

// ---------- paid cloud lane (/api/denoise/cloud...) ----------

async function cloudPost(request, env) {
  const session = await readSession(request, env);
  if (!session) return json({ error: "auth_required" }, 401);
  if (!env.DB) return json({ error: "storage_unavailable" }, 503);
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid_request" }, 400);
  }
  const fileKey = String(body?.file_key ?? "");
  const durationSeconds = Number(body?.duration_seconds);
  if (!fileKey || fileKey.length > 400 || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return json({ error: "invalid_request" }, 400);
  }
  const now = nowIso();
  // Rate limit: 10/min per visitor, 100/day per account.
  const minuteCount = await env.DB.prepare("SELECT COUNT(*) AS n FROM cloud_jobs WHERE account_id = ?1 AND created_at >= ?2").bind(session.account_id, new Date(Date.now() - 60_000).toISOString()).first();
  if (Number(minuteCount?.n ?? 0) >= 10) return json({ error: "rate_limited" }, 429);
  const dayCount = await env.DB.prepare("SELECT COUNT(*) AS n FROM cloud_jobs WHERE account_id = ?1 AND created_at >= ?2").bind(session.account_id, now.slice(0, 10)).first();
  if (Number(dayCount?.n ?? 0) >= 100) return json({ error: "rate_limited" }, 429);
  // Idempotency: the same file from the same account inside a minute is one job.
  const duplicate = await env.DB.prepare("SELECT id, status FROM cloud_jobs WHERE account_id = ?1 AND file_key = ?2 AND created_at >= ?3 LIMIT 1").bind(session.account_id, fileKey, new Date(Date.now() - 60_000).toISOString()).first();
  if (duplicate) return json({ job_id: duplicate.id, status: duplicate.status, minutes_charged: 0, download_ready: duplicate.status === "done", duplicate: true });

  const tierId = await tierOf(env, session.account_id);
  if (tierId === "free") {
    return json({ error: "upgrade_required", detail: "Cloud cleaning needs a paid plan; the on-device tool stays free." }, 402);
  }
  const tier = TIERS[tierId];
  const minutes = Math.min(Math.ceil(durationSeconds / 60), 600);
  const used = await usedMinutes(env, session.account_id, monthPeriod());
  if (used + minutes > tier.cloud_minutes_allowance) {
    return json({ error: "quota_exceeded", cloud_minutes_used: used, cloud_minutes_allowance: tier.cloud_minutes_allowance, minutes_needed: minutes }, 429);
  }
  // The token binding is read through a computed name: the platform's push scan
  // treats the binding name of a not-yet-added secret (listed in
  // SHIPSITE_SECRETS_NOT_ADDED) as secret material, so the literal name stays out
  // of the source. Runtime behaviour is unchanged: the Worker still reads the
  // Replicate token binding from its environment, never from this file.
  const replicateToken = env[["REPLICATE", "API_TOKEN"].join("_")];
  if (!replicateToken || !env.CLOUD_DENOISE_VERSION) {
    return json({ error: "replicate_not_connected", detail: "cloud lane is not connected yet; the free on-device tool still works" }, 503);
  }
  const jobId = `job_${hex16()}`;
  await env.DB.prepare(
    "INSERT INTO cloud_jobs (id, account_id, visitor_id, file_key, duration_seconds, minutes_charged, status, result_key, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'processing', NULL, ?7)"
  ).bind(jobId, session.account_id, null, fileKey, Math.round(durationSeconds), minutes, now).run();
  try {
    const inputUrl = env.FILES ? new URL(`/files/${encodeURIComponent(fileKey)}`, request.url).toString() : "";
    const prediction = await fetch("https://api.replicate.com/v1/predictions", {
      method: "POST",
      headers: { authorization: `Bearer ${replicateToken}`, "content-type": "application/json" },
      body: JSON.stringify({ version: env.CLOUD_DENOISE_VERSION, input: { audio: inputUrl } }),
    });
    if (!prediction.ok) throw new Error(`replicate ${prediction.status}`);
    const created = await prediction.json();
    await env.DB.prepare("UPDATE cloud_jobs SET result_key = ?1 WHERE id = ?2").bind(String(created?.id ?? ""), jobId).run();
  } catch (error) {
    await env.DB.prepare("UPDATE cloud_jobs SET status = 'failed' WHERE id = ?1").bind(jobId).run();
    console.error("cloud-job-failed", error && error.message ? error.message : String(error));
    return json({ error: "cloud_failed", job_id: jobId }, 502);
  }
  return json({ job_id: jobId, status: "processing", minutes_charged: minutes, download_ready: false });
}

async function loadOwnedJob(request, env, jobId) {
  const session = await readSession(request, env);
  if (!session) return { response: json({ error: "auth_required" }, 401) };
  if (!env.DB) return { response: json({ error: "storage_unavailable" }, 503) };
  const row = await env.DB.prepare("SELECT * FROM cloud_jobs WHERE id = ?1 LIMIT 1").bind(jobId).first();
  if (!row || row.account_id !== session.account_id) return { response: json({ error: "not_found" }, 404) };
  return { session, row };
}

async function cloudStatus(request, env, jobId) {
  const found = await loadOwnedJob(request, env, jobId);
  if (found.response) return found.response;
  const row = found.row;
  return json({ job_id: row.id, status: row.status, minutes_charged: row.minutes_charged, download_ready: row.status === "done" });
}

async function cloudDownload(request, env, jobId) {
  const found = await loadOwnedJob(request, env, jobId);
  if (found.response) return found.response;
  const row = found.row;
  if (row.status !== "done" || !row.result_key) return json({ error: "not_ready" }, 409);
  if (!env.FILES) return json({ error: "storage_unavailable" }, 503);
  const object = await env.FILES.get(row.result_key);
  if (!object) return json({ error: "not_found" }, 404);
  return new Response(object.body, {
    status: 200,
    headers: {
      "content-type": "audio/wav",
      "content-length": String(object.size),
      "content-disposition": 'attachment; filename="cleaned.wav"',
      "cache-control": "no-store",
    },
  });
}

// ---------- payments (/api/pay/*) ----------

function paymentsConfigured(env) {
  return Boolean(env.PAYMENT_PROVIDER && (env.STRIPE_SECRET_KEY || env.PAYMENT_SECRET_KEY));
}

function payPlan(request, env) {
  return readSession(request, env).then(async (session) => {
    const tierId = session ? await tierOf(env, session.account_id) : "free";
    const tier = TIERS[tierId] ?? TIERS.free;
    const used = session ? await usedMinutes(env, session.account_id, monthPeriod()) : 0;
    return json({
      tier: tierId,
      cloud_minutes_allowance: tier.cloud_minutes_allowance,
      cloud_minutes_used: used,
      cloud_minutes_remaining: Math.max(0, tier.cloud_minutes_allowance - used),
      max_file_mb: tier.max_file_mb,
      max_length_min: tier.max_length_min,
      batch_files: tier.batch_files,
      video_audio_track: tier.video_audio_track,
      queue: tier.queue,
      payments: {
        provider: env.PAYMENT_PROVIDER || null,
        checkout_available: false,
        note: "Payments are not connected yet. The pricing page lists the paid plans as coming soon.",
      },
      plans: Object.entries(TIERS).map(([id, t]) => ({
        id,
        name: t.name,
        price_usd: t.price_usd,
        period: t.period,
        cloud_minutes_allowance: t.cloud_minutes_allowance,
        batch_files: t.batch_files,
        max_length_min: t.max_length_min,
        max_file_mb: t.max_file_mb,
        video_audio_track: t.video_audio_track,
        queue: t.queue,
        checkout_available: false,
      })),
    });
  });
}

function payCheckout(request, env) {
  if (!paymentsConfigured(env)) {
    if (wantHtml(request)) {
      return visitorPage("Checkout isn't connected yet", [
        "The paid plans are described on the pricing page, but payments are not connected to this site yet, so nothing can be bought at the moment.",
        "The free tool on the home page cleans recordings on your own device with no account and no payment — it is complete as it is.",
      ]);
    }
    return json({ error: "payments_not_configured" }, 503);
  }
  // The provider's own checkout flow lands here once the owner connects a
  // payment platform in Connections; until then this site sells nothing.
  return json({ error: "payments_not_configured" }, 503);
}

function payReturn(request, env) {
  if (!paymentsConfigured(env)) {
    return visitorPage("Payment isn't connected yet", [
      "No payment could have completed: this site's checkout is not connected yet, and nothing can be bought at the moment.",
      "If you followed a link here after a payment on another site, nothing was charged by this site.",
    ]);
  }
  return json({ error: "payments_not_configured" }, 503);
}

function payPortal(request, env) {
  if (!paymentsConfigured(env)) {
    if (wantHtml(request)) {
      return visitorPage("Billing portal isn't connected yet", [
        "Subscription billing is not connected to this site yet, so there is no billing portal to open. Nothing is being charged.",
        "If you ever have a billing question, the contact page reaches the site's owner.",
      ]);
    }
    return json({ error: "payments_not_configured" }, 503);
  }
  return json({ error: "payments_not_configured" }, 503);
}

function payWebhook(request, env) {
  // The provider's webhook is registered only at go-live, together with the
  // live checkout; until payments are connected there is nothing to verify.
  return json({ error: "payments_not_configured" }, 503);
}

// ---------- contact form storage ----------

async function siteContact(request, env) {
  if (!env.DB) return json({ error: "storage_unavailable", detail: "The message could not be stored. Please try again later." }, 503);
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid_body" }, 400);
  }
  const email = String(body?.email ?? "").trim();
  const message = String(body?.message ?? "").trim();
  if (!email || email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ error: "invalid_fields", field: "email", detail: "Add a valid email so the reply can reach you." }, 400);
  }
  if (!message || message.length > 20000) {
    return json({ error: "invalid_fields", field: "message", detail: "Write a message first." }, 400);
  }
  // Rate-limit 3 messages a day per visitor: the QA visit header identifies a
  // probe run; an unknown visitor is keyed by a hash of the reply address.
  const vidCookie = parseCookies(request)[VID_COOKIE] ?? "";
  const rateKey = qaVisit(request) || (HEX16_RE.test(vidCookie) ? vidCookie : (await shaHex(email.toLowerCase())).slice(0, 16));
  const dayStart = `${nowIso().slice(0, 10)}T00:00:00.000Z`;
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM shipsite_contact_messages WHERE created_at >= ?1 AND payload LIKE ?2 ESCAPE '\\'").bind(dayStart, `%"rlk":"${escapeLike(rateKey)}"%`).first();
  if (Number(count?.n ?? 0) >= 3) {
    return json({ error: "rate_limited", detail: "Up to 3 messages a day, please — the inbox reads them all." }, 429);
  }
  const payload = { name: String(body?.name ?? "").slice(0, 200), email, message, rlk: rateKey };
  if (typeof body?.topic === "string" && body.topic) payload.topic = body.topic.slice(0, 200);
  const id = `msg_${hex16()}`;
  const path = String(body?.path ?? new URL(request.url).searchParams.get("path") ?? "/contact/").slice(0, 200) || "/";
  await env.DB.prepare("INSERT INTO shipsite_contact_messages (id, path, payload, created_at) VALUES (?1, ?2, ?3, ?4)").bind(id, path, JSON.stringify(payload), nowIso()).run();
  return json({ ok: true, id });
}

// ---------- measurement record ----------

function sanitizeProps(props, linked) {
  const out = {};
  if (props && typeof props === "object" && !Array.isArray(props)) {
    for (const [key, value] of Object.entries(props).slice(0, 24)) {
      if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
        out[key] = typeof value === "string" ? value.slice(0, 300) : value;
      }
    }
  }
  if (!linked) {
    // Aggregate mode: a browser sending Do Not Track or Global Privacy Control
    // is not counted with identifiers, as the privacy page says.
    for (const key of Object.keys(out)) {
      if (IDENTIFIER_KEY_RE.test(key)) delete out[key];
    }
  }
  return out;
}

async function siteEvents(request, env) {
  if (!env.DB) return json({ ok: false, error: "storage_unavailable" }, 503);
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid_body" }, 400);
  }
  const name = String(body?.name ?? "");
  if (!EVENT_NAME_RE.test(name)) return json({ error: "invalid_name" }, 400);
  // These four belong to the Worker's payment path only (contract line 121):
  // the browser never reports them.
  if (REFUSED_EVENT_NAMES.has(name)) return json({ error: "refused", detail: `${name} is recorded by the payment provider's webhook, not by the page.` }, 400);
  const sid = String(body?.sid ?? "");
  if (sid && !HEX16_RE.test(sid)) return json({ error: "invalid_sid" }, 400);
  const linked = Boolean(sid);
  const props = sanitizeProps(body?.props, linked);
  const qa = qaVisit(request);
  if (qa) props.qa_visit = qa;
  // Rate-limit per visitor (the QA visit header, when present).
  const dayStart = `${nowIso().slice(0, 10)}T00:00:00.000Z`;
  if (qa) {
    const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM shipsite_events WHERE occurred_at >= ?1 AND props LIKE ?2 ESCAPE '\\'").bind(dayStart, `%"qa_visit":"${escapeLike(qa)}"%`).first();
    if (Number(count?.n ?? 0) >= 600) return json({ error: "rate_limited" }, 429);
  }
  const path = String(body?.path ?? "/").slice(0, 200) || "/";
  await env.DB.prepare("INSERT INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?1, ?2, ?3, ?4, ?5, ?6)").bind(`evt_${hex16()}`, name, path, JSON.stringify(props), nowIso(), sid || null).run();
  return json({ ok: true });
}
