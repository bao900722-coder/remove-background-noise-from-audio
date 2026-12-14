import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { uiStringsFor } from "../../lib/ui-strings";
import type { NativeRouteProps } from "./registry";
import { LegalDocument } from "./LegalDocument";

export function CookiesPage({ content, config, route }: NativeRouteProps) {
  const t = uiStringsFor(config.language || "en");
  return (
    <>
      <SiteHeader config={config} t={t} currentPath={route.path} />
      <LegalDocument content={content} t={t} config={config} />
      <SiteFooter config={config} t={t} />
    </>
  );
}
