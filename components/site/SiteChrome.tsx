"use client";

import { usePathname } from "next/navigation";
import { Brand, Footer, Header } from "../Layout";
import { AccountArea } from "../AccountArea";
import { RecoveryNotice } from "../RecoveryNotice";
import { SiteEvents } from "../SiteEvents";
import type { UiStrings } from "../../lib/ui-strings";
import type { SiteConfig } from "../../lib/site-config";

function navItems(config: SiteConfig): { label: string; href: string }[] {
  return (config.nav ?? []).filter((item) => item && item.label && item.href);
}

/** The site's header: brand left, the nav links grouped close to it, the way back to the tool on the right. */
export function SiteHeader({ config, t, currentPath }: { config: SiteConfig; t: UiStrings; currentPath?: string }) {
  const pathname = currentPath ?? usePathname();
  const links = navItems(config).map((item) => {
    const base = item.href.replace(/\/$/, "") || "/";
    const active = base === "/" ? pathname === "/" : Boolean(pathname && pathname.startsWith(base));
    return (
      <a key={item.href} href={item.href} aria-current={active ? "page" : undefined}>
        {item.label}
      </a>
    );
  });
  const brandName = (config.title ?? "Remove Background Noise From Audio").split(" — ")[0];
  return (
    <>
      <a className="skip-link" href="#main">
        {t.skipToContent}
      </a>
      <Header
        className="site-header"
        brand={
          <Brand
            name={brandName}
            href="/"
            logo={<img src={config.brandLogo || "/brand/logo.svg"} alt="" width={26} height={26} />}
          />
        }
        links={links}
        actions={
          <>
            <a className="header-cta" href="/#tool">
              {t.headerCta}
            </a>
            <AccountArea />
          </>
        }
        menuLabel={t.menuLabel}
      />
      <SiteEvents />
      <RecoveryNotice />
    </>
  );
}

/** The site's footer: one column per link group, then the small print. */
export function SiteFooter({ config, t }: { config: SiteConfig; t: UiStrings }) {
  const groups = config.footerGroups ?? [];
  const brandName = (config.title ?? "Remove Background Noise From Audio").split(" — ")[0];
  return (
    <Footer
      className="site-footer"
      smallprint={
        <>
          <p>{config.footerNote}</p>
          {config.contactEmail ? (
            <p className="footer-contact">
              <a href={`mailto:${config.contactEmail}`}>{config.contactEmail}</a>
            </p>
          ) : null}
          <p>
            © {new Date().getFullYear()} {brandName}
          </p>
        </>
      }
    >
      {groups.map((group, index) => {
        const title = group.title ?? "";
        const links = Array.isArray(group.links) ? group.links : [];
        if (!title || !links.length) return null;
        return (
          <div className="footer-col" key={title || index}>
            <h3>{title}</h3>
            <ul>
              {links.map((link) => (
                <li key={link.href}>
                  <a href={link.href}>{link.label}</a>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </Footer>
  );
}
