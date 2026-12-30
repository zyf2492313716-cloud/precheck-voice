/*
 * PreCheck Voice — Twilio ConversationRelay endpoint.
 *
 * Twilio handles speech recognition and TTS; this WebSocket only exchanges text.
 * Run:  cd server && npm install && PUBLIC_HOST=your-host.example.com npm start
 * Then set the phone number webhook to https://<host>/twiml (POST).
 */
import http from "node:http";
import { WebSocketServer } from "ws";
import { createRelaySession, phraseWithLLM, llmConfigFromEnv } from "./relay-agent.mjs";

const PORT = Number(process.env.PORT || 8787);
const PUBLIC_HOST = (process.env.PUBLIC_HOST || `localhost:${PORT}`).replace(/^https?:\/\//, "").replace(/\/+$/, "");
const WS_URL = `wss://${PUBLIC_HOST}/ws`;
const GREETING = "You have reached PreCheck Voice, an NMPA medical device precheck line. Tell me what your device is and what it is for, in one sentence. This is a first pass, not a regulatory opinion.";
const LLM = llmConfigFromEnv();

const server = http.createServer((req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify({ ok: true, service: "precheck-voice-relay" }));
  }
  if (req.method === "POST" && req.url === "/twiml") {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="Polly.Joanna">Connecting you to PreCheck Voice.</Say>
  <Connect>
    <ConversationRelay url="${WS_URL}" voice="Polly.Joanna" language="en-US" interruptible="true" />
  </Connect>
</Response>`;
    res.writeHead(200, { "content-type": "text/xml" });
    return res.end(xml);
  }
  res.writeHead(404, { "content-type": "text/plain" });
  res.end("not found");
});

const wss = new WebSocketServer({ server, path: "/ws" });

wss.on("connection", (ws) => {
  const session = createRelaySession();
  let callSid = "";
  let queue = Promise.resolve();

  const sendText = async (text) => {
    // ConversationRelay speaks tokens in order; chunk by sentence so barge-in can interrupt between chunks.
    const parts = String(text).match(/[^.!?]+[.!?]*\s*/g) || [String(text)];
    for (const part of parts) {
      if (ws.readyState !== ws.OPEN) return;
      ws.send(JSON.stringify({ type: "text", token: part, last: false }));
      await new Promise((r) => setTimeout(r, 60));
    }
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: "text", token: "", last: true }));
  };

  ws.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (msg.type === "setup") {
      callSid = msg.callSid || "";
      ws.send(JSON.stringify({ type: "text", token: GREETING, last: true }));
      return;
    }
    if (msg.type === "interrupt") {
      queue = Promise.resolve();
      return;
    }
    if (msg.type === "error") {
      console.error("relay error", callSid, msg.description || msg);
      return;
    }
    if (msg.type === "prompt") {
      const said = String(msg.voicePrompt || "").trim();
      if (!said) return;
      queue = queue.then(async () => {
        const turn = session.respond(said);
        const phrased = await phraseWithLLM(said, turn, LLM).catch(() => "");
        await sendText(phrased || turn.speech);
      }).catch((err) => console.error("turn failed", callSid, err));
    }
  });

  ws.on("close", () => { session.reset(); });
});

server.listen(PORT, () => {
  console.log(`PreCheck Voice relay on :${PORT}  twiml -> https://${PUBLIC_HOST}/twiml  ws -> ${WS_URL}  llm -> ${LLM ? LLM.model : "off (grounded template)"}`);
});
