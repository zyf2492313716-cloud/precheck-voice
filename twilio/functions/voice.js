/*
 * PreCheck Voice — Twilio Voice webhook.
 *
 * Deploy as a Twilio Serverless Function named "voice". Point a phone number's
 * "A call comes in" webhook to https://<service>.twil.io/voice (POST).
 *
 * This <Gather input="speech"> loop is a trial-only fallback for local checks. The hackathon
 * voice path is Twilio ConversationRelay in server/conversation-relay.mjs (webhook /twiml,
 * WebSocket /ws). The classifier and wording are shared by the browser agent and both phone paths.
 */
const { classify } = require("./_classifier");

const QUESTION = /\b(what|which|why|how|does|do|is|are|can|could|would|should)\b/i;
const FOLLOW_UP = /\b(it is|it's|its|it has|it also|also|actually|and it|it uses|it runs|it can|it measures|it treats|it monitors|it detects|implanted|implant|software|algorithm|\bai\b|diagnos|treat|therapy|monitor|measure|sensor|worn|wearable|inserted|injected|sterile|single use)\b/i;
const RESET = /\b(new device|start over|start again|another device|reset|clear)\b/i;
const FILE = /\b(file|dossier|prepare|next|document|submit|registration|register)\b/i;
const CHANGE = /\b(change|higher|lower|reclass|upclass|downgrade|risk)\b/i;
const CONF = /\b(confiden|sure|reliable|accurate|opinion|binding|lawyer|nmpa)\b/i;

function encode(text) {
  return Buffer.from(String(text || ""), "utf8").toString("base64url");
}
function decode(s) {
  if (!s) return "";
  try { return Buffer.from(String(s), "base64url").toString("utf8").slice(0, 700); } catch { return ""; }
}
function one(s) { return String(s || "").replace(/\s+/g, " ").trim(); }

const SPOKEN_BAND = { I: "Class One, record filing", II: "Class Two, registration", III: "Class Three, registration", NONE: "Outside medical device scope" };

function sayResult(result) {
  if (!result || !result.ok) return "I could not read that description. Tell me what the device is and what it is for.";
  if (result.band === "NONE") {
    return `On this description, it sits outside medical-device scope. Wellness purpose and wellness claims with no disease language keep it outside device scope on this description. If the labeling claims to diagnose, treat, monitor or prevent a disease, say that claim and I will re-check.`;
  }
  const cat = result.category
    ? `The closest catalogue entry is code ${result.category.code}, placed in Class ${result.category.class || "not stated"}.`
    : "";
  let why = String(result.reason || "").replace(/[\u4e00-\u9fff、，\s]+/g, " ").trim();
  if (/read as|reads as/.test(result.reason || "")) why = `The wording reads closest to catalogue entry ${result.category ? result.category.code : ""} in that class.`;
  if (/closest catalogue entry is/.test(result.reason || "") && result.category) why = `The closest catalogue entry is code ${result.category.code}, in Class ${result.category.class}.`;
  const first = result.gaps && result.gaps[0] ? `The first item a reviewer opens is: ${result.gaps[0]}.` : "";
  return `First pass: ${SPOKEN_BAND[result.band] || result.bandLabel}. ${cat} ${why} ${first}`;
}

function answerFor(speechRaw, previousDescription) {
  let speech = one(speechRaw);
  let desc = previousDescription || "";
  if (RESET.test(speech)) {
    const rest = speech.replace(/^(please\s+)?(new device|start over|start again|another device|reset|clear)[\s.,:;!—-]*/i, "").trim();
    desc = "";
    if (rest.split(/\s+/).filter(Boolean).length < 3) {
      return { desc: "", speech: "Starting fresh. Describe the new device in one sentence.", result: null, ask: true };
    }
    speech = rest;
  }
  const hadResult = !!desc;
  const current = hadResult ? classify(desc) : null;
  const questionOnly = hadResult && QUESTION.test(speech) && !FOLLOW_UP.test(speech);
  if (questionOnly && FILE.test(speech)) {
    const gaps = current.gaps.map((g, i) => `${i + 1}. ${g}`).join(" ");
    return { desc, speech: `At ${current.bandLabel}, the first items a reviewer opens are: ${gaps}`, result: current, ask: true };
  }
  if (questionOnly && CHANGE.test(speech)) {
    return { desc, speech: `Right now: ${current.bandLabel}. Three things move the class most. One: implanted or long-term indwelling contact is an explicit Class Three trigger. Two: an active treatment device that delivers energy, such as laser, radiofrequency or ablation, usually lands in Class Three. Three: a claim to diagnose or screen, especially with software, raises both the wording risk and the software evidence bar.`, result: current, ask: true };
  }
  if (questionOnly && CONF.test(speech)) {
    return { desc, speech: `This is a rule-based first pass over the NMPA classification catalogue, confidence ${current.confidence}. It does not replace a written classification opinion from NMPA, which is the only binding answer.`, result: current, ask: true };
  }
  // New information: append it (or start a new description if this is the first one).
  desc = (hadResult ? `${desc} ${speech}` : speech).slice(0, 700);
  const result = classify(desc);
  let spoken = sayResult(result);
  if (result.band === "NONE") spoken += " Say the claim, or describe another feature.";
  else if (result.confidence === "low" && result.band !== "III") spoken += " I am not fully sure yet. Add whether it is implanted, delivers energy, or uses diagnostic software.";
  else spoken += " You can ask what to file first, or what would change the class. Say new device to start over.";
  return { desc, speech: spoken, result, ask: true };
}

exports._encode = encode;
exports._decode = decode;
exports._answerFor = answerFor;

exports.handler = function (context, event, callback) {
  const twiml = new Twilio.twiml.VoiceResponse();
  const speech = one(event.SpeechResult || "");
  const prev = decode(event.d || "");
  const base = (context.PUBLIC_BASE_URL || (context.DOMAIN_NAME ? `https://${context.DOMAIN_NAME}` : "")).replace(/\/+$/, "");

  let turn;
  if (!speech) {
    // First hit (or silence): greet and listen.
    if (!prev) {
      const action = `${base}/voice`;
      const gather = twiml.gather({ input: "speech", action, method: "POST", speechTimeout: "auto", timeout: 6, language: "en-US", hints: "medical device, ECG patch, massage gun, implant, software, class one, class two, class three" });
      gather.say({ voice: "Polly.Joanna", language: "en-US" }, "You have reached PreCheck Voice, an NMPA medical device precheck line. Tell me what your device is and what it is for, in one sentence. This is a first pass, not a regulatory opinion.");
    } else {
      const action = `${base}/voice?d=${encode(prev)}`;
      const gather = twiml.gather({ input: "speech", action, method: "POST", speechTimeout: "auto", timeout: 6, language: "en-US" });
      gather.say({ voice: "Polly.Joanna", language: "en-US" }, "I did not catch that. Tell me the device, or ask what to file first.");
    }
    twiml.say({ voice: "Polly.Joanna", language: "en-US" }, "Goodbye.");
    twiml.hangup();
    return callback(null, twiml);
  }

  turn = answerFor(speech, prev);
  const action = `${base}/voice?d=${encode(turn.desc)}`;
  const gather = twiml.gather({ input: "speech", action, method: "POST", speechTimeout: "auto", timeout: 6, language: "en-US", hints: "what do I file first, what would change the class, new device, it is implanted, it uses an algorithm" });
  gather.say({ voice: "Polly.Joanna", language: "en-US" }, turn.speech);
  twiml.say({ voice: "Polly.Joanna", language: "en-US" }, "Goodbye.");
  twiml.hangup();
  return callback(null, twiml);
};
