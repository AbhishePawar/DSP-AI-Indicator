"use client";

import { useEffect } from "react";

import { FriendlyErrorPage } from "@/components/reliability/FriendlyErrorPage";
import { logger } from "@/lib/observability/logger";

const CHUNK_RECOVERY_KEY = "dsp.stale_chunk_recovery.v1";

function isStaleChunkError(error: Error): boolean {
  const msg = error?.message ?? "";
  return (
    msg.includes("Lazy element type must resolve to a class or function") ||
    msg.includes("ChunkLoadError") ||
    msg.includes("Loading chunk")
  );
}

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    if (typeof window !== "undefined" && isStaleChunkError(error)) {
      let alreadyRecovered = false;
      try {
        alreadyRecovered = window.sessionStorage.getItem(CHUNK_RECOVERY_KEY) === "1";
        if (!alreadyRecovered) {
          window.sessionStorage.setItem(CHUNK_RECOVERY_KEY, "1");
        }
      } catch {
        // Ignore storage restrictions
      }
      if (!alreadyRecovered) {
        const scriptUrls = Array.from(
          document.querySelectorAll<HTMLScriptElement>('script[src*="/_next/static/"]'),
        ).map((el) => el.src);
        void Promise.allSettled(
          scriptUrls.map((url) => fetch(url, { cache: "reload", credentials: "same-origin" })),
        ).finally(() => {
          window.location.reload();
        });
        return;
      }
    }
    logger.recordClientError(error, "route-error", { digest: error.digest });
  }, [error]);

  return (
    <FriendlyErrorPage
      code="500"
      title="Unexpected application error"
      message="A route failed to render. Retry the page or return to the dashboard."
      detail={error.message}
      onRetry={() => {
        try {
          window.sessionStorage.removeItem(CHUNK_RECOVERY_KEY);
        } catch {
          // Ignore storage restrictions
        }
        reset();
      }}
    />
  );
}
