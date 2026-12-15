"use client";
// The owner's analytics tags (analyticsTags in lib/site-config.json), loaded on
// the production build only. Renders nothing on every build and environment:
// the preview, the dev Worker and every non-production build load no analytics
// at all. Each vendor's bootstrap is written here as ordinary code inside the
// effect — never as script text — and only the tag elements themselves are
// appended to document.head, so the page's CSP manifest (its hash scan of
// executable inline scripts) and every measurement host allowlist stay true to
// what the page actually loads.
import { useEffect } from "react";
import { siteConfig } from "@/lib/site-config";

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    clarity?: ((...args: unknown[]) => void) & { q?: unknown[] };
  }
}

export function SiteAnalytics(): null {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_BUILD_ENV !== "production") return;
    const tags = siteConfig.analyticsTags;
    if (!tags) return;

    const head = document.head;
    const appendTag = (src: string, attrs: Record<string, string> = {}) => {
      const element = document.createElement("script");
      element.src = src;
      element.async = true;
      for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
      head.appendChild(element);
    };

    // GA4: the gtag bootstrap, then Google's tag loader.
    const ga4 = tags.ga4;
    if (ga4) {
      window.dataLayer = window.dataLayer || [];
      window.gtag = function gtag() {
        window.dataLayer!.push(arguments);
      };
      window.gtag("js", new Date());
      window.gtag("config", ga4);
      appendTag(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga4)}`);
    }

    // Google Tag Manager: the container's data-layer seed, then its loader.
    const gtm = tags.gtm;
    if (gtm) {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
      appendTag(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gtm)}`);
    }

    // Microsoft Clarity: the queue shim, then its tag loader.
    const clarity = tags.clarity;
    if (clarity) {
      window.clarity =
        window.clarity ||
        function clarity(...args: unknown[]) {
          (window.clarity!.q = window.clarity!.q || []).push(args);
        };
      appendTag(`https://www.clarity.ms/tag/${encodeURIComponent(clarity)}`);
    }

    // Cloudflare Web Analytics: the beacon carries the token as JSON.
    const cloudflare = tags.cloudflare;
    if (cloudflare) {
      appendTag("https://static.cloudflareinsights.com/beacon.min.js", {
        "data-cf-beacon": JSON.stringify({ token: cloudflare }),
      });
    }

    // Plausible: the loader URL itself is owner configuration (never written here).
    const plausible = tags.plausible;
    if (plausible?.src) {
      appendTag(plausible.src, { "data-domain": plausible.domain ?? siteConfig.domain });
    }
  }, []);

  return null;
}
