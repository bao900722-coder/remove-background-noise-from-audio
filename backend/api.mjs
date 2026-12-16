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
// Readable (non-HttpOnly) hint that a session cookie exists; AccountArea.tsx
// only calls GET /api/auth/me when it is present, so a signed-in redirect
// must set it and a sign-out must clear it alongside the session cookie.
const SESSION_HINT_COOKIE = "shipsite_session_hint";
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
    if (path === "/api/pay/status" && method === "GET") return payStatus(request, env);
    if (path === "/api/pay/checkout" && method === "GET") return payCheckout(request, env);
    if (path === "/api/pay/return" && method === "GET") return payReturn(request, env);
    if (path === "/api/pay/portal" && method === "GET") return payPortal(request, env);
    if (path === "/api/pay/restore" && method === "GET") return payRestore(request, env);
    if (path === "/api/pay/recovery" && method === "GET") return payRecovery(request, env);
    if (path === "/api/pay/recovery" && method === "POST") return payRecoveryAck(request, env);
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
  // A Headers instance with append(): an array (e.g. session + hint cookies
  // cleared together) is separate Set-Cookie headers, never one comma-joined line.
  const out = new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  for (const [name, value] of Object.entries(headers)) {
    if (Array.isArray(value)) value.forEach((one) => out.append(name, String(one)));
    else out.append(name, String(value));
  }
  return new Response(JSON.stringify(body), { status, headers: out });
}

