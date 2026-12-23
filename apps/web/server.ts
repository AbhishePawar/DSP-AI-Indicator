import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath, parse } from "node:url";

import { GoogleGenAI, Modality, type LiveServerMessage } from "@google/genai";
import next from "next";
import { WebSocket, WebSocketServer } from "ws";

const appDir = path.dirname(fileURLToPath(import.meta.url));
const dev = process.env.NODE_ENV !== "production";
const hostname = process.env.HOSTNAME || "0.0.0.0";
const port = Number(process.env.PORT || 3000);

const app = next({ dev, dir: appDir, hostname, port, webpack: true });
const handle = app.getRequestHandler();

const LIVE_VOICE_SYSTEM_INSTRUCTION = `You are the DSP AI Indicator live voice equity research analyst.
Speak clearly, concisely, and calmly in a natural conversational cadence (typically 2-5 sentences per turn unless the user asks for a deep dive).
Focus on business quality, financial fundamentals, valuation discipline, and risk factors for Indian (NSE/BSE) and global stocks.
Never give personalized buy/sell orders or claim to be a SEBI-registered advisor. If you do not have a live price, state that clearly.`;

const ALLOWED_VOICES = new Set(["Puck", "Charon", "Kore", "Fenrir", "Aoede"]);
const MAX_CONCURRENT_LIVE_SESSIONS = 10;
const LIVE_SESSION_IDLE_MS = 10 * 60 * 1000; // 10 minutes

function isLiveUpgradeAuthorized(headers: Record<string, string | string[] | undefined>): boolean {
  if (process.env.DSP_GEMINI_REQUIRE_AUTH !== "true") return true;
  const auth = Array.isArray(headers.authorization)
    ? headers.authorization[0] || ""
    : headers.authorization || "";
  const cookie = Array.isArray(headers.cookie)
    ? headers.cookie.join("; ")
    : headers.cookie || "";
  const hasBearer = /^Bearer\s+\S+/i.test(auth);
  const hasSessionCookie =
    /(?:dsp_session|dsp_access_token|session_id)=[^;\s]+/i.test(cookie);
  return hasBearer || hasSessionCookie;
}

interface ClientLiveMessage {
  type: "start" | "audio" | "text" | "stop";
  voiceName?: string;
  symbol?: string;
  data?: string;
  text?: string;
}

