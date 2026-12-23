"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { StitchPublicFooter } from "@/components/stitch/StitchPublicFooter";
import { StitchPublicHeader } from "@/components/stitch/StitchPublicHeader";

import "./marketing.css";

const SELF_FRAMED_ROUTES = new Set(["/", "/pricing", "/blog"]);

export function MarketingShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (
    SELF_FRAMED_ROUTES.has(pathname) ||
    pathname.startsWith("/blog/") ||
    pathname.startsWith("/r/")
  ) {
    return <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">{children}</div>;
  }

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--fg)]">
      <StitchPublicHeader />
      <div className="flex-1">{children}</div>
      <StitchPublicFooter />
    </div>
  );
}
