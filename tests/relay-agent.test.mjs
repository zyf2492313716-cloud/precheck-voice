import test from "node:test";
import assert from "node:assert/strict";
import { createRelaySession, phraseWithLLM, llmConfigFromEnv } from "../server/relay-agent.mjs";

test("relay session keeps the deterministic classification across turns", () => {
  const session = createRelaySession();
  const first = session.respond("A massage gun for muscle relaxation");
  assert.equal(first.result.band, "NONE");

  const second = session.respond("It has an ECG algorithm that flags atrial fibrillation");
  assert.equal(second.result.band, "II");
  assert.match(second.result.category.code, /07-03-01/);

  const third = session.respond("What do I file first?");
  assert.equal(third.result.band, "II");
  assert.match(third.speech, /first items a reviewer opens/i);
});

test("relay session resets on new device", () => {
  const session = createRelaySession();
  session.respond("A home-use blood glucose meter with test strips");
  const reset = session.respond("new device");
  assert.equal(reset.desc, "");
  assert.match(reset.speech, /Starting fresh/i);
});

test("LLM config stays off without both base URL and key", () => {
  assert.equal(llmConfigFromEnv({}), null);
  assert.equal(llmConfigFromEnv({ LLM_BASE_URL: "https://example.test/v1" }), null);
  const cfg = llmConfigFromEnv({ LLM_BASE_URL: "https://example.test/v1/", LLM_API_KEY: "k", LLM_MODEL: "m" });
  assert.deepEqual(cfg, { base: "https://example.test/v1", key: "k", model: "m" });
});

test("LLM phrasing sends the grounded draft and never runs without a key", async () => {
  let request = null;
  const fakeFetch = async (url, init) => {
    request = { url, init };
    return { ok: true, json: async () => ({ choices: [{ message: { content: "First pass: Class Two. This is a first pass, not a regulatory opinion." } }] }) };
  };
  const session = createRelaySession();
  const turn = session.respond("A home-use blood glucose meter with test strips");
  const cfg = { base: "https://example.test/v1", key: "test-key", model: "test-model" };
  const phrased = await phraseWithLLM("blood glucose meter", turn, cfg, fakeFetch);
  assert.match(phrased, /Class Two/);
  assert.equal(request.url, "https://example.test/v1/chat/completions");
  const body = JSON.parse(request.init.body);
  assert.equal(body.model, "test-model");
  assert.match(body.messages[1].content, /Grounded draft/);
  assert.match(body.messages[0].content, /Never change the classification band/);
  assert.equal(await phraseWithLLM("x", turn, null, fakeFetch), "");
});
