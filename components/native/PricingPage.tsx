import { Closing, Faq, PlanCard, Plans, Section, inline } from "../Layout";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { PlanReminderConsent } from "../PlanReminderConsent";
import { YearlyCardPrice } from "./YearlyCardPrice";
import { uiStringsFor } from "../../lib/ui-strings";
import { resolveHref } from "../../lib/content";
import type { PageContent, PageSection, Route, SiteConfig } from "../../lib/content";

type PricingPageProps = { content: PageContent; config: SiteConfig; route?: Route };
type PlanTable = { caption?: string; columns: readonly string[]; rows: readonly { cells: readonly string[] }[] };
type SectionWithTable = PageSection & { table?: PlanTable };

/** The pricing contract's price for each card, in the order the plans section's items carry them. */
const PLAN_PRICES = [
  { amount: "$0", kind: "free" },
  { amount: "$9.99", kind: "month" },
  { amount: "$8.25", kind: "month" },
  { amount: "$19.99", kind: "month" },
  { amount: "$19.99", kind: "month" },
  { amount: "$12.49", kind: "once" },
] as const;

/** The monthly Creator plan is the page's recommended tier. */
const FEATURED_PLAN = 1;
const YEARLY_PLANS = new Set([2, 4]);

/** The pricing contract's tier id for each card, in the order the plans section's items carry them. */
const PLAN_TIERS = ["free", "creator", "creator-annual", "studio", "studio-annual", "pack-3h"] as const;

/** The one checkout link a paid plan's card carries: the site's own route, tagged for the funnel. */
function planCheckout(tierId: string, planName: string) {
  return (
    <a
      className="ss-button ss-primary ss-plan-buy"
      href={`/api/pay/checkout?plan=${tierId}`}
      data-shipsite-checkout
      data-product={tierId}
      data-shipsite-cta
      data-shipsite-moment="page"
      rel="nofollow"
    >
      {`Get ${planName}`}
    </a>
  );
}

function splitPlanName(title: string): [string, string] {
  const cut = title.indexOf(" — ");
  return cut === -1 ? [title, ""] : [title.slice(0, cut), title.slice(cut + 3)];
}

