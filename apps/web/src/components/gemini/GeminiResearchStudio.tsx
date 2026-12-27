"use client";

import {
  ArrowUp,
  CheckCircle2,
  ExternalLink,
  FileText,
  Globe,
  Loader2,
  Mic,
  Paperclip,
  Sparkles,
  Telescope,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";

import { useAuth } from "@/lib/auth/AuthProvider";
import { isPreviewMode } from "@/lib/preview/previewMode";

import { LiveVoiceModal } from "./LiveVoiceModal";

interface Citation {
  title: string;
  url: string;
}

interface StudioMessage {
  id: string;
  role: "user" | "model";
  content: string;
  modelLabel?: string;
  usedSearch?: boolean;
  fileName?: string;
  isDeepResearch?: boolean;
  citations?: Citation[];
  queries?: string[];
  thoughts?: string[];
}

interface DeepResearchJob {
  id: string;
  query: string;
  status: string;
  thoughts: string[];
  queries: string[];
  citations: Citation[];
}

const MODEL_OPTIONS = [
  { id: "gemini-3.5-flash-lite", label: "Fast" },
  { id: "gemini-4-hydrogen", label: "Balanced" },
  { id: "gemini-4-neon", label: "Analytical" },
  { id: "gemini-4-carbon", label: "Deep Thinking" },
] as const;

const ACCEPTED_FILE_EXTENSIONS =
  ".pdf,.docx,.xlsx,.pptx,.csv,.txt,.md,.json,.png,.jpg,.jpeg,.webp";

const SUGGESTED_STARTERS = [
  "Compare Infosys vs TCS capital efficiency, margins, and deal pipeline",
  "What are the key business-quality risks to inspect in Indian private banks?",
  "Explain how ROCE, free-cash-flow conversion, and P/E interact in Buffett-style valuation",
] as const;

export function GeminiResearchStudio({
  symbol,
  compact = false,
}: {
  symbol?: string | null;
  compact?: boolean;
}) {
  const [messages, setMessages] = useState<StudioMessage[]>([]);
  const [input, setInput] = useState("");
  const [model, setModel] = useState<string>("gemini-4-hydrogen");
  const [useGoogleSearch, setUseGoogleSearch] = useState<boolean>(true);
  const [deepResearchMode, setDeepResearchMode] = useState<boolean>(false);
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [activeResearch, setActiveResearch] = useState<DeepResearchJob | null>(
    null,
  );
  const [voiceOpen, setVoiceOpen] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const threadEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, activeResearch]);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) {
        clearTimeout(pollTimerRef.current);
      }
    };
  }, []);

  const { session } = useAuth();

  const buildGeminiHeaders = (includeJson = false): Record<string, string> => {
    const h: Record<string, string> = {};
    if (includeJson) h["Content-Type"] = "application/json";
    const token = session?.accessToken;
    if (token && token !== "__cookie__") {
      h.Authorization = `Bearer ${token}`;
    } else if (isPreviewMode()) {
      h.Authorization = "Bearer dsp-preview-session";
    }
    return h;
  };

  const pollDeepResearch = async (jobId: string, query: string) => {
    try {
      const res = await fetch(
        `/api/gemini/deep-research/${encodeURIComponent(jobId)}`,
        { headers: buildGeminiHeaders(false) },
      );
      const data = (await res.json()) as {
        status?: string;
        text?: string;
        thoughts?: string[];
        queries?: string[];
        citations?: Citation[];
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || "Deep research polling failed.");
      }

      const status = data.status || "in_progress";
      if (status === "completed") {
        setActiveResearch(null);
        setLoading(false);
        setMessages((prev) => [
          ...prev,
          {
            id: `dr-${Date.now()}`,
            role: "model",
            content:
              data.text ||
              "Deep research completed without returning text output.",
            modelLabel: "Deep Research Agent",
            isDeepResearch: true,
            citations: data.citations ?? [],
            queries: data.queries ?? [],
            thoughts: data.thoughts ?? [],
          },
        ]);
        return;
      }

      if (status === "failed" || status === "cancelled") {
        setActiveResearch(null);
        setLoading(false);
        setError(`Deep research stopped with status: ${status}.`);
        return;
      }

      setActiveResearch({
        id: jobId,
        query,
        status,
        thoughts: data.thoughts ?? [],
        queries: data.queries ?? [],
        citations: data.citations ?? [],
      });

      pollTimerRef.current = setTimeout(() => {
        void pollDeepResearch(jobId, query);
      }, 3500);
    } catch (err) {
      setActiveResearch(null);
      setLoading(false);
      setError(
        err instanceof Error
          ? err.message
          : "Unable to check deep research progress.",
      );
    }
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (file) {
      setAttachedFile(file);
      setDeepResearchMode(false);
      setError(null);
    }
    event.target.value = "";
  };

  const submitPrompt = async (overrideText?: string) => {
    const trimmed = (overrideText ?? input).trim();
    if (loading) return;
    if (!trimmed && !attachedFile) return;

    setError(null);
    setLoading(true);

    const userDisplayText =
      trimmed || `Analyze uploaded file: ${attachedFile?.name ?? "document"}`;
    const fileSnapshot = attachedFile;

    setMessages((prev) => [
      ...prev,
      {
        id: `u-${Date.now()}`,
        role: "user",
        content: userDisplayText,
        fileName: fileSnapshot?.name,
      },
    ]);
    setInput("");
    setAttachedFile(null);

    try {
      // Path 1: File / Document analysis
      if (fileSnapshot) {
        const formData = new FormData();
        formData.append("file", fileSnapshot);
        if (trimmed) formData.append("prompt", trimmed);
        if (symbol) formData.append("symbol", symbol);

        const res = await fetch("/api/gemini/analyze-file", {
          method: "POST",
          headers: buildGeminiHeaders(false),
          body: formData,
        });
        const data = (await res.json()) as {
          text?: string;
          citations?: Citation[];
          error?: string;
        };

        if (!res.ok) {
          throw new Error(data.error || "Document analysis failed.");
        }

        setMessages((prev) => [
          ...prev,
          {
            id: `m-${Date.now()}`,
            role: "model",
            content: data.text || "File analyzed.",
            modelLabel: "Document Analyst (Gemini 4 Hydrogen)",
            fileName: fileSnapshot.name,
            citations: data.citations ?? [],
          },
        ]);
        setLoading(false);
        return;
      }

      // Path 2: Autonomous Deep Research
      if (deepResearchMode) {
        const res = await fetch("/api/gemini/deep-research", {
          method: "POST",
          headers: buildGeminiHeaders(true),
          body: JSON.stringify({ query: trimmed, symbol }),
        });
        const data = (await res.json()) as {
          id?: string;
          status?: string;
          error?: string;
        };

        if (!res.ok || !data.id) {
          throw new Error(data.error || "Failed to launch Deep Research.");
        }

        setActiveResearch({
          id: data.id,
          query: trimmed,
          status: data.status || "in_progress",
          thoughts: ["Planning autonomous multi-source research workflow…"],
          queries: [],
          citations: [],
        });

        pollTimerRef.current = setTimeout(() => {
          void pollDeepResearch(data.id!, trimmed);
        }, 3000);
        return;
      }

      // Path 3: Multi-turn Chat (with optional Google Search grounding)
      const historyPayload = messages
        .filter((m) => !m.isDeepResearch)
        .slice(-14)
        .map((m) => ({
          role: m.role,
          content: m.content,
        }));

      const res = await fetch("/api/gemini/chat", {
        method: "POST",
        headers: buildGeminiHeaders(true),
        body: JSON.stringify({
          message: trimmed,
          history: historyPayload,
          model,
          useGoogleSearch,
          symbol,
        }),
      });
      const data = (await res.json()) as {
        text?: string;
        model?: string;
        useGoogleSearch?: boolean;
        citations?: Citation[];
        queries?: string[];
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || "Gemini chat request failed.");
      }

      const modelLabel =
        MODEL_OPTIONS.find((m) => m.id === data.model)?.label ||
        data.model ||
        "Gemini";

      setMessages((prev) => [
        ...prev,
        {
          id: `m-${Date.now()}`,
          role: "model",
          content: data.text || "No response text returned.",
          modelLabel,
          usedSearch: Boolean(data.useGoogleSearch),
          citations: data.citations ?? [],
          queries: data.queries ?? [],
        },
      ]);
      setLoading(false);
    } catch (err) {
      setLoading(false);
      setError(
        err instanceof Error ? err.message : "Failed to complete request.",
      );
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submitPrompt();
  };

  return (
    <div
      className={`flex flex-col rounded-3xl border border-[#dce8e3] bg-white shadow-[0_8px_32px_rgba(15,23,42,0.04)] dark:border-[#1e2538] dark:bg-[#111520] ${
        compact ? "p-4 sm:p-5" : "p-5 sm:p-6"
      }`}
    >
      {/* Top toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#edf2f0] pb-3.5 dark:border-[#1e2538]">
        <div className="flex items-center gap-2.5">
          <span className="grid size-8 place-items-center rounded-xl bg-[#f1f7f4] text-[#0f6b53] dark:bg-[#10261f] dark:text-[#34d399]">
            <Sparkles className="size-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-sm font-bold text-[#0f172a] dark:text-[#f8fafc]">
              DSP Gemini Research Studio
            </h2>
            <p className="text-xs text-[#64748b] dark:text-[#94a3b8]">
              Chat, Google Search grounding, autonomous Deep Research, Docs &amp;
              Live Voice{symbol ? ` · ${symbol}` : ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setVoiceOpen(true)}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[#0f6b53] bg-[#f1f7f4] px-3 text-xs font-semibold text-[#0f6b53] transition-colors hover:bg-[#0f6b53] hover:text-white dark:bg-[#10261f] dark:text-[#34d399]"
          >
            <Mic className="size-3.5" aria-hidden="true" />
            <span>Live Voice</span>
          </button>

          {messages.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setMessages([]);
                setError(null);
              }}
              className="inline-flex min-h-8 items-center gap-1 rounded-full border border-[#e5ece9] px-2.5 text-xs font-medium text-[#64748b] hover:border-[#cbd5e1] hover:text-[#0f172a] dark:border-[#1e2538] dark:text-[#94a3b8]"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              <span>Clear</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Scrollable conversation thread */}
      <div
        className={`mt-4 space-y-4 overflow-y-auto pr-1 ${
          compact ? "max-h-[420px]" : "max-h-[520px] min-h-[260px]"
        }`}
      >
        {messages.length === 0 && !activeResearch ? (
          <div className="rounded-2xl border border-[#e5ece9] bg-[#f8fbf9] p-5 dark:border-[#1e2538] dark:bg-[#0d111a]">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#0f6b53] dark:text-[#34d399]">
              Quick research prompts
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              {SUGGESTED_STARTERS.map((starter) => (
                <button
                  key={starter}
                  type="button"
                  onClick={() => void submitPrompt(starter)}
                  className="rounded-xl border border-[#dce8e3] bg-white p-3 text-left text-xs leading-relaxed text-[#334155] transition-colors hover:border-[#0f6b53] hover:text-[#0f6b53] dark:border-[#1e2538] dark:bg-[#111520] dark:text-[#cbd5e1]"
                >
                  {starter}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {messages.map((msg) => (
          <article
            key={msg.id}
            className={`flex ${
              msg.role === "user" ? "justify-end" : "justify-start"
            }`}
          >
            <div
              className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm leading-relaxed sm:max-w-[85%] ${
                msg.role === "user"
                  ? "bg-[#0f6b53] text-white"
                  : "border border-[#e5ece9] bg-[#f8fbf9] text-[#0f172a] dark:border-[#1e2538] dark:bg-[#0d111a] dark:text-[#e2e8f0]"
              }`}
            >
              {msg.role === "model" ? (
                <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px] font-semibold text-[#0f6b53] dark:text-[#34d399]">
                  <span>{msg.modelLabel || "DSP Gemini"}</span>
                  {msg.usedSearch ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#e9f5f0] px-2 py-0.5 text-[10px] dark:bg-[#10261f]">
                      <Globe className="size-3" aria-hidden="true" />
                      Google Search grounded
                    </span>
                  ) : null}
                  {msg.isDeepResearch ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#e9f5f0] px-2 py-0.5 text-[10px] dark:bg-[#10261f]">
                      <Telescope className="size-3" aria-hidden="true" />
                      Deep Research Report
                    </span>
                  ) : null}
                </div>
              ) : null}

              {msg.fileName ? (
                <div className="mb-2 inline-flex items-center gap-1.5 rounded-lg bg-black/10 px-2.5 py-1 text-xs font-medium">
                  <FileText className="size-3.5" aria-hidden="true" />
                  <span>{msg.fileName}</span>
                </div>
              ) : null}

              <div className="whitespace-pre-wrap break-words">{msg.content}</div>

              {msg.citations && msg.citations.length > 0 ? (
                <div className="mt-3 border-t border-[#dce8e3] pt-2.5 dark:border-[#1e2538]">
                  <p className="text-[11px] font-semibold text-[#64748b] dark:text-[#94a3b8]">
                    Sources ({msg.citations.length})
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {msg.citations.slice(0, 8).map((c) => (
                      <a
                        key={c.url}
                        href={c.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-[#d4e5de] bg-white px-2 py-1 text-[11px] font-medium text-[#0f6b53] transition-colors hover:border-[#0f6b53] dark:border-[#1e2538] dark:bg-[#111520] dark:text-[#34d399]"
                      >
                        <span className="max-w-[180px] truncate">{c.title}</span>
                        <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                      </a>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </article>
        ))}

        {/* Live autonomous Deep Research progress panel */}
        {activeResearch ? (
          <div className="rounded-2xl border border-[#cfe3da] bg-[#f1f7f4] p-4 dark:border-[#1f4a38] dark:bg-[#10261f]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#0f6b53] dark:text-[#34d399]">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                <span>Autonomous Deep Research in progress…</span>
              </div>
              <span className="font-mono text-[11px] uppercase text-[#475569] dark:text-[#94a3b8]">
                {activeResearch.status}
              </span>
            </div>

            {activeResearch.thoughts.length > 0 ? (
              <ul className="mt-3 space-y-1.5 text-xs text-[#334155] dark:text-[#cbd5e1]">
                {activeResearch.thoughts.slice(-4).map((thought, idx) => (
                  <li key={`${idx}-${thought.slice(0, 24)}`} className="flex items-start gap-2">
                    <CheckCircle2
                      className="mt-0.5 size-3.5 shrink-0 text-[#0f6b53] dark:text-[#34d399]"
                      aria-hidden="true"
                    />
                    <span>{thought}</span>
                  </li>
                ))}
              </ul>
            ) : null}

            {activeResearch.queries.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {activeResearch.queries.slice(-5).map((q) => (
                  <span
                    key={q}
                    className="rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] text-[#0f6b53] ring-1 ring-[#d4e5de] dark:bg-[#090d16] dark:text-[#34d399]"
                  >
                    Search: {q}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {loading && !activeResearch ? (
          <div className="flex items-center gap-2 px-1 text-xs font-medium text-[#0f6b53] dark:text-[#34d399]">
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            <span>Analyzing with Gemini…</span>
          </div>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="rounded-xl border border-[#fecaca] bg-[#fef2f2] px-3.5 py-2.5 text-xs text-[#b91c1c] dark:border-[#7f1d1d] dark:bg-[#2a1215] dark:text-[#fca5a5]"
          >
            {error}
          </div>
        ) : null}

        <div ref={threadEndRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="mt-4 rounded-2xl border border-[#d4e5de] bg-[#f8fbf9] p-3 focus-within:border-[#0f6b53] focus-within:bg-white dark:border-[#1e2538] dark:bg-[#0d111a]"
      >
        {attachedFile ? (
          <div className="mb-2 inline-flex items-center gap-2 rounded-xl border border-[#cfe3da] bg-[#f1f7f4] px-3 py-1.5 text-xs font-medium text-[#0f6b53] dark:border-[#1f4a38] dark:bg-[#10261f] dark:text-[#34d399]">
            <FileText className="size-3.5" aria-hidden="true" />
            <span className="max-w-[240px] truncate">{attachedFile.name}</span>
            <button
              type="button"
              onClick={() => setAttachedFile(null)}
              aria-label="Remove attached file"
              className="rounded-full p-0.5 hover:bg-black/10"
            >
              <X className="size-3" aria-hidden="true" />
            </button>
          </div>
        ) : null}

        <textarea
          rows={2}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void submitPrompt();
            }
          }}
          placeholder={
            deepResearchMode
              ? "Enter a company or sector for autonomous multi-step Deep Research…"
              : "Ask anything about Indian or global stocks, upload an annual report PDF/Excel, or toggle Search…"
          }
          className="w-full resize-none bg-transparent text-sm text-[#0f172a] outline-none placeholder:text-[#94a3b8] dark:text-white"
        />

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#e5ece9] pt-2.5 dark:border-[#1e2538]">
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPTED_FILE_EXTENSIONS}
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Attach PDF, DOCX, XLSX, PPTX, CSV, TXT, or Image"
              aria-label="Attach document or spreadsheet"
              className="inline-flex min-h-8 items-center gap-1 rounded-xl border border-[#dce8e3] bg-white px-2.5 text-xs font-medium text-[#334155] transition-colors hover:border-[#0f6b53] hover:text-[#0f6b53] dark:border-[#1e2538] dark:bg-[#111520] dark:text-[#cbd5e1]"
            >
              <Paperclip className="size-3.5" aria-hidden="true" />
              <span>Attach file</span>
            </button>

            {/* Model selector */}
            {!deepResearchMode ? (
              <div className="inline-flex rounded-xl border border-[#dce8e3] bg-white p-0.5 dark:border-[#1e2538] dark:bg-[#111520]">
                {MODEL_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setModel(opt.id)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                      model === opt.id
                        ? "bg-[#0f6b53] text-white"
                        : "text-[#475569] hover:text-[#0f172a] dark:text-[#94a3b8] dark:hover:text-white"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            ) : null}

            {/* Google Search grounding toggle */}
            {!deepResearchMode ? (
              <button
                type="button"
                aria-pressed={useGoogleSearch}
                onClick={() => setUseGoogleSearch((prev) => !prev)}
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-colors ${
                  useGoogleSearch
                    ? "border-[#0f6b53] bg-[#e9f5f0] text-[#0f6b53] dark:bg-[#10261f] dark:text-[#34d399]"
                    : "border-[#dce8e3] bg-white text-[#526174] dark:border-[#1e2538] dark:bg-[#111520] dark:text-[#cbd5e1]"
                }`}
              >
                <Globe className="size-3.5" aria-hidden="true" />
                <span>Google Search</span>
              </button>
            ) : null}

            {/* Deep Research toggle */}
            <button
              type="button"
              aria-pressed={deepResearchMode}
              onClick={() => {
                setDeepResearchMode((prev) => !prev);
                if (!deepResearchMode) setAttachedFile(null);
              }}
              className={`inline-flex min-h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-colors ${
                deepResearchMode
                  ? "border-[#0f6b53] bg-[#0f6b53] text-white"
                  : "border-[#dce8e3] bg-white text-[#334155] hover:border-[#0f6b53] hover:text-[#0f6b53] dark:border-[#1e2538] dark:bg-[#111520] dark:text-[#cbd5e1]"
              }`}
            >
              <Telescope className="size-3.5" aria-hidden="true" />
              <span>Deep Research</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setVoiceOpen(true)}
              aria-label="Start live voice conversation"
              className="grid size-9 place-items-center rounded-full border border-[#dce8e3] bg-white text-[#0f6b53] transition-colors hover:border-[#0f6b53] hover:bg-[#f1f7f4] dark:border-[#1e2538] dark:bg-[#111520] dark:text-[#34d399]"
            >
              <Mic className="size-4" aria-hidden="true" />
            </button>
            <button
              type="submit"
              disabled={loading || (!input.trim() && !attachedFile)}
              aria-label="Send prompt"
              className="grid size-9 place-items-center rounded-full bg-[#0f6b53] text-white transition-colors hover:bg-[#0b5340] disabled:opacity-40"
            >
              {loading ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <ArrowUp className="size-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </form>

      <LiveVoiceModal
        open={voiceOpen}
        onClose={() => setVoiceOpen(false)}
        symbol={symbol}
      />
    </div>
  );
}
