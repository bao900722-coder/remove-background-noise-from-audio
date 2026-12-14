"use client";

import { useState, type FormEvent } from "react";

import { Cards, inline } from "../Layout";
import { SiteFooter, SiteHeader } from "../site/SiteChrome";
import { formatMessage, uiStringsFor, type UiStrings } from "../../lib/ui-strings";
import type { NativeRouteProps } from "./registry";

export function ContactPage({ content, config, route }: NativeRouteProps) {
  const t = uiStringsFor(config.language || "en");
  const sections = content.sections ?? [];
  return (
    <>
      <SiteHeader config={config} t={t} currentPath={route.path} />
      <main id="main" className="contact-page">
        <header className="contact-head">
          <h1>{content.h1}</h1>
          <p className="contact-lead">{inline(String(content.heroText ?? ""))}</p>
        </header>
        <div className="contact-grid">
          <ContactForm t={t} />
          <div className="contact-aside">
            {config.contactEmail ? (
              <p className="contact-email">
                <a href={`mailto:${config.contactEmail}`}>{config.contactEmail}</a>
              </p>
            ) : null}
            {sections.map((section) => (
              <section key={section.id} id={section.id} className="contact-block">
                <h2>{section.title}</h2>
                <p className="contact-block-lead">{inline(String(section.body ?? ""))}</p>
                {section.items?.length ? (
                  <Cards className="contact-cards">
                    {section.items.map((item) => (
                      <article key={item.title} className="contact-card">
                        <h3>{item.title}</h3>
                        <p>{inline(String(item.body ?? ""))}</p>
                      </article>
                    ))}
                  </Cards>
                ) : null}
              </section>
            ))}
          </div>
        </div>
      </main>
      <section className="contact-closing" id="clean-a-recording">
        <h2>{t.closingTitle}</h2>
        <p>{t.closingLine}</p>
        <a className="ss-button ss-secondary" href="/">{t.closingAria}</a>
      </section>
      <SiteFooter config={config} t={t} />
    </>
  );
}

function ContactForm({ t }: { t: UiStrings }) {
  const [status, setStatus] = useState<"idle" | "sending" | "ok" | "fail">("idle");
  const [note, setNote] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const email = String(data.get("email") ?? "");
    setStatus("sending");
    setNote(t.contactSending);
    try {
      const res = await fetch("/api/_site/contact", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, message: String(data.get("message") ?? ""), path: "/contact/" }),
      });
      if (!res.ok) throw new Error(`status ${res.status}`);
      setStatus("ok");
      setNote(formatMessage(t.contactOk, { email }));
      form.reset();
    } catch {
      setStatus("fail");
      setNote(t.contactFail);
    }
  }

  return (
    <form data-shipsite-contact className="contact-form" onSubmit={submit}>
      <label className="contact-field">
        <span>{t.contactEmail}</span>
        <input type="email" name="email" required autoComplete="email" placeholder="you@example.com" />
      </label>
      <label className="contact-field">
        <span>{t.contactMessage}</span>
        <textarea name="message" rows={7} required placeholder="What you were cleaning, and what went wrong or what you need." />
      </label>
      <button type="submit" className="ss-button ss-primary contact-send" disabled={status === "sending"} aria-busy={status === "sending"}>
        {status === "sending" ? t.contactSending : t.contactSend}
      </button>
      <p data-shipsite-status role="status" aria-live="polite" className={`contact-status${status === "fail" ? " is-fail" : ""}`}>
        {note}
      </p>
    </form>
  );
}
