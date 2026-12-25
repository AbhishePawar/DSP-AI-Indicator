"use client";

import { Plus, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { FAQ_ITEMS } from "./content";

export function FaqAccordion() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section className="bg-[#f1f7f4] py-20 dark:bg-[#0d111a]">
      <div className="mx-auto grid max-w-[1160px] gap-12 px-5 sm:px-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.25fr)] lg:items-start">
        <div>
          <p className="text-xs font-semibold tracking-wider text-[var(--accent)] dark:text-[#34d399]">
            FAQ
          </p>
          <h1 className="mt-3 font-[family-name:var(--font-display)] text-[clamp(2.25rem,4vw,3.25rem)] font-bold leading-[1.1] tracking-tight text-[#0f172a] [text-wrap:balance] dark:text-[#f8fafc]">
            Questions?{" "}
            <span className="italic text-[var(--accent)] dark:text-[#34d399]">
              We&apos;ve got answers
            </span>
          </h1>
          <p className="mt-4 max-w-sm text-[15px] leading-relaxed text-[#475569] dark:text-[#94a3b8]">
            Everything you need to know about DSP AI Indicator&apos;s research
            boundaries, data architecture, and AI capabilities.
          </p>
          <p className="mt-6 text-sm text-[#475569] dark:text-[#94a3b8]">
            Need more help?{" "}
            <Link
              href="/contact"
              className="font-semibold text-[var(--accent)] underline hover:text-[#0b5340] dark:text-[#34d399]"
            >
              Contact the research desk
            </Link>
            {" · "}
            <Link
              href="/docs/disclaimer"
              className="font-semibold text-[var(--accent)] underline hover:text-[#0b5340] dark:text-[#34d399]"
            >
              Read disclaimer
            </Link>
          </p>
        </div>

        <div className="divide-y divide-[#d4e5de] border-y border-[#d4e5de] dark:divide-[#1e2538] dark:border-[#1e2538]">
          {FAQ_ITEMS.map((item, idx) => {
            const isOpen = openIndex === idx;
            return (
              <div key={item.q} className="py-5">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenIndex(isOpen ? null : idx)}
                  className="flex w-full items-center justify-between gap-4 text-left"
                >
                  <span className="text-[16px] font-semibold text-[#0f172a] dark:text-[#f8fafc]">
                    {item.q}
                  </span>
                  <span
                    className={`grid size-9 shrink-0 place-items-center rounded-full border transition-colors ${
                      isOpen
                        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
                        : "border-[var(--accent)] bg-transparent text-[var(--accent)] dark:border-[#34d399] dark:text-[#34d399]"
                    }`}
                  >
                    {isOpen ? (
                      <X className="size-4" aria-hidden="true" />
                    ) : (
                      <Plus className="size-4" aria-hidden="true" />
                    )}
                  </span>
                </button>
                {isOpen ? (
                  <p className="mt-3 pr-12 text-[14.5px] leading-relaxed text-[#334155] dark:text-[#cbd5e1]">
                    {item.a}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
