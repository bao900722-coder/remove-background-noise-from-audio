import { Closing, HeroTool, inline, Points, Section } from "../Layout";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { DenoiserTool } from "./DenoiserTool";
import { uiStringsFor } from "../../lib/ui-strings";
import { resolveHref } from "../../lib/content";
import type { PageContent, PageImage, PageSection, Route, SiteConfig } from "../../lib/content";
import { imageDerivatives } from "../../lib/images";

type AudacityGuidePageProps = { content: PageContent; config: SiteConfig; route?: Route };

/** A planned media entry as a figure, the way the home renders one. */
function SectionFigure({ image }: { image: PageImage }) {
  const derived = imageDerivatives(image.src);
  return (
    <figure className="ss-media-figure">
      <picture>
        {derived?.sources.map((source) => (
          <source key={source.type} type={source.type} srcSet={source.srcSet} />
        ))}
        <img src={image.src} alt={image.alt} width={derived?.width} height={derived?.height} loading="lazy" />
      </picture>
      {image.caption ? <figcaption>{image.caption}</figcaption> : null}
    </figure>
  );
}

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
            <Section
              key={section.id}
              id={section.id}
              title={section.title}
              aside={section.image ? <SectionFigure image={section.image} /> : undefined}
            >
              {inline(section.body)}
              {section.table ? (
                <table>
                  {section.table.caption ? <caption>{section.table.caption}</caption> : null}
                  <thead>
                    <tr>
                      {section.table.columns.map((column) => (
                        <th key={column} scope="col">{column}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {section.table.rows.map((row, index) => (
                      <tr key={index}>
                        {row.cells.map((cell, cellIndex) => (
                          <td key={cellIndex}>{inline(cell)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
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
          <Section id="faq" title={content.faqTitle ?? t.faqTitle}>
            <div className="ss-faq">
              {content.faq.map((entry) => (
                <div key={entry.question} className="ss-faq-item">
                  <h3>{entry.question}</h3>
                  {String(entry.answer).split(/\n{2,}/).map((para, i) => (
                    <p key={i} className="section-body">{inline(para)}</p>
                  ))}
                </div>
              ))}
            </div>
          </Section>
        ) : null}
        <Closing
          id="cta"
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
