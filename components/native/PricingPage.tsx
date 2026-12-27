import { Closing, Faq, PlanCard, Plans, Section, inline } from "../Layout";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { PlanReminderConsent } from "../PlanReminderConsent";
import { uiStringsFor } from "../../lib/ui-strings";
import { resolveHref } from "../../lib/content";
import type { PageContent, PageSection, Route, SiteConfig } from "../../lib/content";

type PricingPageProps = { content: PageContent; config: SiteConfig; route?: Route };
type PlanTable = { caption?: string; columns: readonly string[]; rows: readonly { cells: readonly string[] }[] };
type SectionWithTable = PageSection & { table?: PlanTable; lastCheckedAt?: string };

/** One card on the plans grid: the approved item's words, the contract's price, and its one checkout link. */
type PlanCardSpec = {
  name: string;
  tag?: string;
  price: string;
  period?: string;
  terms: string;
  features: string[];
  featured?: boolean;
  billing?: "month" | "year";
  tier?: string;
};

/** The one checkout link a paid plan's card carries: the site's own route, tagged for the funnel. */
function planCheckout(tierId: string, label: string) {
  return (
    <a
      className="ss-button ss-primary ss-plan-buy"
      href={`/api/pay/checkout?plan=${tierId}`}
      data-shipsite-checkout
      data-product={tierId}
      data-shipsite-cta
      data-shipsite-moment="page"
      data-shipsite-offer={tierId}
      rel="nofollow"
    >
      {label}
    </a>
  );
}

function splitPlanName(title: string): [string, string] {
  const cut = title.indexOf(" — ");
  return cut === -1 ? [title, ""] : [title.slice(0, cut), title.slice(cut + 3)];
}

