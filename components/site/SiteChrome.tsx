"use client";

import { usePathname } from "next/navigation";
import { Brand, Footer, Header } from "../Layout";
import type { UiStrings } from "../../lib/ui-strings";
import type { SiteConfig } from "../../lib/site-config";

type NavItem = { label: string; href: string };
type FooterGroup = { title?: string; label?: string; links?: NavItem[] };

function navItems(config: SiteConfig): NavItem[] {
  const raw = (config as unknown as { nav?: NavItem[] }).nav;
  return Array.isArray(raw) ? raw.filter((item) => item && item.label && item.href) : [];
}

function footerGroups(config: SiteConfig): FooterGroup[] {
  const raw = (config as unknown as { footerGroups?: FooterGroup[] }).footerGroups;
  return Array.isArray(raw) ? raw : [];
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
          <a className="header-cta" href="/#tool">
            {t.headerCta}
          </a>
        }
        menuLabel={t.menuLabel}
      />
    </>
  );
}

/** The site's footer: one column per link group, then the small print. */
export function SiteFooter({ config, t }: { config: SiteConfig; t: UiStrings }) {
  const groups = footerGroups(config);
  const brandName = (config.title ?? "Remove Background Noise From Audio").split(" — ")[0];
  return (
    <Footer
      className="site-footer"
      smallprint={
        <>
          <p>{config.footerNote}</p>
          <p>
            © {new Date().getFullYear()} {brandName}
          </p>
        </>
      }
    >
      {groups.map((group, index) => {
        const title = group.title ?? group.label ?? "";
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
