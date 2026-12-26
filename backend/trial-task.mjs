// trial_task settlement: one server-only measurement row per logical job,
// written by the Worker's own cloud-lane code into shipsite_events.
//
// Contract (fixed project prj_1e7cccce-c6a, this Worker's SHIPSITE_PROJECT_ID):
//   id       = "evs_" + first 16 lowercase hex of SHA-256 of the UTF-8 JSON
//              array ["trial_task", projectId, stableJobId]  (INSERT OR IGNORE)
//   props    = { access, outcome, cost_micros, allowance, hit, covered_from }
//   access   "free" | "paid" — from the entitlement actually reserved for the
//              job (tier row incl. pack tiers), never from lane, page, price or
//              current plan.
//   outcome  "ok" only for a usable delivery (bytes served from the result
//              object); "error" otherwise.
//   cost_micros  actual total USD millionths incl. retries. The Replicate
//              prediction response carries no cost figure, so the Worker has no
//              reliable evidence of spend: null, never inferred from price.
//   allowance    the free tier's limit per 30 days under this policy (0 cloud
//              minutes; the free lane is on-device).
//   hit      1 once per account reaching that limit (a job request rejected for
//              quota), else 0.
//   covered_from ISO instant measurement has covered continuously and
//              completely under this policy — the policy's start. Jobs and
//              attempts before it are not settled (never invented).
//
// Browser-reported events named "trial_task" are refused in api.mjs
// (REFUSED_EVENT_NAMES): this record is written by the server path only.
// Owner, QA-probe, sample and test accounts are never settled.

/** Measurement under this policy is continuous and complete only from here. */
export const TRIAL_TASK_COVERED_FROM = "2026-12-26T00:00:00.000Z";

/** The free limit per 30 days this policy measures against (free tier). */
export const TRIAL_TASK_FREE_ALLOWANCE_PER_30D = 0;

/** The free allowance is measured over a 30-day window. */
export const TRIAL_TASK_ALLOWANCE_WINDOW_DAYS = 30;

const OWNER_EMAILS = new Set(["bao900722@gmail.com"]);
const TEST_EMAIL_RE = /(^probe\+|^[^@]*\+qa|\+sample|\+test|@example\.com$)/i;

/** True when this account is the owner's, a QA probe, or a sample/test account. */
export function isUnmeasuredAccount(accountId, email) {
  const id = String(accountId ?? "");
  const mail = String(email ?? "").toLowerCase();
  return (
    id === "qa-probe" ||
    OWNER_EMAILS.has(mail) ||
    TEST_EMAIL_RE.test(mail) ||
    (!mail && !id)
  );
}

async function sha256Hex(text) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  let hex = "";
  for (const byte of digest) hex += byte.toString(16).padStart(2, "0");
  return hex;
}

/** The deterministic event id: evs_ + first 16 lowercase hex of the digest. */
export async function trialTaskEventId(projectId, stableJobId) {
  const digest = await sha256Hex(JSON.stringify(["trial_task", projectId, stableJobId]));
  return `evs_${digest.slice(0, 16)}`;
}

/** A stable id for a logical job rejected before it got a cloud_jobs row. */
export async function rejectedAttemptJobId(accountId, fileKey, windowIso) {
  const digest = await sha256Hex(`rej|${accountId}|${fileKey}|${windowIso}`);
  return `rej_${digest.slice(0, 16)}`;
}

/**
 * Write one trial_task row (INSERT OR IGNORE, so replays and duplicate
 * settlement of the same logical job are no-ops). Never throws: measurement
 * must not break the lane it measures.
 */
export async function settleTrialTask(env, job) {
  try {
    const projectId = env.SHIPSITE_PROJECT_ID;
    if (!env.DB || !projectId || !job || !job.stableJobId) return false;
    if (isUnmeasuredAccount(job.accountId, job.email)) return false;
    const access = job.access === "free" || job.access === "paid" ? job.access : null;
    if (!access) return false;
    const outcome = job.outcome === "ok" || job.outcome === "error" ? job.outcome : null;
    const props = {
      access,
      outcome,
      cost_micros: Number.isFinite(job.costMicros) && job.costMicros >= 0 ? Math.round(job.costMicros) : null,
      allowance: TRIAL_TASK_FREE_ALLOWANCE_PER_30D,
      hit: job.hit ? 1 : 0,
      covered_from: TRIAL_TASK_COVERED_FROM,
    };
    const id = await trialTaskEventId(projectId, job.stableJobId);
    await env.DB
      .prepare(
        "INSERT OR IGNORE INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?1, 'trial_task', '/api/denoise/cloud', ?2, ?3, NULL)"
      )
      .bind(id, JSON.stringify(props), job.occurredAt ?? new Date().toISOString())
      .run();
    return true;
  } catch (error) {
    console.error("trial_task-failed", error && error.name ? error.name : "error");
    return false;
  }
}
