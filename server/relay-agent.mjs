/*
 * Text-turn logic for the ConversationRelay phone line.
 * Keeps the deterministic classifier reply as the source of truth, with an optional
 * OpenAI-compatible LLM pass that only rewrites the wording.
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { _answerFor: answerFor } = require("../twilio/functions/voice.js");

export const DISCLAIMER = "This is a first pass, not a regulatory opinion.";

export function createRelaySession() {
  let description = "";
  return {
    get description() { return description; },
    respond(text) {
      const turn = answerFor(text, description);
      description = turn.desc || description;
      return turn;
    },
    reset() { description = ""; }
  };
}

export function llmConfigFromEnv(env = process.env) {
  const base = String(env.LLM_BASE_URL || "").replace(/\/+$/, "");
  const key = String(env.LLM_API_KEY || "");
  if (!base || !key) return null;
  return { base, key, model: env.LLM_MODEL || "gpt-4o-mini" };
}

export async function phraseWithLLM(userText, turn, cfg, fetchImpl = fetch) {
  if (!cfg || !cfg.base || !cfg.key || !turn || !turn.speech) return "";
  const result = turn.result || {};
  const system = [
    "You are PreCheck Voice on a live phone call, a careful NMPA medical-device precheck line.",
    "The classifier result and the grounded draft are the only source of truth.",
    "Never change the classification band, catalogue code, category class, confidence, or the statement that this is a first pass and not a regulatory opinion.",
    "Reply in English, in at most 3 short spoken sentences. No markdown, no lists, no URLs.",
  ].join(" ");
  const content = [
    `Caller said: ${userText}`,
    `Classifier result: ${JSON.stringify({ band: result.band, bandLabel: result.bandLabel, category: result.category, confidence: result.confidence, reason: result.reason, gaps: result.gaps })}`,
    `Grounded draft: ${turn.speech}`,
  ].join("\n");
  const res = await fetchImpl(`${cfg.base}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.key}` },
    body: JSON.stringify({
      model: cfg.model,
      messages: [{ role: "system", content: system }, { role: "user", content }],
      temperature: 0.2,
      max_tokens: 200,
    }),
  });
  if (!res.ok) return "";
  const data = await res.json();
  return String(data.choices?.[0]?.message?.content || "").replace(/\s+/g, " ").trim();
}
