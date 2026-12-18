import { type ReactNode } from "react";

import { Closing, Faq, Points, Section } from "../Layout";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { uiStringsFor } from "../../lib/ui-strings";
import { resolveHref } from "../../lib/content";
import type { PageContent, PageSection, Route, SiteConfig } from "../../lib/content";

type NoiseRemovalGuidePageProps = { content: PageContent; config: SiteConfig; route?: Route };

const MARKDOWN_TOKEN = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
const SAFE_HREF = /^(?:[/#?]|mailto:)/i;

/** The copy as the writer wrote it: its **bold** is strong, its [text](href) links are links. */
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

/** A copy block as paragraphs; consecutive "- " lines render as the list they are. */
function prose(node: ReactNode): ReactNode {
  if (typeof node !== "string") return node;
  const blocks = node
    .split(/\n{2,}/)
    .filter((text) => text.trim());
  return blocks.map((block, index) => {
    const lines = block.split("\n").filter((line) => line.trim());
    if (lines.length > 1 && lines.every((line) => line.trimStart().startsWith("- "))) {
      return (
        <ul key={index}>
          {lines.map((line, lineIndex) => (
            <li key={lineIndex}>{rich(line.trimStart().slice(2))}</li>
          ))}
        </ul>
      );
    }
    return <p key={index}>{rich(lines.join(" "))}</p>;
  });
}

/**
 * The noise-removal guide: the steps and the per-source fixes the copy carries,
 * the way on to the free browser tool at home, and back to the desktop guides.
 * No tool here — the guide hands the reader to the tool rather than embedding it again.
 */
export function NoiseRemovalGuidePage({ content, config, route }: NoiseRemovalGuidePageProps) {
  const t = uiStringsFor(config.language || "en");
  const primary = content.ctas?.[0];
  const routes = Array.isArray(config.routes) ? config.routes : [];
  const cta = content.sections.find((section: PageSection) => section.id === "cta");
  return (
    <>
      <SiteHeader config={config} t={t} currentPath={route?.path} />
      <main id="main">
        <Section id="answer" level={1} title={content.h1} lead={content.heroText} />
        {content.sections
          .filter((section: PageSection) => section.id !== "cta")
          .map((section: PageSection) => (
            <Section key={section.id} id={section.id} title={section.title}>
              {prose(section.body)}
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

export default NoiseRemovalGuidePage;