/** The plan copy as feature bullets: the first sentence's clauses, one per bullet. */
function planFeatures(body: string): string[] {
  const firstSentence = body.split(/(?<=[.!?])\s+(?=[A-Z"$])/)[0] ?? body;
  return firstSentence
    .split(/,\s+/)
    .map((clause) => clause.replace(/^and\s+/i, "").trim())
    .filter(Boolean);
}

/** The sentences after the first: the yearly card's terms come from the body's own billing sentence. */
function bodyAfterFirstSentence(body: string): string {
  return body.split(/(?<=[.!?])\s+(?=[A-Z"$])/).slice(1).join(" ").trim();
}

/** The six cards the pricing contract sells, from the approved items' order (Free, Pro, Studio, pack). */
function planCards(items: PageSection["items"], t: ReturnType<typeof uiStringsFor>): PlanCardSpec[] {
  if (!items || items.length < 4) return [];
  const [free, pro, studio, pack] = items;
  const featuresOf = (item: { body?: string }) => planFeatures(String(item.body ?? ""));
  const monthly = (item: { title?: string; body?: string }, tier: string): PlanCardSpec => {
    const [name, tag] = splitPlanName(item.title ?? "");
    return {
      name,
      tag,
      price: name === "Pro" ? "$9" : "$19",
      period: t.pricePerMonth,
      terms: t.cardTermsMonth,
      features: [...(tag ? [tag] : []), ...featuresOf(item)],
      featured: true,
      billing: "month",
      tier,
    };
  };
  const yearly = (item: { title?: string; body?: string }, tier: string): PlanCardSpec => {
    const [name] = splitPlanName(item.title ?? "");
    const rest = bodyAfterFirstSentence(String(item.body ?? ""));
    return {
      name,
      price: name === "Pro" ? "$7.50" : "$15.83",
      period: t.pricePerMonth,
      terms: rest || t.cardTermsYear,
      features: featuresOf(item),
      featured: true,
      billing: "year",
      tier,
    };
  };
  const [packName] = splitPlanName(pack.title ?? "");
  const [packTag] = [packName];
  return [
    {
      name: splitPlanName(free.title ?? "")[0],
      price: "$0",
      terms: t.planFreeTerms,
      features: featuresOf(free),
    },
    monthly(pro, "pro"),
    yearly(pro, "pro-annual"),
    monthly(studio, "studio"),
    yearly(studio, "studio-annual"),
    {
      name: packName,
      price: "$6.99",
      period: t.priceOnce,
      terms: t.cardTermsPack,
      features: [...(packTag ? [] : []), ...featuresOf(pack)],
      tier: "video-pack-10",
    },
  ];
}

/** The plan cards with the monthly/annual switch: both sets stay in the HTML, the toggle shows the matching one. */
function PlansCards({ cards, t }: { cards: PlanCardSpec[]; t: ReturnType<typeof uiStringsFor> }) {
  return (
    <Plans periods={{ month: t.billingMonthly, year: t.billingAnnual }}>
      {cards.map((card) => (
        <PlanCard
          key={card.tier ?? card.name}
          name={card.name}
          price={card.price}
          period={card.period}
          terms={card.terms}
          features={card.features}
          featured={card.featured}
          billing={card.billing}
          action={
            card.tier
              ? planCheckout(card.tier, card.tier.endsWith("pack") ? t.checkoutPack : t.checkoutCta.replace("{plan}", card.name))
              : <a className="ss-button ss-secondary ss-plan-buy" href="/">{t.checkoutCta.replace("{plan}", t.planFreeName)}</a>
          }
        />
      ))}
    </Plans>
  );
}

/** The comparison table shares one markup: caption, columns, first cell of each row as its row head. */
function PlanTableView({ table, lastCheckedAt }: { table: PlanTable; lastCheckedAt?: string }) {
  return (
    <>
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
      {lastCheckedAt ? (
        <p className="ss-table-note">
          Checked <time dateTime={lastCheckedAt}>{lastCheckedAt}</time> against the billing contract.
        </p>
      ) : null}
    </>
  );
}

/** Pricing: the tiers side by side, the comparison table, billing questions, and the way back to the free tool. */
export function PricingPage({ content, config, route }: PricingPageProps) {
  const t = uiStringsFor(config.language || "en");
  const routes = Array.isArray(config.routes) ? config.routes : [];
  const primary = content.ctas?.[0];
  const second = content.ctas?.[1];
  const ctaHref = primary ? resolveHref(primary.href, routes) : "/";
  let faqShown = false;

  return (
    <>
      <SiteHeader config={config} t={t} currentPath={route?.path} />
      <main id="main" className="pricing-page">
        <header className="pricing-head">
          <h1>{content.h1}</h1>
          <p className="pricing-lead">{inline(String(content.heroText ?? ""))}</p>
          <div className="pricing-head-actions">
            {primary ? (
              <a className="ss-button ss-primary" href={ctaHref}>{primary.label}</a>
            ) : null}
            {second ? (
              second.href?.startsWith("/api/pay/checkout") ? (
                planCheckout("pro", second.label)
              ) : (
                <a className="ss-button ss-secondary" href={resolveHref(second.href, routes)}>{second.label}</a>
              )
            ) : null}
          </div>
        </header>
        {content.sections.map((section: PageSection) => {
          const table = (section as SectionWithTable).table;
          const cards = section.items?.length ? planCards(section.items, t) : [];
          if (table && !faqShown && content.faq?.length) {
            faqShown = true;
            return (
              <Section key={section.id} id={section.id} title={section.title} lead={section.body} className="pricing-faq">
                {cards.length ? <PlansCards cards={cards} t={t} /> : null}
                <PlanTableView table={table} lastCheckedAt={(section as SectionWithTable).lastCheckedAt} />
                <Faq items={content.faq.map((entry) => ({ question: entry.question, answer: entry.answer }))} />
              </Section>
            );
          }
          if (table) {
            return (
              <Section key={section.id} id={section.id} title={section.title} lead={section.body} className={cards.length ? "pricing-plans-section" : "pricing-compare"}>
                {cards.length ? <PlansCards cards={cards} t={t} /> : null}
                <PlanTableView table={table} lastCheckedAt={(section as SectionWithTable).lastCheckedAt} />
              </Section>
            );
          }
          if (cards.length) {
            return (
              <Section key={section.id} id={section.id} title={section.title} lead={section.body} className="pricing-plans-section">
                <PlansCards cards={cards} t={t} />
                <PlanReminderConsent />
                <p className="ss-plan-portal">
                  Subscriptions are managed and cancelled from the billing portal:{" "}
                  <a href="/api/pay/portal" data-shipsite-billing-portal>Manage subscription</a>
                  {" · "}
                  <a href="/api/pay/restore" data-shipsite-restore-purchase>Restore a purchase</a>
                </p>
              </Section>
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
          if (section.items && !section.items.length) {
            return null;
          }
          if (section.list?.length) {
            return (
              <Section key={section.id} id={section.id} title={section.title} lead={section.body}>
                <ul className="legal-list">
                  {section.list.map((entry, index) => (
                    <li key={index}>{inline(entry)}</li>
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
