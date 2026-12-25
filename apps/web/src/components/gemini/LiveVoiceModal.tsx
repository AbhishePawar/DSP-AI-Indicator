"use client";

import { Mic, MicOff, PhoneOff, Radio, Send, Volume2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

const VOICES = [
  { id: "Kore", label: "Kore (Calm Analyst)" },
  { id: "Puck", label: "Puck (Conversational)" },
  { id: "Charon", label: "Charon (Measured)" },
  { id: "Fenrir", label: "Fenrir (Deep)" },
  { id: "Aoede", label: "Aoede (Warm)" },
] as const;

interface TranscriptEntry {
  id: string;
  role: "user" | "assistant";
  text: string;
}

interface LiveVoiceModalProps {
  open: boolean;
  onClose: () => void;
  symbol?: string | null;
}

function downsampleTo16kPcmBase64(
  input: Float32Array,
  inputSampleRate: number,
): string {
  const targetRate = 16000;
  let outputLength = input.length;
  let samples: Float32Array;

  if (inputSampleRate === targetRate) {
    samples = input;
  } else {
    const ratio = inputSampleRate / targetRate;
    outputLength = Math.max(1, Math.floor(input.length / ratio));
    samples = new Float32Array(outputLength);
    for (let i = 0; i < outputLength; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(input.length, Math.floor((i + 1) * ratio));
      let sum = 0;
      let count = 0;
      for (let j = start; j < end; j++) {
        sum += input[j] ?? 0;
        count++;
      }
      samples[i] = count > 0 ? sum / count : 0;
    }
  }

  const pcm16 = new Int16Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
    pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }

  const bytes = new Uint8Array(pcm16.buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function decodePcm24kBase64ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

export function LiveVoiceModal({ open, onClose, symbol }: LiveVoiceModalProps) {
  const [status, setStatus] = useState<
    "idle" | "connecting" | "connected" | "error"
  >("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [voiceName, setVoiceName] = useState<string>("Kore");
  const [muted, setMuted] = useState(false);
  const [assistantSpeaking, setAssistantSpeaking] = useState(false);
  const [textDraft, setTextDraft] = useState("");
  const [transcripts, setTranscripts] = useState<TranscriptEntry[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef<number>(0);
  const mutedRef = useRef<boolean>(false);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const stopPlayback = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // Ignore already stopped source.
      }
    }
    activeSourcesRef.current.clear();
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
    setAssistantSpeaking(false);
  }, []);

  const cleanup = useCallback(() => {
    stopPlayback();

    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // Ignore disconnect error.
      }
      processorRef.current = null;
    }

    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((track) => track.stop());
      micStreamRef.current = null;
    }

    if (inputCtxRef.current) {
      void inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }

    if (outputCtxRef.current) {
      void outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }

    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: "stop" }));
        }
        wsRef.current.close();
      } catch {
        // Ignore close error.
      }
      wsRef.current = null;
    }

    setStatus("idle");
    setAssistantSpeaking(false);
  }, [stopPlayback]);

  useEffect(() => {
    if (!open) {
      cleanup();
    }
    return () => {
      cleanup();
    };
  }, [open, cleanup]);

  const appendTranscript = useCallback(
    (role: "user" | "assistant", chunk: string) => {
      const cleaned = chunk.trim();
      if (!cleaned) return;
      setTranscripts((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.role === role) {
          const updated = [...prev];
          updated[updated.length - 1] = {
            ...last,
            text: `${last.text} ${cleaned}`.replace(/\s+/g, " ").trim(),
          };
          return updated;
        }
        return [
          ...prev,
          { id: `${Date.now()}-${Math.random()}`, role, text: cleaned },
        ];
      });
    },
    [],
  );

  const enqueueAudio = useCallback((base64Pcm: string) => {
    if (!outputCtxRef.current) {
      outputCtxRef.current = new AudioContext({ sampleRate: 24000 });
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    }
    const ctx = outputCtxRef.current;
    if (ctx.state === "suspended") {
      void ctx.resume();
    }

    const float32 = decodePcm24kBase64ToFloat32(base64Pcm);
    if (float32.length === 0) return;

    const buffer = ctx.createBuffer(1, float32.length, 24000);
    buffer.getChannelData(0).set(float32);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.015, nextStartTimeRef.current);
    nextStartTimeRef.current = startAt + buffer.duration;

    activeSourcesRef.current.add(source);
    setAssistantSpeaking(true);

    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0) {
        setAssistantSpeaking(false);
      }
    };

    source.start(startAt);
  }, []);

  const startSession = useCallback(async () => {
    cleanup();
    setErrorMessage(null);
    setStatus("connecting");
    setTranscripts([]);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      micStreamRef.current = stream;

      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${protocol}//${window.location.host}/api/gemini/live`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: "start",
            voiceName,
            symbol: symbol || undefined,
          }),
        );
      };

      ws.onmessage = (event) => {
        let payload: { type?: string; data?: string; text?: string; message?: string };
        try {
          payload = JSON.parse(String(event.data));
        } catch {
          return;
        }

        if (payload.type === "ready") {
          setStatus("connected");
          const inputCtx = new AudioContext();
          inputCtxRef.current = inputCtx;
          const sourceNode = inputCtx.createMediaStreamSource(stream);
          const processor = inputCtx.createScriptProcessor(4096, 1, 1);
          processorRef.current = processor;

          processor.onaudioprocess = (audioEvent) => {
            if (mutedRef.current) return;
            const currentWs = wsRef.current;
            if (!currentWs || currentWs.readyState !== WebSocket.OPEN) return;
            const channelData = audioEvent.inputBuffer.getChannelData(0);
            const encoded = downsampleTo16kPcmBase64(
              channelData,
              inputCtx.sampleRate,
            );
            currentWs.send(JSON.stringify({ type: "audio", data: encoded }));
          };

          sourceNode.connect(processor);
          processor.connect(inputCtx.destination);
        } else if (payload.type === "audio" && payload.data) {
          enqueueAudio(payload.data);
        } else if (payload.type === "interrupted") {
          stopPlayback();
        } else if (payload.type === "input_transcript" && payload.text) {
          appendTranscript("user", payload.text);
        } else if (payload.type === "output_transcript" && payload.text) {
          appendTranscript("assistant", payload.text);
        } else if (payload.type === "error") {
          setErrorMessage(payload.message || "Voice connection error.");
          setStatus("error");
        } else if (payload.type === "closed") {
          setStatus("idle");
        }
      };

      ws.onerror = () => {
        setErrorMessage("Could not connect to the Live Voice WebSocket endpoint.");
        setStatus("error");
      };

      ws.onclose = () => {
        setStatus((prev) => (prev === "error" ? "error" : "idle"));
      };
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Microphone access was denied or unavailable.";
      setErrorMessage(msg);
      setStatus("error");
    }
  }, [appendTranscript, cleanup, enqueueAudio, stopPlayback, symbol, voiceName]);

  const sendTextTurn = () => {
    const trimmed = textDraft.trim();
    if (!trimmed || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      return;
    }
    wsRef.current.send(JSON.stringify({ type: "text", text: trimmed }));
    appendTranscript("user", trimmed);
    setTextDraft("");
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Live Voice Research Analyst"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
    >
      <div className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl border border-[#dce8e3] bg-white shadow-2xl dark:border-[#1e2538] dark:bg-[#111520]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#e5ece9] px-6 py-4 dark:border-[#1e2538]">
          <div className="flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-2xl bg-[#f1f7f4] text-[#0f6b53] dark:bg-[#10261f] dark:text-[#34d399]">
              <Radio className="size-4" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[#0f172a] dark:text-[#f8fafc]">
                Live Voice Research Analyst
              </h2>
              <p className="text-xs text-[#64748b] dark:text-[#94a3b8]">
                Real-time bidirectional voice via Gemini 4 Live
                {symbol ? ` · Context: ${symbol}` : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              cleanup();
              onClose();
            }}
            aria-label="Close voice analyst"
            className="grid size-9 place-items-center rounded-full text-[#526174] transition-colors hover:bg-[#f1f7f4] hover:text-[#0f172a] dark:text-[#94a3b8] dark:hover:bg-[#181e2e] dark:hover:text-white"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {/* Voice status & controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f1f5f9] bg-[#f8fbf9] px-6 py-3 dark:border-[#1e2538] dark:bg-[#0d111a]">
          <label className="flex items-center gap-2 text-xs font-medium text-[#475569] dark:text-[#94a3b8]">
            <span>Voice:</span>
            <select
              value={voiceName}
              disabled={status === "connected" || status === "connecting"}
              onChange={(e) => setVoiceName(e.target.value)}
              className="rounded-lg border border-[#d4e5de] bg-white px-2.5 py-1 text-xs font-semibold text-[#0f172a] outline-none focus:border-[#0f6b53] disabled:opacity-60 dark:border-[#1e2538] dark:bg-[#111520] dark:text-white"
            >
              {VOICES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>

          <div className="flex items-center gap-2">
            {status === "connected" ? (
              <>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ecfdf5] px-2.5 py-1 text-xs font-semibold text-[#0f6b53] dark:bg-[#10261f] dark:text-[#34d399]">
                  <Volume2 className="size-3.5" aria-hidden="true" />
                  <span>{assistantSpeaking ? "Speaking…" : "Listening…"}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setMuted((prev) => !prev)}
                  className={`inline-flex min-h-8 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                    muted
                      ? "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c] dark:border-[#7f1d1d] dark:bg-[#2a1215] dark:text-[#fb7185]"
                      : "border-[#dce8e3] bg-white text-[#1e293b] hover:border-[#0f6b53] dark:border-[#1e2538] dark:bg-[#111520] dark:text-[#e2e8f0] dark:hover:border-[#2dd4bf]"
                  }`}
                >
                  {muted ? (
                    <>
                      <MicOff className="size-3.5" aria-hidden="true" />
                      <span>Muted</span>
                    </>
                  ) : (
                    <>
                      <Mic className="size-3.5" aria-hidden="true" />
                      <span>Mic on</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={cleanup}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-xl bg-[#dc2626] px-3 text-xs font-semibold text-white hover:bg-[#b91c1c]"
                >
                  <PhoneOff className="size-3.5" aria-hidden="true" />
                  <span>End</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={status === "connecting"}
                onClick={() => void startSession()}
                className="inline-flex min-h-9 items-center gap-2 rounded-xl bg-[#0f6b53] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#0b5340] disabled:opacity-60"
              >
                <Mic className="size-3.5" aria-hidden="true" />
                <span>
                  {status === "connecting"
                    ? "Connecting microphone…"
                    : "Start voice conversation"}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Live Transcript area */}
        <div className="flex-1 space-y-3 overflow-y-auto px-6 py-5">
          {errorMessage ? (
            <div
              role="alert"
              className="rounded-2xl border border-[#fecaca] bg-[#fef2f2] px-4 py-3 text-xs text-[#b91c1c] dark:border-[#7f1d1d] dark:bg-[#2a1215] dark:text-[#fca5a5]"
            >
              {errorMessage}
            </div>
          ) : null}

          {transcripts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#d4e5de] bg-[#f8fbf9] px-5 py-8 text-center dark:border-[#1e2538] dark:bg-[#0d111a]">
              <p className="text-sm font-semibold text-[#0f172a] dark:text-[#f8fafc]">
                Speak naturally about any company or sector
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-[#64748b] dark:text-[#94a3b8]">
                Click &ldquo;Start voice conversation&rdquo; and ask questions like
                &ldquo;Walk me through Infosys margin durability&rdquo; or
                &ldquo;Compare HDFC Bank and ICICI Bank quality pillars&rdquo;.
                You can interrupt at any time.
              </p>
            </div>
          ) : (
            transcripts.map((item) => (
              <div
                key={item.id}
                className={`flex ${
                  item.role === "user" ? "justify-end" : "justify-start"
                }`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                    item.role === "user"
                      ? "bg-[#0f6b53] text-white"
                      : "border border-[#e5ece9] bg-[#f8fbf9] text-[#0f172a] dark:border-[#1e2538] dark:bg-[#181e2e] dark:text-[#e2e8f0]"
                  }`}
                >
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider opacity-75">
                    {item.role === "user" ? "You" : "DSP Live Analyst"}
                  </p>
                  <p>{item.text}</p>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Optional typed nudge during live voice session */}
        {status === "connected" ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendTextTurn();
            }}
            className="flex items-center gap-2 border-t border-[#e5ece9] px-5 py-3 dark:border-[#1e2538]"
          >
            <input
              type="text"
              value={textDraft}
              onChange={(e) => setTextDraft(e.target.value)}
              placeholder="Or type a follow-up while listening…"
              className="min-h-10 flex-1 rounded-xl border border-[#dce8e3] bg-white px-3.5 text-sm text-[#0f172a] outline-none focus:border-[#0f6b53] dark:border-[#1e2538] dark:bg-[#0d111a] dark:text-white"
            />
            <button
              type="submit"
              disabled={!textDraft.trim()}
              aria-label="Send text to live voice session"
              className="grid size-10 place-items-center rounded-xl bg-[#0f6b53] text-white transition-colors hover:bg-[#0b5340] disabled:opacity-40"
            >
              <Send className="size-4" aria-hidden="true" />
            </button>
          </form>
        ) : null}
      </div>
    </div>
  );
}