/** The plan copy as feature bullets; a lead-in that only restates the card's big price becomes the price. */
function planFeatures(body: string, amount: string): string[] {
  const sentences = body.split(/(?<=[.!?])\s+(?=[A-Z"$])/);
  if (sentences.length > 1 && sentences[0].startsWith(amount) && sentences[0].length <= amount.length + 12) {
    sentences.shift();
  }
  return sentences;
}

/** The comparison and billing tables share one markup: caption, columns, first cell of each row as its row head. */
function PlanTableView({ table }: { table: PlanTable }) {
  return (
    <div className="ss-scroll">
      <table className="ss-table pricing-table">
        {table.caption ? <caption>{table.caption}</caption> : null}
        <thead>
          <tr>
            {table.columns.map((column) => (
              <th scope="col" key={column}>{column}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row) => (
            <tr key={row.cells[0]}>
              {row.cells.map((cell, cellIndex) =>
                cellIndex === 0 ? (
                  <th scope="row" key={cellIndex}>{cell}</th>
                ) : (
                  <td key={cellIndex}>{cell}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Pricing: the tiers side by side, the comparison table, billing questions, and the way back to the free tool. */
export function PricingPage({ content, config, route }: PricingPageProps) {
  const t = uiStringsFor(config.language || "en");
  const routes = Array.isArray(config.routes) ? config.routes : [];
  const primary = content.ctas?.[0];
  const ctaHref = primary ? resolveHref(primary.href, routes) : "/";
  const terms = [t.planFreeTerms, t.cardTermsMonth, t.cardTermsYear, t.cardTermsMonth, t.cardTermsYear, t.cardTermsPack];
  let faqShown = false;
  // Each quota sentence renders once per plan: a card whose billing twin repeats a sentence loses the repeat.
  const featureSeen = new Set<string>();
  const dedupeFeatures = (features: (string | false | undefined)[]): string[] => {
    const kept: string[] = [];
    for (const feature of features) {
      const text = typeof feature === "string" ? feature.trim() : "";
      if (text && !featureSeen.has(text)) {
        featureSeen.add(text);
        kept.push(text);
      }
    }
    return kept;
  };
  // The lead keeps the first paragraph only; the rest moves below the plans so a price is on the first screen.
  const heroParagraphs = String(content.heroText ?? "").split(/\n{2,}/).filter((paragraph) => paragraph.trim());
  const whyCloud = heroParagraphs.slice(1);
  const whyTitle = whyCloud.length ? whyCloud[0].split(/(?<=\?)\s*/)[0] : "";
  const whyLead = whyCloud.length ? whyCloud[0].slice(whyTitle.length).trim() : "";

  return (
    <>
      <SiteHeader config={config} t={t} currentPath={route?.path} />
      <main id="main" className="pricing-page">
        <header className="pricing-head">
          <h1>{content.h1}</h1>
          <p className="pricing-lead">{inline(heroParagraphs[0] ?? "")}</p>
        </header>
        {content.sections.map((section: PageSection) => {
          const table = (section as SectionWithTable).table;
          if (section.id === "faq" && table && !faqShown && content.faq?.length) {
            faqShown = true;
            return (
              <Section key={section.id} id={section.id} title={section.title} lead={section.body} className="pricing-faq">
                <PlanTableView table={table} />
                <Faq items={content.faq.map((entry) => ({ question: entry.question, answer: entry.answer }))} />
              </Section>
            );
          }
          if (table) {
            return (
              <Section key={section.id} id={section.id} title={section.title} lead={section.body} className="pricing-compare">
                <div className="ss-scroll">
                  <table className="ss-table pricing-table">
                    {table.caption ? <caption>{table.caption}</caption> : null}
                    <thead>
                      <tr>
                        {table.columns.map((column) => (
                          <th scope="col" key={column}>{column}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {table.rows.map((row) => (
                        <tr key={row.cells[0]}>
                          {row.cells.map((cell, cellIndex) =>
                            cellIndex === 0 ? (
                              <th scope="row" key={cellIndex}>{cell}</th>
                            ) : (
                              <td key={cellIndex}>{cell}</td>
                            ),
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Section>
            );
          }
          if (section.items?.length) {
            return (
            <>
              <Section key={section.id} id={section.id} title={section.title} className="pricing-plans-section">
                <Plans periods={{ month: t.billingMonthly, year: t.billingAnnual }} defaultPeriod="month">
                  {[[0], [1, 3], [2, 4], [5]].map(indices => {
                    const items = Array.isArray(section.items) ? section.items : [];
                    // A group whose card copy is missing or malformed is skipped, never read into.
                    if (!indices.every((i) => !!items[i] && typeof items[i].title === "string")) return null;
                    const first = indices[0];
                    const yearly = YEARLY_PLANS.has(first);
                    const pair = indices.length > 1;
                    const [name, tag] = splitPlanName(items[first].title ?? "");
                    const group = yearly ? "annual" : "monthly";
                    return (
                      <PlanCard key={first}
                        name={pair ? (yearly ? t.billingAnnual : t.billingMonthly) : name}
                        price={yearly
                          ? <YearlyCardPrice options={indices.map((i) => ({ tier: PLAN_TIERS[i], amount: PLAN_PRICES[i].amount }))} />
                          : first === 0 ? PLAN_PRICES[0].amount : PLAN_PRICES[first].amount}
                        period={first === 0 ? undefined : first === 5 ? t.priceOnce : t.pricePerMonth}
                        terms={terms[first]}
                        features={first === 0 ? dedupeFeatures([tag, ...planFeatures(String(items[first].body ?? ""), PLAN_PRICES[first].amount)]) : []}
                        featured={first === FEATURED_PLAN || undefined}
                        billing={pair ? (yearly ? "year" : "month") : undefined}
                        action={first === 0 ? undefined : indices.map(i => (
                          <div key={i} className="minute-buy">{planCheckout(PLAN_TIERS[i], splitPlanName(items[i].title ?? "")[0])}</div>
                        ))}
                      >
                        {first !== 0 && indices.map(i => {
                          const [title, subtitle] = splitPlanName(items[i].title ?? "");
                          const minutes = i === 3 || i === 4 ? 400 : 180;
                          const amount = PLAN_PRICES[i].amount;
                          const cost = yearly ? (i === 2 ? 99 : 199) : Number(amount.slice(1));
                          return (
                            <label key={i} className="minute-option" data-shipsite-plan-option="" data-product={PLAN_TIERS[i]}>
                              <input type="radio" name={pair ? group : "pack"} value={PLAN_TIERS[i]} defaultChecked={i === (pair && yearly ? indices[indices.length - 1] : first)} />
                              <strong> {pair ? title : amount + " " + t.priceOnce}</strong>
                              {i === FEATURED_PLAN && <span className="ss-plan-flag"> {t.recommended}</span>}
                              <br />{minutes} cloud audio minutes{pair ? " / month" : ""}
                              {pair && <><br /><strong>{amount}{t.pricePerMonth}</strong>{yearly && ` ($${cost}/year)`}</>}
                              <br />≈ ${(cost / minutes / (yearly ? 12 : 1)).toFixed(3)} per minute
                            </label>
                          );
                        })}
                        {first !== 0 && indices.map(i => (
                          <div key={'f' + i} className="minute-features">
                            <ul>
                              {dedupeFeatures([splitPlanName(items[i].title ?? "")[1], ...planFeatures(String(items[i].body ?? ""), PLAN_PRICES[i].amount)]).map((f, j) => (
                                <li key={j}>{f}</li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </PlanCard>
                    );
                  })}
                </Plans>
                <PlanReminderConsent />
                <p className="ss-plan-terms">
                  Subscriptions are managed and cancelled from the billing portal:{" "}
                  <a href="/api/pay/portal" data-shipsite-billing-portal>Manage subscription</a>
                  {" · "}
                  <a href="/api/pay/restore" data-shipsite-restore-purchase>Restore a purchase</a>
                </p>
                {String(section.body ?? "").split(/\n{2,}/).filter(Boolean).map((para, i) => (
                  <p key={i} className="section-body">{inline(para)}</p>
                ))}
              </Section>
              {whyCloud.length > 0 && (
                <Section key="why-cloud" id="why-cloud" title={whyTitle} lead={whyLead}>
                  {whyCloud.slice(1).map((para, i) => (
                    <p key={i} className="section-body">{para}</p>
                  ))}
                </Section>
              )}
            </>
            );
          }
          if (section.id === "faq" && !faqShown && content.faq?.length) {
            faqShown = true;
            return (
              <Section key={section.id} id={section.id} title={section.title} lead={section.body} className="pricing-faq">
                <Faq items={content.faq.map((entry) => ({ question: entry.question, answer: entry.answer }))} />
              </Section>
            );
          }
          if (section.list?.length) {
            return (
              <Section key={section.id} id={section.id} title={section.title} lead={section.body}>
                <ul className="legal-list">
                  {section.list.map((entry, index) => (
                    <li key={index}>{entry}</li>
                  ))}
                </ul>
              </Section>
            );
          }
          return (
            <Closing
              key={section.id}
              id={section.id}
              title={section.title}
              line={section.body}
              action={
                primary ? (
                  <a className="ss-button ss-primary" href={ctaHref}>
                    {primary.label}
                  </a>
                ) : null
              }
            />
          );
        })}
      </main>
      <SiteFooter config={config} t={t} />
    </>
  );
}

export default PricingPage;