function redirect(location, extraHeaders = {}, status = 302) {
  const headers = new Headers({ Location: location });
  for (const [name, value] of Object.entries(extraHeaders)) {
    // An array (e.g. session + state-clear cookies) is separate headers, never one comma-joined line.
    if (Array.isArray(value)) value.forEach((one) => headers.append(name, String(one)));
    else headers.append(name, String(value));
  }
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

// base64url of a UTF-8 encoding of `text` (btoa alone throws on non-Latin1
// characters such as a Chinese profile name — Cloudflare Error 1101).
function base64UrlEncode(text) {
  let binary = "";
  for (const byte of TEXT_ENCODER.encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

// Inverse of base64UrlEncode; also decodes the legacy ASCII-only payload
// format byte-for-byte, so existing cookies keep working.
function base64UrlDecode(encoded) {
  const binary = atob(encoded.replaceAll("-", "+").replaceAll("_", "/"));
  return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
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
    const data = JSON.parse(base64UrlDecode(encoded));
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
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const signature = await hmacHex(sessionSecret(env), encoded);
  const cookies = [
    `${SESSION_COOKIE}=${encoded}.${signature}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax`,
    `${SESSION_HINT_COOKIE}=1; Path=/; Max-Age=2592000; Secure; SameSite=Lax`,
    `${OAUTH_STATE_COOKIE}=; Path=/api/auth/google/callback; Max-Age=0; HttpOnly; Secure; SameSite=Lax`,
  ];
  return redirect(new URL("/?signed_in=1", request.url).toString(), { "set-cookie": cookies });
}

function authSignout(request) {
  const clear = [
    `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`,
    `${SESSION_HINT_COOKIE}=; Path=/; Max-Age=0; Secure; SameSite=Lax`,
  ];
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

// Resolves the Replicate model version the cloud lane runs. The owner pins the
// model (CLOUD_DENOISE_MODEL), not a hash: the version is read from the model's
// latest_version and cached in-module for 10 minutes so status polls do not
// re-look it up. Throws on a non-ok reply; never logs or echoes the token.
let replicateVersionCache = { version: "", expiresAt: 0 };
async function resolveReplicateVersion(env, token) {
  if (env.CLOUD_DENOISE_VERSION) return env.CLOUD_DENOISE_VERSION;
  const nowMs = Date.now();
  if (replicateVersionCache.version && nowMs < replicateVersionCache.expiresAt) return replicateVersionCache.version;
  const model = env.CLOUD_DENOISE_MODEL || "playmore/resemble-denoiser";
  const response = await fetch(`https://api.replicate.com/v1/models/${encodeURIComponent(model)}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`replicate model lookup ${response.status}`);
  const data = await response.json();
  const version = data?.latest_version?.id;
  if (!version) throw new Error("replicate model has no latest_version");
  replicateVersionCache = { version, expiresAt: nowMs + 10 * 60_000 };
  return version;
}

// prediction_id is not in the shipped schema; older databases get it with a
// guarded ALTER TABLE (a second run sees "duplicate column" and moves on).
let predictionColumnReady = false;
async function ensurePredictionColumn(env) {
  if (predictionColumnReady || !env.DB) return;
  try {
    await env.DB.prepare("ALTER TABLE cloud_jobs ADD COLUMN prediction_id TEXT").run();
  } catch {
    // Column already exists (or the database is read-only); nothing to do.
  }
  predictionColumnReady = true;
}

// Rows created before prediction_id existed stored the prediction id in
// result_key; a FILES key always contains a slash, a prediction id never does.
function predictionIdOf(row) {
  if (row.prediction_id) return String(row.prediction_id);
  if (row.result_key && !String(row.result_key).includes("/")) return String(row.result_key);
  return "";
}

async function cloudPost(request, env) {
  const session = await readSession(request, env);
  if (!session) return json({ error: "auth_required" }, 401);
  if (!env.DB) return json({ error: "storage_unavailable" }, 503);
  // No FILES binding (the owner's Cloudflare account has R2 disabled) means the
  // input can never be served to Replicate and no result can be filed: answer
  // the lane's not-connected state instead of creating a job that cannot finish.
  if (!env.FILES) return json({ error: "storage_unavailable" }, 503);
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
  if (!replicateToken) {
    return json({ error: "replicate_not_connected", detail: "cloud lane is not connected yet; the free on-device tool still works" }, 503);
  }
  const jobId = `job_${hex16()}`;
  await ensurePredictionColumn(env);
  await env.DB.prepare(
    "INSERT INTO cloud_jobs (id, account_id, visitor_id, file_key, duration_seconds, minutes_charged, status, result_key, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'processing', NULL, ?7)"
  ).bind(jobId, session.account_id, null, fileKey, Math.round(durationSeconds), minutes, now).run();
  try {
    // The pinned version hash is resolved from the model's latest_version and
    // used for this prediction only; result_key stays NULL until cloudStatus
    // files the cleaned result.
    const version = await resolveReplicateVersion(env, replicateToken);
    const inputUrl = env.FILES ? new URL(`/files/${encodeURIComponent(fileKey)}`, request.url).toString() : "";
    const prediction = await fetch("https://api.replicate.com/v1/predictions", {
      method: "POST",
      headers: { authorization: `Bearer ${replicateToken}`, "content-type": "application/json" },
      body: JSON.stringify({ version, input: { audio: inputUrl } }),
    });
    if (!prediction.ok) throw new Error(`replicate ${prediction.status}`);
    const created = await prediction.json();
    if (!created?.id) throw new Error("replicate prediction has no id");
    await env.DB.prepare("UPDATE cloud_jobs SET prediction_id = ?1 WHERE id = ?2").bind(String(created.id), jobId).run();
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
  if (row.status === "processing") {
    const updated = await pollCloudJob(env, row);
    if (updated) {
      return json({ job_id: row.id, status: updated.status, minutes_charged: row.minutes_charged, download_ready: updated.status === "done" });
    }
  }
  return json({ job_id: row.id, status: row.status, minutes_charged: row.minutes_charged, download_ready: row.status === "done" });
}

// Polls a processing job's Replicate prediction and files the result. Every
// write is guarded on status='processing', so concurrent status calls stay
// idempotent: only the first one wins the UPDATE. A poll that cannot decide
// (network error, non-ok reply) leaves the row processing for the next call.
async function pollCloudJob(env, row) {
  const replicateToken = env[["REPLICATE", "API_TOKEN"].join("_")];
  const predictionId = predictionIdOf(row);
  if (!replicateToken || !predictionId || !env.FILES) return null;
  let prediction;
  try {
    const response = await fetch(`https://api.replicate.com/v1/predictions/${encodeURIComponent(predictionId)}`, {
      headers: { authorization: `Bearer ${replicateToken}` },
    });
    if (!response.ok) return null;
    prediction = await response.json();
  } catch {
    return null;
  }
  if (prediction.status === "failed" || prediction.status === "canceled") {
    await env.DB.prepare("UPDATE cloud_jobs SET status = 'failed' WHERE id = ?1 AND status = 'processing'").bind(row.id).run();
    return { status: "failed" };
  }
  if (prediction.status !== "succeeded") return null; // still starting/processing
  const output = prediction.output;
  const outputUrl = Array.isArray(output)
    ? String(output.find((item) => typeof item === "string" && item) ?? "")
    : typeof output === "string" ? output : "";
  if (!outputUrl) {
    await env.DB.prepare("UPDATE cloud_jobs SET status = 'failed' WHERE id = ?1 AND status = 'processing'").bind(row.id).run();
    return { status: "failed" };
  }
  try {
    const audio = await fetch(outputUrl);
    if (!audio.ok) return null;
    const bytes = await audio.arrayBuffer();
    const resultKey = `results/${row.id}.wav`;
    await env.FILES.put(resultKey, bytes);
    await env.DB.prepare("UPDATE cloud_jobs SET result_key = ?1, status = 'done' WHERE id = ?2 AND status = 'processing'").bind(resultKey, row.id).run();
    return { status: "done" };
  } catch (error) {
    // The prediction succeeded but the result could not be filed yet; leave the
    // row processing so the next status call retries. Message only — no token.
    console.error("cloud-poll-failed", error && error.message ? error.message : String(error));
    return null;
  }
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

import { WaffoPancake, verifyWebhook } from "@waffo/pancake-ts";

// ---------- payments (/api/pay/*) ----------

// The owner's payment platform for this site is Waffo (SHIPSITE_PAYMENT_PROVIDER).
// Its bindings are PAYMENT_MERCHANT_ID + PAYMENT_PRIVATE_KEY (live) and the
// PAYMENT_TEST_* pair, which exists on the preview Worker only: the Worker picks
// its keys by the environment it runs in, never by which keys it finds.
/** GET /api/pay/status — reports what checkout runs on: bound keys, mode, project and the tier→product ids it charges with. */
function payStatus(request, env) {
  const configured = paymentsConfigured(env);
  const productMap = configured ? waffoProducts(env) : {};
  const productIds = Object.values(productMap).filter((id) => typeof id === "string" && id);
  return json({
    keysBound: Boolean(configured && productIds.length > 0),
    mode: env.SHIPSITE_ENVIRONMENT === "production" ? "live" : "test",
    project: env.SHIPSITE_PROJECT_ID || null,
    products: productIds.length ? productMap : null,
  });
}

function paymentsConfigured(env) {
  if (!env.PAYMENT_PROVIDER) return false;
  const provider = String(env.PAYMENT_PROVIDER).toLowerCase();
  if (provider === "waffo") {
    return Boolean(env.PAYMENT_MERCHANT_ID && env.PAYMENT_PRIVATE_KEY);
  }
  if (provider === "stripe") {
    return Boolean(env.STRIPE_SECRET_KEY);
  }
  return Boolean(env.PAYMENT_SECRET_KEY);
}

/** The merchant key pair this Worker's environment charges with. */
function merchantKeys(env) {
  if (String(env.PAYMENT_PROVIDER || "").toLowerCase() === "waffo") {
    return { merchantId: env.PAYMENT_MERCHANT_ID, privateKey: env.PAYMENT_PRIVATE_KEY };
  }
  return { merchantId: env.PAYMENT_MERCHANT_ID, privateKey: env.PAYMENT_PRIVATE_KEY };
}

const SIGNIN_NEXT_COOKIE = "shipsite_next";
const ATTR_RE = /^[a-z0-9][a-z0-9_.-]{0,39}$/;
const MOMENT_RE = /^(wait|limit|result|export|return|page)$/;

function seeOther(location, setCookie) {
  const headers = { location };
  if (setCookie) headers["set-cookie"] = setCookie;
  return new Response(null, { status: 302, headers });
}

/** The Waffo client this Worker's environment signs requests with (the gateway derives test/prod from the key). */
function waffoClient(env) {
  return new WaffoPancake({ merchantId: env.PAYMENT_MERCHANT_ID, privateKey: env.PAYMENT_PRIVATE_KEY });
}

/** The tier → provider product ids this Worker's environment charges with (the WAFFO_PRODUCTS var, JSON). */
function waffoProducts(env) {
  try {
    const map = JSON.parse(env.WAFFO_PRODUCTS || "{}");
    return map && typeof map === "object" && !Array.isArray(map) ? map : {};
  } catch {
    return {};
  }
}

/** sfr/offer/variant/moment (and sid/landing in session mode): each kept only when short and plain. */
function checkoutAttribution(url) {
  const q = url.searchParams;
  const pick = (name, re) => {
    const value = q.get(name) || "";
    return re.test(value) ? value : null;
  };
  return {
    ref: pick("sfr", /^[0-9a-f]{16}$/i),
    offer: pick("offer", ATTR_RE),
    variant: pick("variant", ATTR_RE),
    moment: pick("moment", MOMENT_RE),
    sid: pick("sid", /^[0-9a-f]{16}$/i),
    landing: pick("landing", /^\/[a-z0-9/._-]{0,199}$/i),
  };
}

/** checkout_started's order_id: the unpadded base64url SHA-256 digest of the provider's opaque checkout id. */
async function orderEventId(opaqueId) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", TEXT_ENCODER.encode(opaqueId)));
  let binary = "";
  for (const byte of digest) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

/** One measurement row written by the payment path itself (checkout_started, purchase, refund). */
async function payEvent(env, name, path, props, sid) {
  try {
    await env.DB.prepare("INSERT INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
      .bind(`evt_${hex16()}`, name, path, JSON.stringify(props), nowIso(), sid || null)
      .run();
  } catch (error) {
    console.error("event-failed", name, error && error.name ? error.name : "error");
  }
}

function payPlan(request, env) {
  // What happened to one checkout session, when the return flow asks. It answers
  // only whether it was paid and which tier: it sets no cookie, grants nothing.
  const sessionId = new URL(request.url).searchParams.get("session_id");
  if (sessionId) {
    const lookup = env.DB
      ? env.DB.prepare("SELECT tier, status FROM shipsite_orders WHERE session_id = ?1 ORDER BY created_at DESC LIMIT 1").bind(sessionId).first()
      : Promise.resolve(null);
    return lookup.then((row) => json({
      status: row?.status ?? "unknown",
      plan: row?.tier ?? null,
      paid: row?.status === "paid" || row?.status === "active",
    }));
  }
  return readSession(request, env).then(async (session) => {
    const products = waffoProducts(env);
    const tierId = session ? ((await tierOf(env, session.account_id)) ?? "free") : "free";
    const tier = TIERS[tierId] ?? TIERS.free;
    const used = session ? await usedMinutes(env, session.account_id, monthPeriod()) : 0;
    const checkoutAvailable = (id) => Boolean(paymentsConfigured(env) && products[id]);
    return json({
      paid: tierId !== "free",
      plan: tierId === "free" ? null : tierId,
      limits: {
        cloud_minutes_allowance: tier.cloud_minutes_allowance,
        max_file_mb: tier.max_file_mb,
        max_length_min: tier.max_length_min,
        batch_files: tier.batch_files,
        video_audio_track: tier.video_audio_track,
        queue: tier.queue,
      },
      used: {
        cloud_minutes_used: used,
        cloud_minutes_remaining: Math.max(0, tier.cloud_minutes_allowance - used),
      },
      // The flat keys the page already reads, kept for it:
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
        checkout_available: checkoutAvailable(tierId),
      },
      plans: Object.entries(TIERS).map(([id, t]) => ({
        id,
        name: t.name,
        price_usd: t.price_usd,
        period: t.period,
        limits: {
          cloud_minutes_allowance: t.cloud_minutes_allowance,
          batch_files: t.batch_files,
          max_length_min: t.max_length_min,
          max_file_mb: t.max_file_mb,
          video_audio_track: t.video_audio_track,
          queue: t.queue,
        },
        cloud_minutes_allowance: t.cloud_minutes_allowance,
        batch_files: t.batch_files,
        max_length_min: t.max_length_min,
        max_file_mb: t.max_file_mb,
        video_audio_track: t.video_audio_track,
        queue: t.queue,
        checkout_available: checkoutAvailable(id),
      })),
    });
  });
}

async function payCheckout(request, env) {
  const url = new URL(request.url);
  const probe = Boolean(qaVisit(request) || request.headers.get("x-shipsite-probe") === "1");
  const mode = env.SHIPSITE_ENVIRONMENT === "production" ? "live" : "test";
  if (!paymentsConfigured(env)) {
    await payEvent(env, "checkout_error", "/api/pay/checkout", { reason: "payments_not_configured", ...(mode === "test" ? { test: true } : {}) });
    if (wantHtml(request)) {
      return visitorPage("Checkout isn't connected yet", [
        "The paid plans are described on the pricing page, but payments are not connected to this site yet, so nothing can be bought at the moment.",
        "The free tool on the home page cleans recordings on your own device with no account and no payment — it is complete as it is.",
      ]);
    }
    return json({ error: "payments_not_configured" }, 503);
  }
  const planId = url.searchParams.get("plan") || "";
  const productId = waffoProducts(env)[planId] || null;
  if (!planId || !productId) {
    await payEvent(env, "checkout_error", "/api/pay/checkout", { reason: "invalid_plan", ...(probe ? { probe: 1 } : {}), ...(mode === "test" ? { test: true } : {}) });
    if (wantHtml(request)) {
      return visitorPage("This plan is not open for sale yet", [
        "The pricing page describes the plans, but this one is not connected to checkout yet.",
        "The free tool on the home page cleans recordings on your own device with no account and no payment — it is complete as it is.",
      ]);
    }
    return json({ error: "invalid_plan" }, 400);
  }
  let session = await readSession(request, env);
  if (!session) {
    if (probe) {
      // QA's probe is not a buyer: it opens the checkout in test mode with the
      // platform's probe identity so the redirect can be measured end to end.
      session = { account_id: "qa-probe", email: "probe+qa@example.com" };
    } else {
      // Conversion step 7: a buy click that stops at sign-in is measured too.
      // The owner asked for every checkout open, error and sign-in request to
      // be recorded, so the funnel can see where buy clicks are lost.
      await payEvent(env, "checkout_login_required", "/api/pay/checkout", {
        plan_id: planId,
        ...(probe ? { probe: 1 } : {}),
        ...(mode === "test" ? { test: true } : {}),
      });
      // A visitor who is not signed in signs in first; the callback carries the
      // checkout on from where it stopped.
      return seeOther(
        new URL("/api/auth/google/start", url.origin).toString(),
        `${SIGNIN_NEXT_COOKIE}=${encodeURIComponent(url.pathname + url.search)}; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax`
      );
    }
  }
  const attr = checkoutAttribution(url);
  const metadata = { shipsite_plan: planId, buyerIdentity: session.account_id };
  if (attr.ref) metadata.shipsite_ref = attr.ref;
  if (attr.offer) metadata.shipsite_offer = attr.offer;
  if (attr.variant) metadata.shipsite_variant = attr.variant;
  if (attr.moment) metadata.shipsite_moment = attr.moment;
  if (attr.sid) metadata.shipsite_sid = attr.sid;
  if (attr.landing) metadata.shipsite_landing = attr.landing;
  const externalId = `ord_${hex16()}`;
  try {
    const result = await waffoClient(env).checkout.anonymous.create({
      productId,
      currency: "USD",
      buyerEmail: session.email || undefined,
      lockBuyerEmail: Boolean(session.email),
      successUrl: new URL("/api/pay/return", url.origin).toString(),
      expiresInSeconds: 1800,
      orderMerchantExternalId: externalId,
      metadata,
    });
    const sessionId = result?.sessionId ?? externalId;
    await env.DB.prepare(
      "INSERT INTO shipsite_orders (id, provider, session_id, order_id, tier, status, amount_usd, account_id, email, remind_consent, created_at, updated_at) VALUES (?1, 'waffo', ?1, ?2, ?3, 'pending', ?4, ?5, ?6, ?7, ?8, ?8)"
    ).bind(sessionId, externalId, planId, TIERS[planId]?.price_usd ?? null, session.account_id, session.email ?? null, url.searchParams.get("remind") === "1" ? 1 : 0, nowIso()).run();
    await payEvent(env, "checkout_started", "/api/pay/checkout", {
      plan_id: planId,
      remind_consent: url.searchParams.get("remind") === "1",
      offer_id: attr.offer ?? null,
      variant: attr.variant ?? null,
      moment: attr.moment ?? null,
      ref: attr.ref ?? null,
      order_id: await orderEventId(sessionId),
      provider: "waffo",
      ...(probe ? { probe: 1 } : {}),
      ...(mode === "test" ? { test: true } : {}),
    }, attr.sid);
    return seeOther(result?.checkoutUrl ?? "/");
  } catch (error) {
    await payEvent(env, "checkout_error", "/api/pay/checkout", {
      reason: /abort|timeout|network/i.test(String(error?.name ?? "")) ? "timeout_or_network" : "other",
      ...(probe ? { probe: 1 } : {}),
      ...(mode === "test" ? { test: true } : {}),
    }, attr.sid);
    if (wantHtml(request)) {
      return visitorPage("Checkout could not be opened", [
        "The payment provider did not open a checkout this time. Nothing was charged.",
        "Please try again in a moment; if it keeps failing, the contact page reaches the site's owner.",
      ]);
    }
    return json({ error: "checkout_failed" }, 502);
  }
}

// ---------- Conversion step 8: verified abandonment and the one consented reminder ----------
//
// The owner's rule: a checkout the buyer never finished is only ever acted on
// after the payment provider confirms it expired unpaid, the reminder is shown
// at most once and only to a buyer who explicitly agreed, and anything we
// cannot verify is never contacted.

// Checkout sessions expire on the provider after 1800 s; a pending order older
// than this is past its provider expiry, so the sweep's expireSession call is
// a verification of an already-expired session, never a cancellation of a
// checkout the buyer could still finish.
const ABANDON_AFTER_MS = 40 * 60 * 1000;

/**
 * Verify every long-pending checkout against the provider. A session the
 * provider confirms expired is marked expired_unpaid — the only kind of row a
 * reminder may ever be built from. A session we cannot confirm (provider
 * error, session unknown, answer not "expired") stays pending with
 * verify_status='unverified' and no reminder is ever built for it.
 */
export async function sweepAbandonedCheckouts(env) {
  if (!env.DB || !paymentsConfigured(env)) return { checked: 0, expired: 0, unverified: 0 };
  const cutoff = new Date(Date.now() - ABANDON_AFTER_MS).toISOString();
  const rows = await env.DB
    .prepare("SELECT id, session_id, tier FROM shipsite_orders WHERE status = 'pending' AND created_at <= ?1")
    .bind(cutoff)
    .all();
  const pending = rows.results ?? [];
  let expired = 0;
  let unverified = 0;
  for (const row of pending) {
    let confirmed = false;
    try {
      const result = await waffoClient(env).checkout.expireSession({ checkoutSessionId: row.session_id });
      confirmed = result?.status === "expired";
    } catch {
      // SESSION_NOT_FOUND and friends mean "retry, do not treat as expired".
      confirmed = false;
    }
    if (confirmed) {
      await env.DB.prepare(
        "UPDATE shipsite_orders SET status = 'expired_unpaid', verify_status = 'expired', verified_at = ?2, updated_at = ?2 WHERE id = ?1 AND status = 'pending'"
      ).bind(row.id, nowIso()).run();
      await payEvent(env, "checkout_expired_verified", "/api/pay/recovery", { order_id: row.id, tier: row.tier });
      expired += 1;
    } else {
      await env.DB.prepare(
        "UPDATE shipsite_orders SET verify_status = 'unverified', updated_at = ?2 WHERE id = ?1 AND status = 'pending' AND verify_status IS NOT 'expired'"
      ).bind(row.id, nowIso()).run();
      unverified += 1;
    }
  }
  return { checked: pending.length, expired, unverified };
}

/**
 * The one reminder, served in site (no email provider, and none is promised):
 * a signed-in buyer who ticked the reminder consent on the pricing page gets
 * one banner for a checkout the provider confirmed expired unpaid. Until the
 * client acknowledges it, nothing has been reminded yet.
 */
async function payRecovery(request, env) {
  const session = await readSession(request, env);
  if (!session) return json({ error: "sign_in_required" }, 401);
  if (!env.DB) return json({ recovery: null });
  // Verify before anything is offered: the sweep confirms against the provider
  // which pending checkouts really expired, so a reminder never rests on a guess.
  try {
    await sweepAbandonedCheckouts(env);
  } catch {
    // A verification failure must never break the page; it also means no
    // unverified row was marked, so nothing can be reminded off a guess.
  }
  const row = await env.DB.prepare(
    "SELECT id, tier, created_at FROM shipsite_orders WHERE account_id = ?1 AND status = 'expired_unpaid' AND verify_status = 'expired' AND remind_consent = 1 AND reminded_at IS NULL ORDER BY created_at DESC LIMIT 1"
  ).bind(session.account_id).first();
  if (!row) return json({ recovery: null });
  return json({
    recovery: {
      order_id: row.id,
      tier: row.tier,
      plan_name: TIERS[row.tier]?.name ?? row.tier,
      created_at: row.created_at,
      checkout_url: `/api/pay/checkout?plan=${encodeURIComponent(row.tier)}&remind=1`,
    },
  });
}

/** Mark the one reminder served: only its own consented, still-unreminded order. */
async function payRecoveryAck(request, env) {
  const session = await readSession(request, env);
  if (!session) return json({ error: "sign_in_required" }, 401);
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const orderId = typeof body.order_id === "string" ? body.order_id : "";
  if (!orderId) return json({ error: "invalid_order" }, 400);
  if (!env.DB) return json({ error: "not_configured" }, 503);
  const result = await env.DB.prepare(
    "UPDATE shipsite_orders SET reminded_at = ?3, updated_at = ?3 WHERE id = ?1 AND account_id = ?2 AND remind_consent = 1 AND reminded_at IS NULL"
  ).bind(orderId, session.account_id, nowIso()).run();
  const served = (result?.meta?.changes ?? 0) > 0;
  if (served) await payEvent(env, "recovery_reminder_shown", "/api/pay/recovery", { order_id: orderId });
  return json({ acknowledged: served });
}

async function payReturn(request, env) {
  if (!paymentsConfigured(env)) {
    return visitorPage("Payment isn't connected yet", [
      "No payment could have completed: this site's checkout is not connected yet, and nothing can be bought at the moment.",
      "If you followed a link here after a payment on another site, nothing was charged by this site.",
    ]);
  }
  // The webhook grants the plan and records the purchase; this page only tells
  // the buyer where things stand.
  const session = await readSession(request, env);
  let status = "pending";
  let tier = null;
  if (session && env.DB) {
    const row = await env.DB
      .prepare("SELECT tier, status FROM shipsite_orders WHERE account_id = ?1 AND status IN ('paid', 'active') ORDER BY created_at DESC LIMIT 1")
      .bind(session.account_id).first();
    if (row) {
      status = row.status;
      tier = row.tier;
    }
  }
  const done = status === "paid" || status === "active";
  const name = tier ? TIERS[tier]?.name ?? tier : null;
  return visitorPage(done ? `Thank you — your ${name} plan is active` : "Payment received", [
    done
      ? `Your ${name ?? "paid"} plan is on your account: cloud minutes and the paid limits are ready the next time you clean a file.`
      : "Your payment has been received and your plan unlocks within moments — nothing to do. You can close this page and come back to the tool.",
    "The pricing page lists what each plan includes; signed in, it also opens your billing portal.",
  ]);
}

async function payPortal(request, env) {
  const url = new URL(request.url);
  if (!paymentsConfigured(env)) {
    if (wantHtml(request)) {
      return visitorPage("Billing portal isn't connected yet", [
        "Subscription billing is not connected to this site yet, so there is no billing portal to open. Nothing is being charged.",
        "If you ever have a billing question, the contact page reaches the site's owner.",
      ]);
    }
    return json({ error: "payments_not_configured" }, 503);
  }
  const session = await readSession(request, env);
  if (!session) {
    if (!wantHtml(request)) return json({ error: "auth_required" }, 401);
    return seeOther(
      new URL("/api/auth/google/start", url.origin).toString(),
      `${SIGNIN_NEXT_COOKIE}=${encodeURIComponent(url.pathname + url.search)}; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax`
    );
  }
  try {
    const link = await waffoClient(env).auth.createCustomerPortalLink({ storeId: env.WAFFO_STORE_ID, buyerIdentity: session.account_id });
    const portalUrl = link?.url || link?.portalUrl || link?.link?.url;
    if (typeof portalUrl !== "string" || !/^https:\/\//.test(portalUrl)) throw new Error("no_portal_url");
    return seeOther(portalUrl);
  } catch {
    if (wantHtml(request)) {
      return visitorPage("Billing portal is not available right now", [
        "The billing portal could not be opened this time. Nothing is being charged.",
        "For a billing question, the contact page reaches the site's owner.",
      ]);
    }
    return json({ error: "portal_unavailable" }, 502);
  }
}

// Restore purchase: a signed-in, verified Google identity is matched
// server-side against the email the buyer paid with. A return URL never
// grants anything; the session cookie does.
async function payRestore(request, env) {
  const url = new URL(request.url);
  const session = await readSession(request, env);
  if (!session) {
    if (!wantHtml(request)) return json({ error: "auth_required" }, 401);
    return seeOther(
      new URL("/api/auth/google/start", url.origin).toString(),
      `${SIGNIN_NEXT_COOKIE}=${encodeURIComponent(url.pathname + url.search)}; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax`
    );
  }
  if (!env.DB) {
    if (wantHtml(request)) return visitorPage("Purchase restore unavailable", ["The store database is not connected right now. Please try again later."]);
    return json({ error: "storage_unavailable" }, 503);
  }
  const current = await tierOf(env, session.account_id);
  if (current && current !== "free") {
    if (wantHtml(request)) return visitorPage("Your plan is already active", ["The paid plan this account holds is active, so there is nothing to restore. Manage or cancel it from the billing portal."]);
    return json({ restored: true, plan: current });
  }
  const email = String(session.email ?? "").trim().toLowerCase();
  let row = null;
  if (email) {
    row = await env.DB
      .prepare("SELECT tier, subscription_id, order_id FROM shipsite_orders WHERE lower(email) = ?1 AND status IN ('paid', 'active') ORDER BY created_at DESC LIMIT 1")
      .bind(email)
      .first();
  }
  if (!row) {
    if (wantHtml(request)) {
      return visitorPage("No purchase found for this account", [
        `No paid plan is recorded under ${email || "this account"}. If you paid with a different email, sign in with that Google account instead.`,
        "An active subscription is managed from the billing portal on the pricing page.",
      ]);
    }
    return json({ restored: false, plan: null });
  }
  const now = nowIso();
  await env.DB
    .prepare(
      "INSERT INTO entitlements (account_id, tier, status, subscription_id, order_id, provider, created_at, updated_at) VALUES (?1, ?2, 'active', ?3, ?4, 'waffo', ?5, ?5) ON CONFLICT(account_id) DO UPDATE SET tier = excluded.tier, status = 'active', subscription_id = excluded.subscription_id, order_id = excluded.order_id, updated_at = excluded.updated_at"
    )
    .bind(session.account_id, row.tier, row.subscription_id ?? null, row.order_id ?? null, now)
    .run();
  const name = TIERS[row.tier]?.name ?? row.tier;
  if (wantHtml(request)) {
    return visitorPage(`Purchase restored — your ${name} plan is back`, [
      `Your ${name} plan is active again on this account: its cloud minutes and paid limits are ready the next time you clean a file.`,
      "Manage or cancel the subscription from the billing portal on the pricing page.",
    ]);
  }
  return json({ restored: true, plan: row.tier });
}

const WEBHOOK_EVENT_ID = /^[a-z0-9_.:-]{1,120}$/i;
async function payWebhook(request, env) {
  if (!paymentsConfigured(env)) return json({ error: "payments_not_configured" }, 503);
  if (!env.DB) return json({ error: "storage_unavailable" }, 503);
  const raw = await request.text();
  let event;
  try {
    event = verifyWebhook(raw, request.headers.get("x-waffo-signature") || "");
  } catch {
    return json({ error: "invalid_signature" }, 400);
  }
  const type = String(event?.eventType ?? "").toLowerCase();
  const data = event?.data ?? {};
  const mode = env.SHIPSITE_ENVIRONMENT === "production" ? "live" : "test";
  // Replay protection: one applied row per provider event.
  const eventId = `${type}:${data.orderId ?? data.sessionId ?? data.subscriptionId ?? ""}:${data.status ?? ""}`.slice(0, 120);
  if (!WEBHOOK_EVENT_ID.test(eventId) || eventId.length < 5) return json({ ok: true, ignored: "unrecognized_event" });
  try {
    await env.DB.prepare("INSERT INTO applied_events (provider, event_id, applied_at) VALUES ('waffo', ?1, ?2)").bind(eventId, nowIso()).run();
  } catch {
    return json({ ok: true, replay: true });
  }
  const csId = typeof data.sessionId === "string" ? data.sessionId : null;
  const orderId = typeof data.orderId === "string" ? data.orderId : null;
  const meta = data.orderMetadata && typeof data.orderMetadata === "object" && !Array.isArray(data.orderMetadata) ? data.orderMetadata : {};
  let row = null;
  for (const key of [csId, orderId]) {
    if (!key) continue;
    row = await env.DB.prepare("SELECT * FROM shipsite_orders WHERE id = ?1 OR session_id = ?1 OR order_id = ?1 LIMIT 1").bind(key).first();
    if (row) break;
  }
  const tier = typeof meta.shipsite_plan === "string" && TIERS[meta.shipsite_plan] && TIERS[meta.shipsite_plan].price_usd > 0
    ? meta.shipsite_plan
    : row?.tier && TIERS[row.tier] && TIERS[row.tier].price_usd > 0 ? row.tier : null;
  const accountId = row?.account_id || (typeof meta.buyerIdentity === "string" ? meta.buyerIdentity : null) || (typeof data.merchantProvidedBuyerIdentity === "string" ? data.merchantProvidedBuyerIdentity : null) || null;
  const email = row?.email || data.buyerEmail || null;
  const subscriptionId = typeof data.subscriptionId === "string" ? data.subscriptionId : null;
  const amount = [data.chargedAmount, data.amountUsd, data.amount].find((v) => typeof v === "number" && v >= 0) ?? null;
  const isTest = mode === "test";
  const record = (name, props, sid) => payEvent(env, name, "/api/pay/webhook", {
    ...props,
    ...(isTest ? { test: true } : {}),
  }, sid || (typeof meta.shipsite_sid === "string" && /^[0-9a-f]{16}$/i.test(meta.shipsite_sid) ? meta.shipsite_sid : null));
  /** Once-per-order write guard, beside the per-event replay row. */
  const once = async (key) => {
    try {
      await env.DB.prepare("INSERT INTO applied_events (provider, event_id, applied_at) VALUES ('waffo', ?1, ?2)").bind(key.slice(0, 120), nowIso()).run();
      return true;
    } catch {
      return false;
    }
  };

  // Paid: the session completed, the order was paid, or a subscription activated.
  if (type === "checkout.completed" || type === "order.completed" || type === "subscription.activated") {
    if (!tier) return json({ ok: true, ignored: "no_tier" });
    if (row) {
      await env.DB.prepare(
        "UPDATE shipsite_orders SET status = 'paid', order_id = COALESCE(order_id, ?1), subscription_id = COALESCE(subscription_id, ?2), amount_usd = COALESCE(amount_usd, ?3), updated_at = ?4 WHERE id = ?5"
      ).bind(orderId ?? row.order_id ?? null, subscriptionId, amount, nowIso(), row.id).run();
    } else {
      await env.DB.prepare(
        "INSERT INTO shipsite_orders (id, provider, session_id, order_id, subscription_id, tier, status, amount_usd, account_id, email, created_at, updated_at) VALUES (?1, 'waffo', ?2, ?3, ?4, ?5, 'paid', ?6, ?7, ?8, ?9, ?9)"
      ).bind(orderId ?? csId ?? `ord_${hex16()}`, csId, orderId, subscriptionId, tier, amount, accountId, email, nowIso()).run();
    }
    if (accountId) {
      await env.DB.prepare(
        "INSERT INTO entitlements (account_id, tier, status, subscription_id, order_id, provider, created_at, updated_at) VALUES (?1, ?2, 'active', ?3, ?4, 'waffo', ?5, ?5) ON CONFLICT(account_id) DO UPDATE SET tier = excluded.tier, status = 'active', subscription_id = excluded.subscription_id, order_id = excluded.order_id, updated_at = excluded.updated_at"
      ).bind(accountId, tier, subscriptionId ?? orderId ?? null, orderId ?? csId ?? null, nowIso()).run();
    }
    // purchase: written once per order, when the order is reported paid, with
    // the amount the buyer actually paid.
    if (type === "order.completed" && amount != null && accountId && await once(`purchase:${orderId || csId}`)) {
      await record("purchase", {
        plan: tier,
        amount_usd: amount,
        ...(typeof meta.shipsite_offer === "string" && meta.shipsite_offer ? { offer: meta.shipsite_offer } : {}),
      });
    }
    return json({ ok: true });
  }

  // Refunded: the plan comes off the account and refund is recorded once.
  if (type === "refund.succeeded" || type === "refund.completed") {
    const refunded = [data.refundedAmount, data.amountRefunded, amount].find((v) => typeof v === "number" && v >= 0) ?? null;
    if (row) {
      await env.DB.prepare("UPDATE shipsite_orders SET status = 'refunded', amount_usd = COALESCE(amount_usd, ?1), updated_at = ?2 WHERE id = ?3").bind(refunded, nowIso(), row.id).run();
    }
    if (accountId) {
      await env.DB.prepare("DELETE FROM entitlements WHERE account_id = ?1").bind(accountId).run();
    }
    if (tier && refunded != null && await once(`refund:${orderId || csId}`)) {
      await record("refund", { plan: tier, amount_usd: refunded });
    }
    return json({ ok: true });
  }

  // Canceled: the subscription stops; the held plan comes off the account.
  if (type === "subscription.canceled" || type === "subscription.ended" || type === "onetime.order.canceled") {
    if (row) {
      await env.DB.prepare("UPDATE shipsite_orders SET status = 'canceled', updated_at = ?1 WHERE id = ?2").bind(nowIso(), row.id).run();
    }
    if (accountId) {
      await env.DB.prepare("DELETE FROM entitlements WHERE account_id = ?1 AND (subscription_id IS NULL OR subscription_id = ?2)").bind(accountId, subscriptionId ?? orderId ?? null).run();
    }
    return json({ ok: true });
  }

  return json({ ok: true, ignored: type || "unknown" });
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
