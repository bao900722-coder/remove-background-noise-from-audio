import { inline } from "../Layout";
import type { PageContent } from "../../lib/content";
import type { SiteConfig } from "../../lib/site-config";
import type { UiStrings } from "../../lib/ui-strings";

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" });

type WithSchema = { schema?: { dateModified?: string } };

/**
 * Body paragraphs split on blank lines; consecutive "- " lines inside a
 * paragraph render as one list, so breach consequences scan as bullets while
 * the approved copy text stays untouched.
 */
function renderBody(body: string) {
  return body
    .split("\n\n")
    .map((para, paraIndex) => {
      const lines = para.split("\n");
      const runs: { bullet: boolean; items: string[] }[] = [];
      for (const line of lines) {
        const bullet = line.startsWith("- ");
        const text = bullet ? line.slice(2) : line;
        const last = runs[runs.length - 1];
        if (last && last.bullet === bullet) last.items.push(text);
        else runs.push({ bullet, items: [text] });
      }
      return (
        <div key={paraIndex}>
          {runs.map((run, index) =>
            run.bullet ? (
              <ul key={index} className="legal-list">
                {run.items.map((item, itemIndex) => (
                  <li key={itemIndex}>{inline(item)}</li>
                ))}
              </ul>
            ) : (
              <p key={index}>{inline(run.items.join(" "))}</p>
            ),
          )}
        </div>
      );
    });
}

/**
 * The site's one legal document: an h1, the plain lead, an anchor list when the
 * page has enough sections to need one, then each section's full text at reading
 * measure. Every page renders its own approved copy through it.
 */
export function LegalDocument({ content, t, config }: { content: PageContent; t: UiStrings; config?: SiteConfig }) {
  const sections = content.sections ?? [];
  const updated = (content as WithSchema).schema?.dateModified;
  return (
    <main id="main" className="legal-page">
      <article className="legal-article">
      <header className="legal-head">
        <h1>{content.h1}</h1>
        <p className="legal-lead">{inline(String(content.heroText ?? ""))}</p>
        {updated ? (
          <p className="legal-updated">
            {t.legalUpdated}{" "}
            <time dateTime={updated}>{dateFormat.format(new Date(`${updated}T00:00:00Z`))}</time>
          </p>
        ) : null}
        {sections.length >= 3 ? (
          <nav className="legal-toc" aria-label={t.legalTocLabel}>
            <ul>
              {sections.map((section) => (
                <li key={section.id}>
                  <a href={`#${section.id}`}>{section.title}</a>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
      </header>
      <div className="legal-body">
        {sections.map((section) => (
          <section key={section.id} id={section.id} className="legal-section">
            <h2>{section.title}</h2>
            {renderBody(section.body ?? "")}
            {section.list?.length ? (
              <ul className="legal-list">
                {section.list.map((entry, index) => (
                  <li key={index}>{inline(entry)}</li>
                ))}
              </ul>
            ) : null}
          </section>
        ))}
        {config?.contactEmail ? (
          <p className="legal-contact">
            Questions about this document:{" "}
            <a href={`mailto:${config.contactEmail}`}>{config.contactEmail}</a>
          </p>
        ) : null}
      </div>
      </article>
    </main>
  );
}
