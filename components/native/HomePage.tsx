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

/** The tool's home: the working denoiser as the first screen, the questions below, the way back at the end. */
export function HomePage({ content, config }: HomePageProps) {
  const t = uiStringsFor(config.language || "en");
  const primary = content.ctas?.[0];
  const paidPlan = content.ctas?.[1];
  const routes = Array.isArray(config.routes) ? config.routes : [];
  return (
    <>
      <SiteHeader config={config} t={t} />
      <main id="main">
        <HeroTool
          id="tool"
          title={content.h1}
          intro={
            <>
              <p>{renderCopy(content.heroText)}</p>
              {paidPlan ? (
                <a className="ss-secondary" href={resolveHref(paidPlan.href, routes)}>
                  {paidPlan.label}
                </a>
              ) : null}
            </>
          }
        >
          <DenoiserTool t={t} />
        </HeroTool>
        {content.sections.map((section: PageSection) => (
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

export default HomePage;


function renderCopy(value: string) {
  const text = String(value ?? "");
  const chunks = text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/g);
  return chunks.map((chunk, index) => {
    const bold = /^\*\*([^*]+)\*\*$/.exec(chunk);
    if (bold) return <strong key={index}>{bold[1]}</strong>;
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(chunk);
    if (!link) return chunk;
    const label = link[1];
    const href = link[2];
    if (href.startsWith("https://")) {
      return <a key={index} href={href} data-prose-link="" rel="nofollow noopener" target="_blank">{label}</a>;
    }
    return <a key={index} href={href} data-prose-link="">{label}</a>;
  });
}
