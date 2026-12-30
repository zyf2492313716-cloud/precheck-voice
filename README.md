# PreCheck Voice

**The NMPA hotline that actually picks up.** Say what your medical device is and what it is for; hear a grounded first-pass NMPA class, the closest catalogue entry, and the first dossier items a reviewer will open.

Built for the **Twilio Voice AI Hackathon** — Track 1: The Voice AI Agent.

- Live browser agent: https://zyf2492313716-cloud.github.io/precheck-voice/
- Twilio phone line: not provisioned yet; Twilio signup is waiting on mobile verification
- Demo video: https://youtu.be/GkhTjYapJYI

> Current status (2026-12-31): the browser agent, ConversationRelay server and demo are complete. Twilio account verification is still pending, so there is no public Twilio number and the Devpost project has not been created. The `<Gather>` Twilio Function in this repo is a local trial fallback only, not the hackathon voice path.

![PreCheck Voice answering an ECG patch description](docs/screenshots/ecg-brief.png)

![A wellness device sitting outside medical-device scope, with the claim re-check offered](docs/screenshots/massage-gun-outside-scope.png)

![After the caller adds an ECG algorithm claim, the same device is re-checked as Class II](docs/screenshots/reclassify-after-ecg-claim.png)

## What it does

- **Talk instead of filling a form.** In the browser the page listens with the Web Speech API and reads the answer back with speech synthesis. The phone path is **Twilio ConversationRelay**: Twilio handles speech recognition and TTS, and the WebSocket server in `server/conversation-relay.mjs` runs the same classifier and wording.
- **Tool-grounded answers.** Every turn that carries device information runs `classify_device` over a bundled, 3,022-entry NMPA Medical Device Classification Catalogue snapshot and returns band, closest entry, confidence, reason and dossier items.
- **Short multi-turn memory.** The caller can add one detail and hear the class move: a massage gun is outside scope, the same product with an ECG algorithm that flags atrial fibrillation becomes Class II, an implanted stimulator becomes Class III. Questions like "what do I file first" and "what would change the class" are answered from the current brief instead of being appended to the description.
- **Bilingual browser, English phone line.** The browser agent accepts English or Mandarin and speaks back in the same language. The phone line is English (Polly Joanna).
- **Optional LLM phrasing.** The classifier is deterministic. A visitor can optionally enter an OpenAI-compatible provider key in Model settings; a model then rephrases the answer for the call but cannot change the band, code or confidence. The ConversationRelay server does the same on the phone when `LLM_BASE_URL` and `LLM_API_KEY` are set. With no key, grounded templates run.

## Architecture

```
Caller ── phone call ──▶ Twilio phone number
                            │  POST /twiml
                            ▼
                 server/conversation-relay.mjs
                 <Connect><ConversationRelay>  ⇄  WebSocket /ws
                            │  text turns, deterministic classify(text)
                            ▼
                 NMPA catalogue snapshot + rules   (_classifier.js, _catalog.json)
                            │
                            ▼
                 optional LLM paraphrase (LLM_BASE_URL / LLM_API_KEY)

Caller ── browser ───▶ GitHub Pages (web/)
                            │  Web Speech API: speech → text
                            │  classify_device(text)  →  brief
                            │  speechSynthesis: text → speech
                            ▼
                 optional OpenAI-compatible LLM (phrasing only)

The local `<Gather input="speech">` Twilio Function in `twilio/functions/voice.js` is kept only as a fallback for a trial account while developing. It is not the architecture this submission should use.

| Path | What it is |
| --- | --- |
| `web/` | Static browser agent (GitHub Pages) |
| `web/classifier.js`, `web/catalog.json` | Rule engine and catalogue snapshot |
| `web/agent.js` | Conversation state, reclassification, contextual answers, optional LLM phrasing |
| `twilio/functions/voice.js` | Trial-only `<Gather>` fallback webhook; shares the classifier and wording |
| `server/conversation-relay.mjs` | ConversationRelay server: `/twiml`, WebSocket `/ws`, optional LLM paraphrase |
| `scripts/build_twilio.mjs` | Converts the shared classifier into the CommonJS module Twilio Functions load |

## Run locally

```bash
npm start                      # http://127.0.0.1:8123
npm run test:agent             # multi-turn script, no browser needed
npm run build:twilio           # creates twilio/functions/_classifier.js and _catalog.json
```

Browser voice input needs Chrome or Edge; typing works in any browser. Speech synthesis is optional and can be switched off with "Speak replies".

## Twilio setup (ConversationRelay path)

1. Create a Twilio account with Voice and a number that supports ConversationRelay.
2. Build the shared classifier bundle: `npm run build:twilio`.
3. Deploy `server/` to a public HTTPS host that supports WebSockets (it needs a public `PUBLIC_HOST`, for example `precheck.example.com`). Set `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL` if you want the optional LLM paraphrase; the grounded template is used when they are absent.
4. Point the number's **A call comes in** webhook at `https://<public-host>/twiml` (HTTP POST).
5. Call the number. Twilio connects to `wss://<public-host>/ws` and sends `prompt` messages; the server answers with text tokens.

**Trial note.** Twilio trial accounts cannot use ConversationRelay. The `<Gather input="speech">` function in `twilio/functions/voice.js` is a local trial fallback for checking the classifier and wording, not the submission architecture. `npm run test` exercises the browser agent and the relay turn logic without a Twilio account.

## Disclosure and limits

- `web/classifier.js`, `web/catalog.json` and the classification rules are reused from the author's earlier NMPA Precheck project; the voice interface, conversation state, Twilio Function, ConversationRelay server and demo were built for this hackathon in December 2026.
- A first-pass rule engine is not a regulatory opinion. Only a written classification opinion from NMPA or a notified body is binding. PreCheck Voice does not file registrations, estimate timelines or costs, or give legal advice.
- The catalogue snapshot is public NMPA classification data bundled at build time; no patient data is collected. The browser agent sends nothing anywhere unless the visitor turns on optional LLM phrasing.

## License

MIT — see [LICENSE](LICENSE).
