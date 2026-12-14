import { Closing, Faq, HeroTool, Points, Section } from "../Layout";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { DenoiserTool } from "./DenoiserTool";
import { uiStringsFor } from "../../lib/ui-strings";
import { resolveHref } from "../../lib/content";
import type { PageContent, PageSection, Route, SiteConfig } from "../../lib/content";

type AudacityGuidePageProps = { content: PageContent; config: SiteConfig; route?: Route };

/**
 * The Audacity guide: the steps written out, the same denoising working right on the page
 * (the site's own tool, given this page's first screen), and the way on to its neighbours.
 */
export function AudacityGuidePage({ content, config, route }: AudacityGuidePageProps) {
  const t = uiStringsFor(config.language || "en");
  const primary = content.ctas?.[0];
  const routes = Array.isArray(config.routes) ? config.routes : [];
  const cta = content.sections.find((section: PageSection) => section.id === "cta");
  return (
    <>
      <SiteHeader config={config} t={t} currentPath={route?.path} />
      <main id="main">
        <HeroTool id="tool" title={content.h1} intro={content.heroText}>
          <DenoiserTool t={t} />
        </HeroTool>
        {content.sections
          .filter((section: PageSection) => section.id !== "cta")
          .map((section: PageSection) => (
            <Section key={section.id} id={section.id} title={section.title}>
              {section.body}
              {section.items?.length ? (
                <Points items={section.items.map((item) => ({ title: item.title, text: item.body }))} />
              ) : null}
            </Section>
          ))}
        {content.faq?.length ? (
          <Section id="faq" title={content.faqTitle ?? t.faqTitle}>
            <Faq items={content.faq.map((entry) => ({ question: entry.question, answer: entry.answer }))} />
          </Section>
        ) : null}
        <Closing
          id="closing"
          title={cta?.title ?? t.closingTitle}
          line={cta?.body ?? t.closingLine}
          action={
            primary ? (
              <a className="ss-primary" href={primary.href === "/" ? "#tool" : resolveHref(primary.href, routes)}>
                {primary.label}
              </a>
            ) : null
          }
        />
      </main>
      <SiteFooter config={config} t={t} />
    </>
  );
}

export default AudacityGuidePage;
