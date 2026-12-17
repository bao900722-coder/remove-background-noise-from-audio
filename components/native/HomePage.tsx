import { Fragment } from "react";
import { Closing, Faq, HeroTool, Points, Section } from "../Layout";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { DenoiserTool } from "./DenoiserTool";
import { uiStringsFor } from "../../lib/ui-strings";
import { resolveHref } from "../../lib/content";
import type { PageContent, PageImage, PageSection, Route, SiteConfig } from "../../lib/content";
import { imageDerivatives } from "../../lib/images";

type HomePageProps = { content: PageContent; config: SiteConfig; route?: Route };

/** A planned media entry as a figure: derived avif/webp sources when the manifest has them, the caption under. */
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

/** The home's visible last-updated marker: the latest date the page's content carries (strategy commits show_last_updated). */
function lastUpdatedFrom(content: PageContent): string | null {
  const dates = JSON.stringify(content).match(/\d{4}-\d{2}-\d{2}/g);
  return dates ? dates[dates.length - 1] : null;
}

/** The tool's home: the working denoiser as the first screen, the questions below, the way back at the end. */
export function HomePage({ content, config }: HomePageProps) {
  const t = uiStringsFor(config.language || "en");
  const primary = content.ctas?.[0];
  const routes = Array.isArray(config.routes) ? config.routes : [];
  const updated = lastUpdatedFrom(content);
  return (
    <>
      <SiteHeader config={config} t={t} />
      <main id="main">
        <HeroTool id="tool" title={content.h1} intro={content.heroText}>
          <DenoiserTool t={t} />
        </HeroTool>
        {content.sections.map((section: PageSection) => (
          <Fragment key={section.id}>
            {(section.anchors ?? []).map((anchor) => (
              <span key={anchor} id={anchor} aria-hidden="true" />
            ))}
            <Section
            key={section.id}
            id={section.id}
            title={section.title}
            aside={section.image ? <SectionFigure image={section.image} /> : undefined}
          >
            {section.body}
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
                        <td key={cellIndex}>{cell}</td>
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
          </Fragment>
        ))}
        {content.faq?.length ? (
          <Fragment>
            <span id="noise-types" aria-hidden="true" />
            <span id="limitations" aria-hidden="true" />
            <Section id="faq" title={t.faqTitle}>
              <Faq items={content.faq.map((entry) => ({ question: entry.question, answer: entry.answer }))} />
            </Section>
          </Fragment>
        ) : null}
        {updated ? (
          <p className="legal-updated">
            Last updated:{" "}
            {new Date(updated).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}
          </p>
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

export default HomePage;
