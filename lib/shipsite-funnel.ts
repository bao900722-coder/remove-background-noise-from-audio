// The selling funnel's one delegate. The scaffold's note says the platform build writes lib/shipsite-funnel.js
// from shared/selling-funnel.ts FUNNEL_RUNTIME_SOURCE every time; on this tree that write never happened
// (run_build_check, 2026-12-14: Module not found for the import from lib/shipsite-events.ts and
// components/SiteEvents.tsx), so the site carries the runtime itself, to the declared API in
// lib/shipsite-funnel.d.ts. It reports paywall_shown and cta_click from the data-shipsite-paywall /
// data-shipsite-cta marks; the first install on a page wins. lib/shipsite-events.ts reads `.ref` (a checkout
// reference, kept only where the visit is linkable) and calls `.refresh()` when consent changes.

export const eventAliases: Readonly<Record<string, string>> = {
  paywall: "paywall_shown",
  show_paywall: "paywall_shown",
  paywall_view: "paywall_shown",
  cta: "cta_click",
  buy_click: "cta_click",
  upgrade_click: "cta_click",
  checkout_click: "cta_click",
  price_view: "price_view",
  pricing_view: "price_view",
  first_paid_use: "first_paid_use",
};

type Props = Record<string, string | number | boolean>;
type Delegate = {
  ref: string;
  refresh: () => void;
};

const REF_KEY = "shipsite_ref";
const REF_RE = /^[0-9a-f]{16}$/;
const CHECKOUT_HREF = /\/api\/pay\/(?:checkout|portal)/;

function hex16(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function markProps(el: Element): Props {
  const props: Props = {};
  const take = (name: string, attr: string) => {
    const value = el.getAttribute(attr);
    if (value) props[name] = value.slice(0, 120);
  };
  take("product", "data-product");
  take("offer", "data-shipsite-offer");
  take("moment", "data-shipsite-moment");
  take("where", "data-shipsite-where");
  take("reason", "data-shipsite-reason");
  take("variant", "data-variant");
  return props;
}

const onScreen = (el: Element): boolean => {
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const top = rect.top;
  return rect.bottom > 0 && top < (window.innerHeight || 100000);
};

export function installShipsiteFunnel(track: (name: string, props: Props) => void, mayReport: () => boolean = () => true): unknown {
  const w = window as any;
  if (!w) return null;
  if (w.__shipsiteFunnel) return w.__shipsiteFunnel; // the first install on a page wins

  const state: { ref: string; reported: WeakSet<Element> } = { ref: "", reported: new WeakSet() };
  try {
    const kept = w.sessionStorage?.getItem(REF_KEY);
    if (typeof kept === "string" && REF_RE.test(kept)) state.ref = kept;
  } catch { /* storage unavailable */ }

  // paywall_shown: a data-shipsite-paywall mark as it becomes visible, once per element per page load.
  const seen = new Set<Element>();
  const reportPaywall = (el: Element, force = false): void => {
    if (!force && state.reported.has(el)) return;
    state.reported.add(el);
    if (mayReport()) track("paywall_shown", markProps(el));
  };
  const scanPaywalls = (): void => {
    for (const el of Array.from(document.querySelectorAll("[data-shipsite-paywall]"))) {
      if (seen.has(el)) continue;
      seen.add(el);
      io ? io.observe(el) : (onScreen(el) && reportPaywall(el));
    }
  };
  const io = typeof IntersectionObserver === "function"
    ? new IntersectionObserver((entries) => {
        for (const entry of entries) if (entry.isIntersecting) reportPaywall(entry.target);
      }, { threshold: 0.25 })
    : null;
  scanPaywalls();
  // Marks can appear after the result renders (an offer card under an export); watch the tree for new ones.
  new MutationObserver(() => scanPaywalls()).observe(document.documentElement, { subtree: true, childList: true });

  // cta_click: a press on any data-shipsite-cta control, reported before the browser leaves for checkout.
  document.addEventListener("click", (event: MouseEvent) => {
    if (event.defaultPrevented) return;
    const el = (event.target as Element | null)?.closest?.("[data-shipsite-cta]") as Element | null;
    if (!el) return;
    if (el.hasAttribute("data-shipsite-checkout") || CHECKOUT_HREF.test(el.getAttribute("href") || "")) {
      const ref = state.ref || hex16();
      state.ref = ref;
      try { w.sessionStorage?.setItem(REF_KEY, ref); } catch { /* storage unavailable */ }
    }
    if (mayReport()) track("cta_click", markProps(el));
  }, true);

  const delegate: Delegate = {
    get ref() { return state.ref; },
    set ref(value: string) { if (typeof value === "string" && REF_RE.test(value)) state.ref = value; },
    refresh: () => {
      // Consent changed (lib/shipsite-events allowMeasurement): re-read the reference and re-report a paywall
      // that is on screen now, including one whose first report went out before the visitor agreed.
      try {
        const kept = w.sessionStorage?.getItem(REF_KEY);
        if (typeof kept === "string" && REF_RE.test(kept)) state.ref = kept;
      } catch { /* storage unavailable */ }
      for (const el of Array.from(document.querySelectorAll("[data-shipsite-paywall]"))) {
        if (onScreen(el)) reportPaywall(el, true);
      }
    },
  };
  w.__shipsiteFunnel = delegate;
  return delegate;
}