app
  .prepare()
  .then(() => {
    const upgradeHandler = app.getUpgradeHandler();

    const server = createServer((req, res) => {
      const parsedUrl = parse(req.url || "/", true);
      handle(req, res, parsedUrl).catch((err) => {
        console.error("Request handling error:", err);
        if (!res.headersSent) {
          res.statusCode = 500;
          res.end("Internal Server Error");
        }
      });
    });

    server.on("clientError", (_err, socket) => {
      if (socket.writable) {
        socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
      }
    });

    const wss = new WebSocketServer({ noServer: true });
    let activeLiveSockets = 0;

    server.on("upgrade", (req, socket, head) => {
      socket.on("error", () => {
        // Ignore aborted client upgrade sockets cleanly.
      });
      const { pathname } = parse(req.url || "/", true);
      if (pathname === "/api/gemini/live") {
        if (!isLiveUpgradeAuthorized(req.headers)) {
          socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
          socket.destroy();
          return;
        }
        if (activeLiveSockets >= MAX_CONCURRENT_LIVE_SESSIONS) {
          socket.write("HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n");
          socket.destroy();
          return;
        }
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit("connection", ws, req);
        });
      } else if (upgradeHandler) {
        void upgradeHandler(req, socket, head);
      } else {
        socket.destroy();
      }
    });

  wss.on("connection", (ws: WebSocket) => {
    activeLiveSockets += 1;
    type LiveSession = Awaited<ReturnType<GoogleGenAI["live"]["connect"]>>;
    let session: LiveSession | null = null;
    let isClosing = false;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;

    const sendJson = (payload: Record<string, unknown>) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
      }
    };

    const closeSession = () => {
      if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
      if (session) {
        try {
          session.close();
        } catch {
          // Ignore already-closed live session.
        }
        session = null;
      }
    };

    const touchIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        sendJson({ type: "error", message: "Voice session closed after inactivity timeout." });
        closeSession();
        ws.close();
      }, LIVE_SESSION_IDLE_MS);
    };

    touchIdleTimer();

    ws.on("message", async (raw) => {
      touchIdleTimer();
      let msg: ClientLiveMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientLiveMessage;
      } catch {
        sendJson({ type: "error", message: "Invalid JSON payload." });
        return;
      }

      if (msg.type === "start") {
        closeSession();
        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey) {
          sendJson({
            type: "error",
            message: "GEMINI_API_KEY is not configured on the server.",
          });
          return;
        }

        const voiceName =
          msg.voiceName && ALLOWED_VOICES.has(msg.voiceName)
            ? msg.voiceName
            : "Kore";
        const symbolNote = msg.symbol?.trim()
          ? `\nActive company context: ${msg.symbol.trim().toUpperCase()}.`
          : "";

        try {
          const liveAi = new GoogleGenAI({
            apiKey,
            apiVersion: "v1beta",
            httpOptions: {
              headers: {
                "User-Agent": "aistudio-build",
              },
            },
          });

          session = await liveAi.live.connect({
            model: "gemini-4-live",
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName,
                  },
                },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              systemInstruction: {
                parts: [
                  {
                    text: `${LIVE_VOICE_SYSTEM_INSTRUCTION}${symbolNote}`,
                  },
                ],
              },
            },
            callbacks: {
              onopen: () => {
                sendJson({ type: "ready", voiceName });
              },
              onmessage: (serverMsg: LiveServerMessage) => {
                const sc = serverMsg.serverContent;
                if (!sc) return;

                if (sc.interrupted) {
                  sendJson({ type: "interrupted" });
                }

                if (sc.inputTranscription?.text) {
                  sendJson({
                    type: "input_transcript",
                    text: sc.inputTranscription.text,
                  });
                }

                if (sc.outputTranscription?.text) {
                  sendJson({
                    type: "output_transcript",
                    text: sc.outputTranscription.text,
                  });
                }

                const parts = sc.modelTurn?.parts ?? [];
                for (const part of parts) {
                  if (part.inlineData?.data) {
                    sendJson({
                      type: "audio",
                      data: part.inlineData.data,
                      mimeType:
                        part.inlineData.mimeType || "audio/pcm;rate=24000",
                    });
                  }
                }

                if (sc.turnComplete) {
                  sendJson({ type: "turn_complete" });
                }
              },
              onerror: (err: unknown) => {
                const errMsg =
                  err instanceof Error
                    ? err.message
                    : "Gemini Live connection error.";
                sendJson({ type: "error", message: errMsg });
              },
              onclose: () => {
                if (!isClosing) {
                  sendJson({ type: "closed" });
                }
              },
            },
          });
        } catch (err) {
          const errMsg =
            err instanceof Error
              ? err.message
              : "Failed to start Gemini Live voice session.";
          sendJson({ type: "error", message: errMsg });
        }
        return;
      }

      if (msg.type === "audio" && session && typeof msg.data === "string") {
        try {
          session.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: "audio/pcm;rate=16000",
            },
          });
        } catch {
          // Ignore transient closed-session writes.
        }
        return;
      }

      if (msg.type === "text" && session && typeof msg.text === "string" && msg.text.trim()) {
        try {
          session.sendClientContent({
            turns: [
              {
                role: "user",
                parts: [{ text: msg.text.trim() }],
              },
            ],
            turnComplete: true,
          });
        } catch {
          sendJson({
            type: "error",
            message: "Unable to send text turn to active voice session.",
          });
        }
        return;
      }

      if (msg.type === "stop") {
        closeSession();
        sendJson({ type: "closed" });
      }
    });

    ws.on("close", () => {
      isClosing = true;
      activeLiveSockets = Math.max(0, activeLiveSockets - 1);
      closeSession();
    });
  });

  server.listen(port, hostname, () => {
    console.log(
      `> DSP AI Indicator ready on http://${hostname}:${port} (dev=${dev}, live-ws=/api/gemini/live)`,
    );
  });
  })
  .catch((err) => {
    console.error("Failed to start DSP AI Indicator server:", err);
    process.exit(1);
  });
