"use client";

import { useEffect, useState } from "react";

type Recovery = {
  order_id: string;
  tier: string;
  plan_name: string;
  created_at: string;
  checkout_url: string;
};

/**
 * The one recovery reminder (conversion step 8), served in site. It appears
 * only for a checkout the payment provider confirmed expired without payment,
 * only to the signed-in buyer who ticked the reminder consent on the pricing
 * page, and at most once — the Worker marks the order reminded the moment
 * this banner is served, so the same checkout is never reminded again.
 */
export function RecoveryNotice() {
  const [recovery, setRecovery] = useState<Recovery | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/pay/recovery", { credentials: "same-origin" });
        if (!response.ok) return;
        const data = await response.json();
        if (cancelled || !data?.recovery) return;
        setRecovery(data.recovery);
        // Serving this banner is the one reminder: acknowledge it immediately
        // so it can never be served a second time.
        fetch("/api/pay/recovery", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ order_id: data.recovery.order_id }),
        }).catch(() => {});
      } catch {
        /* signed out or offline: no reminder */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!recovery || dismissed) return null;
  const when = new Date(recovery.created_at).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return (
    <div className="ss-recovery-notice" role="status">
      <p>
        Your {recovery.plan_name} checkout from {when} expired before payment —
        you asked us to remind you once. Nothing was charged.
      </p>
      <a className="ss-recovery-cta" href={recovery.checkout_url}>
        Finish the {recovery.plan_name} checkout
      </a>
      <button
        type="button"
        className="ss-recovery-dismiss"
        aria-label="Dismiss the reminder"
        onClick={() => setDismissed(true)}
      >
        ×
      </button>
    </div>
  );
}
