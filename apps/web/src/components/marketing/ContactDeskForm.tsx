"use client";

import { CheckCircle2, Clock, Mail, MapPin } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";

import { SUPPORT_CONTACT } from "@/lib/commercial";

export function ContactDeskForm() {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmedEmail = email.trim();
    const trimmedMessage = message.trim();

    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError("Please enter a valid email address.");
      return;
    }
    if (trimmedMessage.length < 5) {
      setError("Please enter your message or question.");
      return;
    }
    setError(null);
    setSubmitted(true);
  }

  return (
    <section className="mx-auto max-w-[1100px] px-5 py-16 sm:px-8">
      <div>
        <h1 className="font-[family-name:var(--font-display)] text-[clamp(2rem,3.6vw,2.75rem)] font-bold tracking-tight text-[#0f172a] dark:text-[#f8fafc]">
          Contact Us
        </h1>
        <p className="mt-2 text-[15px] text-[#475569] dark:text-[#94a3b8]">
          Send us your research programme queries, suggestions, or feedback.
        </p>
      </div>

      <div className="mt-10 grid gap-12 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-start">
        {submitted ? (
          <div
            role="status"
            className="rounded-2xl border border-[#a7f3d0] bg-[#ecfdf5] p-6 dark:border-[#1f4a38] dark:bg-[#10261f]"
          >
            <div className="flex items-center gap-2.5 text-[#0f6b53] dark:text-[#34d399]">
              <CheckCircle2 className="size-5" aria-hidden="true" />
              <h2 className="text-base font-bold">Inquiry recorded</h2>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-[#1e293b] dark:text-[#dde2ed]">
              Thank you{name.trim() ? `, ${name.trim()}` : ""}. Your message has
              been captured for the DSP AI Indicator programme desk.
            </p>
            <button
              type="button"
              onClick={() => {
                setSubmitted(false);
                setName("");
                setPhone("");
                setEmail("");
                setMessage("");
              }}
              className="mt-4 inline-flex min-h-10 items-center rounded-xl bg-[#0f6b53] px-4 text-xs font-semibold text-white hover:bg-[#0b5340]"
            >
              Send another message
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="space-y-5">
            {error ? (
              <p
                role="alert"
                className="rounded-xl border border-[#fecaca] bg-[#fef2f2] px-4 py-2.5 text-sm text-[#b91c1c] dark:border-[#7f1d1d] dark:bg-[#2a1215] dark:text-[#fca5a5]"
              >
                {error}
              </p>
            ) : null}

            <div>
              <label
                htmlFor="contact-name"
                className="block text-sm font-semibold text-[#0f172a] dark:text-[#f8fafc]"
              >
                Your Name
              </label>
              <input
                id="contact-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter your name"
                className="mt-1.5 min-h-11 w-full rounded-xl border border-[#e2e8f0] bg-white px-4 text-sm text-[#0f172a] outline-none transition-colors placeholder:text-[#526174] focus:border-[#0f6b53] dark:border-[#1e2538] dark:bg-[#111520] dark:text-white dark:placeholder:text-[#94a3b8]"
              />
            </div>

            <div>
              <label
                htmlFor="contact-phone"
                className="block text-sm font-semibold text-[#0f172a] dark:text-[#f8fafc]"
              >
                Your Phone
              </label>
              <input
                id="contact-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Enter your phone number"
                className="mt-1.5 min-h-11 w-full rounded-xl border border-[#e2e8f0] bg-white px-4 text-sm text-[#0f172a] outline-none transition-colors placeholder:text-[#526174] focus:border-[#0f6b53] dark:border-[#1e2538] dark:bg-[#111520] dark:text-white dark:placeholder:text-[#94a3b8]"
              />
            </div>

            <div>
              <label
                htmlFor="contact-email"
                className="block text-sm font-semibold text-[#0f172a] dark:text-[#f8fafc]"
              >
                Your Email *
              </label>
              <input
                id="contact-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter your email"
                className="mt-1.5 min-h-11 w-full rounded-xl border border-[#e2e8f0] bg-white px-4 text-sm text-[#0f172a] outline-none transition-colors placeholder:text-[#526174] focus:border-[#0f6b53] dark:border-[#1e2538] dark:bg-[#111520] dark:text-white dark:placeholder:text-[#94a3b8]"
              />
            </div>

            <div>
              <label
                htmlFor="contact-message"
                className="block text-sm font-semibold text-[#0f172a] dark:text-[#f8fafc]"
              >
                Your Message *
              </label>
              <textarea
                id="contact-message"
                required
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Write your message here..."
                className="mt-1.5 w-full rounded-xl border border-[#e2e8f0] bg-white px-4 py-3 text-sm text-[#0f172a] outline-none transition-colors placeholder:text-[#526174] focus:border-[#0f6b53] dark:border-[#1e2538] dark:bg-[#111520] dark:text-white dark:placeholder:text-[#94a3b8]"
              />
            </div>

            <button
              type="submit"
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#0f6b53] px-7 text-sm font-semibold text-white transition-colors hover:bg-[#0b5340]"
            >
              Submit
            </button>
          </form>
        )}

        <div className="space-y-6">
          <div>
            <h2 className="text-xl font-bold text-[#0f172a] dark:text-[#f8fafc]">
              Please Do Get In Touch!
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#475569] dark:text-[#94a3b8]">
              We&apos;d love to hear from you — use the form to send programme
              questions, feature requests, or research feedback.
            </p>
          </div>

          <ul className="space-y-4 text-sm text-[#334155] dark:text-[#cbd5e1]">
            <li className="flex items-start gap-3">
              <MapPin
                className="mt-0.5 size-5 shrink-0 text-[#0f6b53] dark:text-[#34d399]"
                aria-hidden="true"
              />
              <span>
                DSP AI Indicator · Indian Equity Research Desk (NSE &amp; BSE
                coverage, INR reporting)
              </span>
            </li>
            <li className="flex items-start gap-3">
              <Mail
                className="mt-0.5 size-5 shrink-0 text-[#0f6b53] dark:text-[#34d399]"
                aria-hidden="true"
              />
              <span>
                {SUPPORT_CONTACT.channelsPublished
                  ? SUPPORT_CONTACT.email
                  : SUPPORT_CONTACT.unpublishedNote}
              </span>
            </li>
            <li className="flex items-start gap-3">
              <Clock
                className="mt-0.5 size-5 shrink-0 text-[#0f6b53] dark:text-[#34d399]"
                aria-hidden="true"
              />
              <span>{SUPPORT_CONTACT.hours}</span>
            </li>
          </ul>

          <div className="rounded-2xl border border-[#dce8e3] bg-[#f1f7f4] p-5 text-xs leading-relaxed text-[#475569] dark:border-[#1e2538] dark:bg-[#111520] dark:text-[#94a3b8]">
            <p className="font-semibold text-[#0f172a] dark:text-[#f8fafc]">
              Looking for documentation?
            </p>
            <p className="mt-1">
              Visit our{" "}
              <Link
                href={SUPPORT_CONTACT.knowledgeBasePath}
                className="font-semibold text-[#0f6b53] underline dark:text-[#34d399]"
              >
                Product docs
              </Link>{" "}
              or{" "}
              <Link
                href="/faq"
                className="font-semibold text-[#0f6b53] underline dark:text-[#34d399]"
              >
                FAQ
              </Link>{" "}
              for research governance, disclaimers, and onboarding guidance.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
