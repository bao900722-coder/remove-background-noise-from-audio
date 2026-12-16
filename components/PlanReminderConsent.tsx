"use client";

import { useEffect, useState } from "react";

/**
 * The buyer's explicit consent for the one recovery reminder (conversion step
 * 8). The box is unticked by default, so the Worker records remind_consent
 * only when the buyer themselves ticks it — an unticked checkout never gets a
 * reminder, and a ticked checkout gets at most the one.
 */
export function PlanReminderConsent() {
  const [consent, setConsent] = useState(false);

  useEffect(() => {
    document.querySelectorAll<HTMLAnchorElement>("a[data-shipsite-checkout]").forEach((anchor) => {
      const href = anchor.getAttribute("href");
      if (!href) return;
      try {
        const url = new URL(href, window.location.origin);
        if (consent) url.searchParams.set("remind", "1");
        else url.searchParams.delete("remind");
        const query = url.searchParams.toString();
        anchor.setAttribute("href", url.pathname + (query ? `?${query}` : ""));
      } catch {
        /* keep the original href */
      }
    });
  }, [consent]);

  return (
    <label className="ss-reminder-consent">
      <input
        type="checkbox"
        checked={consent}
        onChange={(event) => setConsent(event.target.checked)}
      />
      <span>
        If I leave a checkout unfinished, remind me once here next time I visit
        — one reminder, only if the checkout really expired without payment.
        Leave this unticked and we never remind you.
      </span>
    </label>
  );
}
