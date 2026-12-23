import { env } from "@/lib/env";

interface DspBrandLogoProps {
  size?: "sm" | "md" | "lg";
  showWordmark?: boolean;
  showTagline?: boolean;
  className?: string;
}

/**
 * Original DSP AI Indicator brand emblem — navy (#14243B) crest with restrained
 * DSP gold (#C8A24A) border and deep DSP teal (#116C70 / #2DD4BF) signal bar.
 * Preserves brand contrast across both light and dark themes.
 */
export function DspBrandLogo({
  size = "md",
  showWordmark = true,
  showTagline = false,
  className = "",
}: DspBrandLogoProps) {
  const iconDims =
    size === "sm" ? "size-7" : size === "lg" ? "size-10" : "size-8";
  const titleSize =
    size === "sm"
      ? "text-[15px]"
      : size === "lg"
        ? "text-xl"
        : "text-[16.5px]";

  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <svg
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        className={`${iconDims} shrink-0 drop-shadow-[0_1px_2px_rgba(20,36,59,0.18)]`}
      >
        <rect width="64" height="64" rx="14" fill="#14243B" />
        <rect
          x="3"
          y="3"
          width="58"
          height="58"
          rx="11"
          stroke="#C8A24A"
          strokeOpacity="0.78"
          strokeWidth="2.2"
        />
        <path
          d="M15 43V21h8c6.3 0 10.5 4 10.5 11S29.3 43 23 43h-8Zm4.4-3.8h3.4c3.7 0 6-2.4 6-7.2s-2.3-7.2-6-7.2h-3.4v14.4Z"
          fill="#FFFFFF"
        />
        <path d="M38 43V21h4.2v22H38Z" fill="#2DD4BF" />
        <path d="M46.2 43V28.5h4.2V43h-4.2Z" fill="#C8A24A" />
        <circle cx="48.3" cy="23.2" r="2.4" fill="#C8A24A" />
      </svg>

      {showWordmark ? (
        <span className="flex flex-col leading-none">
          <span
            className={`font-[family-name:var(--font-display)] ${titleSize} font-bold tracking-tight text-[var(--fg)]`}
          >
            DSP{" "}
            <span className="text-[var(--accent)]">AI Indicator</span>
          </span>
          {showTagline ? (
            <span className="mt-1 text-[10.5px] font-medium tracking-wide text-[var(--muted)]">
              {env.tagline}
            </span>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}
