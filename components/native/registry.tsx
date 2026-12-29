import type { ComponentType } from "react";

import type { Route, SiteConfig } from "../../lib/site-config";

import type { PageContent } from "../../lib/content";

import { HomePage } from "./HomePage";
import { AudacityGuidePage } from "./AudacityGuidePage";
import { PremiereGuidePage } from "./PremiereGuidePage";
import { NoiseRemovalGuidePage } from "./NoiseRemovalGuidePage";
import { AudioInvertPage } from "./AudioInvertPage";
import { ContactPage } from "./ContactPage";
import { CookiesPage } from "./CookiesPage";
import { PricingPage } from "./PricingPage";
import { PrivacyPage } from "./PrivacyPage";
import { RefundPage } from "./RefundPage";
import { TermsPage } from "./TermsPage";

// AUTO-COMPOSED by the per-route native authoring pass — entries are
// merged per route from each accepted patch; hand edits are overwritten.
// An unregistered route renders the deterministic composition.

export type NativeRouteProps = {
  route: Route;
  content: PageContent;
  config: SiteConfig;
};

export const nativeRoutes: Record<string, ComponentType<NativeRouteProps>> = {
  "/": HomePage,
  "/audacity-noise-reduction/": AudacityGuidePage,
  "/remove-background-noise-in-premiere-pro/": PremiereGuidePage,
  "/how-to-remove-background-noise-from-audio/": NoiseRemovalGuidePage,
  "/audio-invert-online/": AudioInvertPage,
  "/contact/": ContactPage,
  "/cookies/": CookiesPage,
  "/pricing/": PricingPage,
  "/privacy/": PrivacyPage,
  "/refund/": RefundPage,
  "/terms/": TermsPage,
};

