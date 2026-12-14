"use client";

import { useEffect } from "react";
import { siteConfig } from "@/lib/site-config";

/**
 * The owner's analytics tags, from lib/site-config.json (key analyticsTags).
 *
 * Renders nothing: in a useEffect, on the production build only
 * (NEXT_PUBLIC_BUILD_ENV=production — previews never measure), it appends each
 * configured vendor's tag to document.head with document.createElement, and
 * writes every vendor's bootstrap as ordinary code, never as script text.
 * Vendors: GA4, Clarity, Google Tag Manager, Cloudflare Web Analytics, Plausible.
 * Every address this file names is one of the five vendors' own: no other host.
 */

type PlausibleTags = { src?: string; domain?: string };
type AnalyticsTags = {
  ga4?: string;
  clarity?: string;
  cloudflare?: string;
  gtm?: string;
  plausible?: PlausibleTags;
};

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    clarity?: ((...args: unknown[]) => void) & { q?: unknown[] };
  }
}

export default function AnalyticsTags() {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_BUILD_ENV !== "production") return;
    const tags = siteConfig.analyticsTags as AnalyticsTags | undefined;
    if (!tags || typeof tags !== "object") return;

    // Append one vendor tag. The marker keeps React's effect contract honest:
    // a script already appended by this component is never appended twice.
    const append = (key: string, src: string, attributes: Record<string, string> = {}) => {
      if (document.head.querySelector(`script[data-shipsite-analytics="${key}"]`)) return;
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.setAttribute("data-shipsite-analytics", key);
      for (const [name, value] of Object.entries(attributes)) {
        script.setAttribute(name, value);
      }
      document.head.appendChild(script);
    };

    // GA4 — gtag bootstrap, then the loader with the measurement id.
    if (tags.ga4) {
      window.dataLayer = window.dataLayer || [];
      window.gtag = function gtag() {
        window.dataLayer?.push(arguments);
      };
      window.gtag("js", new Date());
      window.gtag("config", tags.ga4);
      append("ga4", `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(tags.ga4)}`);
    }

    // Clarity — the queue stub, then the project tag.
    if (tags.clarity) {
      window.clarity = window.clarity || function clarity(...args: unknown[]) {
        (window.clarity!.q = window.clarity!.q || []).push(args);
      };
      append("clarity", `https://www.clarity.ms/tag/${encodeURIComponent(tags.clarity)}`);
    }

    // Google Tag Manager — the gtm.js data-layer event, then the container.
    if (tags.gtm) {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
      append("gtm", `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(tags.gtm)}`);
    }

    // Cloudflare Web Analytics — the beacon with its token.
    if (tags.cloudflare) {
      append("cloudflare", "https://static.cloudflareinsights.com/beacon.min.js", {
        "data-cf-beacon": JSON.stringify({ token: tags.cloudflare }),
      });
    }

    // Plausible — the script address comes from the config, never written here.
    if (tags.plausible?.src) {
      append(
        "plausible",
        tags.plausible.src,
        tags.plausible.domain ? { "data-domain": tags.plausible.domain } : {},
      );
    }
  }, []);

  return null;
}
