import { Closing, Faq, HeroTool, inline, Points, Section } from "../Layout";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { InvertTool } from "./InvertTool";
import { uiStringsFor } from "../../lib/ui-strings";
import { resolveHref } from "../../lib/content";
import type { PageContent, PageSection, Route, SiteConfig } from "../../lib/content";

type AudioInvertPageProps = { content: PageContent; config: SiteConfig; route?: Route };

/** The polarity inverter's page: the working inverter first, the explanations below, the way back at the end. */
export function AudioInvertPage({ content, config }: AudioInvertPageProps) {
  const t = uiStringsFor(config.language || "en");
  const primary = content.ctas?.[0];
  const routes = Array.isArray(config.routes) ? config.routes : [];
  return (
    <>
      <SiteHeader config={config} t={t} />
      <main id="main">
        <HeroTool id="tool" title={content.h1} intro={content.heroText}>
          <InvertTool t={t} />
        </HeroTool>
        {content.sections.map((section: PageSection) => (
          <Section key={section.id} id={section.id} title={section.title}>
            {section.body}
            {section.steps?.length ? (
              <Points
                items={section.steps.map((step) => ({ title: step.title, text: step.body }))}
                ordered
              />
            ) : null}
            {section.items?.length ? (
              <Points items={section.items.map((item) => ({ title: item.title, text: item.body }))} />
            ) : null}
          </Section>
        ))}
        {content.faq?.length ? (
          <Section id="faq" title={t.faqTitle}>
            <Faq items={content.faq.map((entry) => ({ question: entry.question, answer: entry.answer }))} />
          </Section>
        ) : null}
        <Closing
          id="closing"
          title={t.closingTitle}
          line={t.closingLine}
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

export default AudioInvertPage;
