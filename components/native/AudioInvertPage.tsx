import type { ReactNode } from "react";

import { Closing, Faq, HeroTool, Points, Section } from "../Layout";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { uiStringsFor } from "../../lib/ui-strings";
import { resolveHref } from "../../lib/content";
import type { PageContent, PageSection, Route, SiteConfig } from "../../lib/content";

import { AudioInvertTool } from "./AudioInvertTool";

type AudioInvertPageProps = { content: PageContent; config: SiteConfig; route?: Route };

const MARKDOWN_TOKEN = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
const SAFE_HREF = /^(?:[/#?]|mailto:)/i;

/** The copy's own **bold** and [text](href) links, rendered. */
function rich(node: ReactNode): ReactNode {
  if (typeof node !== "string") return node;
  if (!node.includes("**") && !node.includes("](")) return node;
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of node.matchAll(MARKDOWN_TOKEN)) {
    if (match.index > last) parts.push(node.slice(last, match.index));
    const bold = match[1];
    const href = match[3];
    if (bold !== undefined) {
      parts.push(<strong key={`b-${match.index}`}>{bold}</strong>);
    } else if (href !== undefined) {
      parts.push(SAFE_HREF.test(href) ? <a key={match.index} href={href}>{match[2]}</a> : match[2]);
    }
    last = match.index + match[0].length;
  }
  if (last < node.length) parts.push(node.slice(last));
  return parts;
}

/** A copy block as paragraphs. */
function prose(node: ReactNode): ReactNode {
  if (typeof node !== "string") return node;
  return node
    .split(/\n{2,}/)
    .filter((text) => text.trim())
    .map((block, index) => <p key={index}>{rich(block)}</p>);
}

/**
 * /audio-invert-online — the "audio invert online" tool page. The page's own
 * invert tool runs on the same on-device engine pattern as the home noise
 * removal tool (decode → process → WAV export, nothing uploaded); the copy
 * below it explains the three steps, the before/after of a real invert and
 * the jobs polarity inversion does, then hands back to the noise tool.
 */
export function AudioInvertPage({ content, config, route }: AudioInvertPageProps) {
  const t = uiStringsFor(config.language || "en");
  const routes = Array.isArray(config.routes) ? config.routes : [];
  const cta = content.sections.find((section: PageSection) => section.id === "cta");
  const primary = content.ctas?.[0];
  const sections = content.sections.filter((section: PageSection) => section.id !== "cta");
  const how = sections.find((section: PageSection) => section.id === "how-it-works");

  return (
    <>
      <SiteHeader config={config} t={t} currentPath={route?.path} />
      <main id="main">
        <HeroTool id="invert-tool" title={content.h1} intro="Everything runs in this tab — nothing is uploaded, and the result downloads as a standard WAV.">
          <AudioInvertTool />
        </HeroTool>

        {how ? (
          <Section id={how.id} title={how.title} lead={how.body}>
            {how.steps?.length ? (
              <ol>
                {how.steps.map((step, index) => (
                  <li key={step.title ?? index}>
                    <strong>{step.title}</strong>
                    {step.body ? <> — {rich(step.body)}</> : null}
                  </li>
                ))}
              </ol>
            ) : null}
          </Section>
        ) : null}

        {sections
          .filter((section: PageSection) => section.id !== "how-it-works")
          .map((section: PageSection) => (
            <Section key={section.id} id={section.id} title={section.title} lead={section.body}>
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
          id="cta"
          title={cta?.title ?? t.closingTitle}
          line={cta?.body ? rich(cta.body) : t.closingLine}
          action={
            primary ? (
              <a className="ss-primary" href={resolveHref(primary.href, routes)}>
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
