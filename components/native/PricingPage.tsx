import { Closing, Faq, PlanCard, Plans, Section, inline } from "../Layout";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { PlanReminderConsent } from "../PlanReminderConsent";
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
  { amount: "$16.58", kind: "month" },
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

  return (
    <>
      <SiteHeader config={config} t={t} currentPath={route?.path} />
      <main id="main" className="pricing-page">
        <header className="pricing-head">
          <h1>{content.h1}</h1>
          <p className="pricing-lead">{inline(String(content.heroText ?? ""))}</p>
          {primary ? (
            <a className="ss-button ss-primary pricing-cta" href={ctaHref}>
              {primary.label}
            </a>
          ) : null}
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
              <Section key={section.id} id={section.id} title={section.title} lead={section.body} className="pricing-plans-section">
                <Plans periods={{ month: t.billingMonthly, year: t.billingAnnual }} defaultPeriod="month">
                  {section.items.map((item, itemIndex) => {
                    const meta = PLAN_PRICES[itemIndex] ?? { amount: "", kind: "free" as const };
                    const [name, tag] = splitPlanName(item.title ?? "");
                    const yearly = YEARLY_PLANS.has(itemIndex);
                    const tierId = PLAN_TIERS[itemIndex] ?? "";
                    const kind = "kind" in meta ? meta.kind : "free";
                    return (
                      <PlanCard
                        key={item.title}
                        name={name}
                        price={meta.amount}
                        period={kind === "month" ? t.pricePerMonth : kind === "once" ? t.priceOnce : undefined}
                        terms={terms[itemIndex]}
                        features={tag ? [tag, ...planFeatures(String(item.body ?? ""), meta.amount)] : planFeatures(String(item.body ?? ""), meta.amount)}
                        featured={itemIndex === FEATURED_PLAN ? true : undefined}
                        billing={yearly ? "year" : kind === "month" ? "month" : undefined}
                        action={
                          tierId !== "free" && tierId
                            ? planCheckout(tierId, name)
                            : undefined
                        }
                      >
                        {itemIndex === FEATURED_PLAN ? (
                          <p className="ss-plan-soon ss-plan-flag">{t.recommended}</p>
                        ) : null}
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
              </Section>
            );
          }
          if (!faqShown && content.faq?.length) {
            faqShown = true;
            return (
              <Section key={section.id} id={section.id} title={section.title} lead={section.body} className="pricing-faq">
                <Faq items={content.faq.map((entry) => ({ question: entry.question, answer: entry.answer }))} />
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
