import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const voice = require("../twilio/functions/voice.js");

function runHandler(context) {
  let out = "";
  voice.handler(context, {}, (err, result) => {
    assert.equal(err, null);
    out = result;
  });
  return out;
}

test("voice webhook returns ConversationRelay TwiML and never Gather", () => {
  const xml = runHandler({ RELAY_WS_URL: "wss://precheck.example.test/ws" });
  assert.match(xml, /<Connect>/);
  assert.match(xml, /<ConversationRelay url="wss:\/\/precheck\.example\.test\/ws"/);
  assert.match(xml, /interruptible="true"/);
  assert.doesNotMatch(xml, /<Gather/i);
});

test("voice webhook explains a missing relay URL instead of falling back to Gather", () => {
  const xml = runHandler({});
  assert.match(xml, /not configured yet/);
  assert.match(xml, /<Hangup\/>/);
  assert.doesNotMatch(xml, /<Gather/i);
});
