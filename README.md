# PreCheck Voice

**The NMPA hotline that actually picks up.** Say what your medical device is and what it is for; hear a grounded first-pass NMPA class, the closest catalogue entry, and the first dossier items a reviewer will open.

Built for the **Twilio Voice AI Hackathon** — Track 1: The Voice AI Agent.

- Live browser agent: https://zyf2492313716-cloud.github.io/precheck-voice/
- Twilio phone line: see the Devpost submission for the number
- Demo video: see the Devpost submission

![PreCheck Voice answering an ECG patch description](docs/screenshots/ecg-brief.png)

![A wellness device sitting outside medical-device scope, with the claim re-check offered](docs/screenshots/massage-gun-outside-scope.png)

![After the caller adds an ECG algorithm claim, the same device is re-checked as Class II](docs/screenshots/reclassify-after-ecg-claim.png)

## What it does

- **Talk instead of filling a form.** In the browser the page listens with the Web Speech API and reads the answer back with speech synthesis; on the phone Twilio collects speech with `<Gather input="speech">` or ConversationRelay.
- **Tool-grounded answers.** Every turn that carries device information runs `classify_device` over a bundled, 3,022-entry NMPA Medical Device Classification Catalogue snapshot and returns band, closest entry, confidence, reason and dossier items.
- **Short multi-turn memory.** The caller can add one detail and hear the class move: a massage gun is outside scope, the same product with an ECG algorithm that flags atrial fibrillation becomes Class II, an implanted stimulator becomes Class III. Questions like "what do I file first" and "what would change the class" are answered from the current brief instead of being appended to the description.
- **Bilingual browser, English phone line.** The browser agent accepts English or Mandarin and speaks back in the same language. The phone line is English (Polly Joanna).
- **Optional LLM phrasing.** The classifier is deterministic. A visitor can optionally enter an OpenAI-compatible provider key in Model settings; a model then rephrases the answer for the call but cannot change the band, code or confidence. With no key, grounded templates run and nothing leaves the page.

## Architecture

```
Caller ── phone call ──▶ Twilio phone number
                            │  POST webhook
                            ▼
                 Twilio Function  /voice          (twilio/functions/voice.js)
                 <Gather input="speech"> loop
                            │  classify(text)
                            ▼
                 NMPA catalogue snapshot + rules   (_classifier.js, _catalog.json)

Caller ── browser ───▶ GitHub Pages (web/)
                            │  Web Speech API: speech → text
                            │  classify_device(text)  →  brief
                            │  speechSynthesis: text → speech
                            ▼
                 optional OpenAI-compatible LLM (phrasing only)

Twilio ConversationRelay (accounts where it is enabled)
Caller ── phone ──▶ Twilio ConversationRelay ── WebSocket ──▶ server/conversation-relay.mjs
                            │  text ↔ text; Twilio handles STT and TTS
```

| Path | What it is |
| --- | --- |
| `web/` | Static browser agent (GitHub Pages) |
| `web/classifier.js`, `web/catalog.json` | Rule engine and catalogue snapshot |
| `web/agent.js` | Conversation state, reclassification, contextual answers, optional LLM phrasing |
| `twilio/functions/voice.js` | Twilio Serverless Function: `/voice` webhook that returns TwiML |
| `server/conversation-relay.mjs` | WebSocket server for Twilio ConversationRelay (`/twiml`, `/ws`) |
| `scripts/build_twilio.mjs` | Converts the shared classifier into the CommonJS module Twilio Functions load |

## Run locally

```bash
npm start                      # http://127.0.0.1:8123
npm run test:agent             # multi-turn script, no browser needed
npm run build:twilio           # creates twilio/functions/_classifier.js and _catalog.json
```

Browser voice input needs Chrome or Edge; typing works in any browser. Speech synthesis is optional and can be switched off with "Speak replies".

## Twilio setup

1. Create a Twilio Trial account and get a phone number with Voice.
2. Build the bundle: `npm run build:twilio`.
3. Deploy `twilio/` as a Twilio Serverless service (Services → Functions → Deploy) or use the Twilio Serverless Toolkit: `twilio serverless:deploy --functions-folder twilio/functions`.
4. Point the number's **A call comes in** webhook at `https://<your-service>.twil.io/voice` (HTTP POST).
5. Optional, for ConversationRelay: run `cd server && npm install && PUBLIC_HOST=<public-host> npm start`, then set the number's webhook to `https://<public-host>/twiml`.

**Trial note.** Twilio trial accounts cannot use ConversationRelay. The phone number therefore uses the `<Gather input="speech">` loop, which works on a trial account, with the same classifier and wording as the browser agent. The ConversationRelay endpoint is included for accounts that have it enabled (the hackathon offers a promo upgrade; see the submission notes).

## Disclosure and limits

- `web/classifier.js`, `web/catalog.json` and the classification rules are reused from the author's earlier NMPA Precheck project; the voice interface, conversation state, Twilio Function, ConversationRelay server and demo were built for this hackathon in December 2026.
- A first-pass rule engine is not a regulatory opinion. Only a written classification opinion from NMPA or a notified body is binding. PreCheck Voice does not file registrations, estimate timelines or costs, or give legal advice.
- The catalogue snapshot is public NMPA classification data bundled at build time; no patient data is collected. The browser agent sends nothing anywhere unless the visitor turns on optional LLM phrasing.

## License

MIT — see [LICENSE](LICENSE).
