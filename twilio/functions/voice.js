/*
 * PreCheck Voice — Twilio Voice webhook for ConversationRelay.
 *
 * Deploy as a Twilio Serverless Function named "voice" (or point a number's
 * "A call comes in" webhook at server/conversation-relay.mjs /twiml).
 * Set RELAY_WS_URL=wss://<host>/ws in the Function environment.
 *
 * Twilio handles speech recognition and TTS inside ConversationRelay; the
 * WebSocket server in server/conversation-relay.mjs runs the classifier and
 * optional LLM phrasing. This function returns only TwiML, with no <Gather>.
 */
function xmlEscape(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

exports.handler = function (context, event, callback) {
  const ws = String((context && context.RELAY_WS_URL) || "").trim();
  if (!/^wss:\/\/[^\s]+$/i.test(ws)) {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="Polly.Joanna">PreCheck Voice is not configured yet. Set the relay WebSocket URL and try again.</Say>
  <Hangup/>
</Response>`;
    return callback(null, xml);
  }
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="Polly.Joanna">Connecting you to PreCheck Voice.</Say>
  <Connect>
    <ConversationRelay url="${xmlEscape(ws)}" voice="Polly.Joanna" language="en-US" interruptible="true" />
  </Connect>
</Response>`;
  return callback(null, xml);
};

exports._xmlEscape = xmlEscape;
