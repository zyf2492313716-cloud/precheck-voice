import { PrecheckAgent } from "./agent.js";

const $ = (s) => document.querySelector(s);
const transcript = $("#transcript");
const brief = $("#brief");
const nowBand = $("#nowBand");
const nowSub = $("#nowSub");
const live = $("#live");
const statusText = $("#statusText");
const mic = $("#mic");
const micLabel = $("#micLabel");
const traceBody = $("#traceBody");
const latency = $("#latency");
const engineBadge = $("#engineBadge");
const speakToggle = $("#speakToggle");
const callTimer = $("#callTimer");
const settings = $("#settings");

const agent = new PrecheckAgent();
let state = "idle"; // idle | listening | thinking
let startedAt = 0;
let timerId = 0;
let rec = null;
let finalUtterance = "";
let llmConfig = readLlm();

function readLlm() {
  try {
    const raw = JSON.parse(localStorage.getItem("pcv_llm") || "{}");
    return { base: raw.base || "", model: raw.model || "", key: raw.key || "" };
  } catch {
    return { base: "", model: "", key: "" };
  }
}

function applyEngineBadge() {
  if (llmConfig.key && llmConfig.base) engineBadge.textContent = `Model phrasing · ${llmConfig.model || "default model"}`;
  else engineBadge.textContent = "Grounded rule engine · no model key needed";
}
applyEngineBadge();

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function startTimer() {
  if (timerId) return;
  startedAt = Date.now();
  timerId = setInterval(() => {
    const s = Math.floor((Date.now() - startedAt) / 1000);
    callTimer.textContent = `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  }, 1000);
}

function setState(next) {
  state = next;
  document.body.classList.toggle("listening", next === "listening");
  document.body.classList.toggle("thinking", next === "thinking");
  micLabel.textContent = next === "listening" ? "Listening… tap to stop" : next === "thinking" ? "Thinking…" : "Tap to talk";
  if (next === "listening") { statusText.textContent = "Listening · speak one sentence"; live.textContent = "Listening…"; }
  else if (next === "thinking") { statusText.textContent = "Classifying against the NMPA catalogue…"; }
  else { statusText.textContent = "Ready · English or 中文"; }
  mic.disabled = next === "thinking";
  $("#sendBtn").disabled = next === "thinking";
}

function scrollDown() {
  transcript.scrollTop = transcript.scrollHeight;
}

function addBubble(role, text, who) {
  const el = document.createElement("div");
  el.className = `bubble ${role}`;
  if (who) {
    const w = document.createElement("span");
    w.className = "who";
    w.textContent = who;
    el.appendChild(w);
  }
  const p = document.createElement("p");
  p.textContent = text;
  el.appendChild(p);
  transcript.appendChild(el);
  scrollDown();
  return el;
}

function renderBrief(result) {
  if (!result || !result.ok) return;
  brief.classList.remove("empty");
  const band = result.band;
  const bandText = band === "NONE" ? "Outside device scope" : `Class ${band}`;
  const bandNote = band === "NONE" ? "on this description" : band === "I" ? "record filing" : "registration";
  const chipClass = result.confidence === "high" ? "med" : result.confidence === "medium" ? "med" : "low";
  const cat = result.category ? `<strong>${esc(result.category.code)}</strong> · ${esc(result.category.name)}` : "<strong>None</strong> · no catalogue match on this wording";
  const gaps = result.gaps.map((g) => `<li>${esc(g)}</li>`).join("");
  brief.innerHTML = `
    <span class="eyebrow">THE BRIEF · FIRST PASS</span>
    <div class="brief-grid">
      <div>
        <div class="brief-band" style="color:${band === "NONE" ? "var(--amber)" : "var(--cream)"}">${esc(bandText)}<small>${esc(bandNote)}</small></div>
      </div>
      <div>
        <div class="brief-label">Catalogue entry</div>
        <div class="brief-val">${cat}</div>
      </div>
      <div>
        <div class="brief-label">Confidence</div>
        <div class="brief-val"><strong>${esc(result.confidence)}</strong><span class="band-chip ${chipClass}">${esc(result.source)}</span></div>
      </div>
      <div class="brief-why">${esc(result.reason)}</div>
      ${result.claimRisk ? `<div class="claim-warn">${esc(result.claimRisk)}</div>` : ""}
      <div style="grid-column:1/-1"><div class="brief-label">First items a reviewer opens</div></div>
      <ul class="brief-gaps">${gaps}</ul>
    </div>`;
  nowBand.className = `now-band set ${band === "NONE" ? "none" : ""}`;
  nowBand.textContent = band === "NONE" ? "Outside scope" : `Class ${band} · ${bandNote}`;
  nowSub.textContent = result.category ? `${result.category.code} ${result.category.name} · confidence ${result.confidence}` : `No catalogue match · confidence ${result.confidence}`;
}

function renderTrace(tool, ms) {
  if (!tool) { traceBody.textContent = "No classifier call this turn — answered from the last brief."; return; }
  const d = tool.input.description.length > 110 ? `${tool.input.description.slice(0, 110)}…` : tool.input.description;
  traceBody.textContent = `classify_device({"description": "${d}"})\n→ ${tool.output.bandLabel} · ${tool.output.category ? `${tool.output.category.code} · ` : ""}confidence ${tool.output.confidence}\n→ signal: ${tool.output.source}`;
  latency.textContent = `${ms} ms`;
}

function speak(text, lang) {
  if (!speakToggle.checked || !("speechSynthesis" in window) || !text) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === "zh" ? "zh-CN" : "en-US";
    u.rate = 1.04;
    u.pitch = 1;
    const voices = window.speechSynthesis.getVoices();
    const pick = voices.find((v) => v.lang === u.lang && /Samantha|Ava|Serena|Google|Microsoft|Tingting/i.test(v.name)) || voices.find((v) => v.lang === u.lang);
    if (pick) u.voice = pick;
    window.speechSynthesis.speak(u);
  } catch { /* speech is a bonus; typing still works */ }
}

async function submit(text, source = "type") {
  const clean = String(text || "").trim();
  if (!clean || state === "thinking") return;
  startTimer();
  if (rec && state === "listening") { try { rec.abort(); } catch {} }
  setState("thinking");
  addBubble("user", clean);
  live.textContent = clean;
  const lang = (clean.match(/[\u4e00-\u9fff]/g) || []).length >= 2 ? "zh" : "en";
  const t0 = performance.now();
  const out = await agent.respond(clean, { llm: llmConfig });
  const elapsed = Math.round(performance.now() - t0);
  // keep a short beat so the state change feels like a real turn, not a flicker
  if (elapsed < 260) await new Promise((r) => setTimeout(r, 260 - elapsed));
  addBubble("agent", out.reply, "PreCheck Voice");
  if (out.result) renderBrief(out.result);
  renderTrace(out.tool, Math.max(elapsed, 260));
  live.textContent = out.tool ? `Heard: ${clean}` : clean;
  setState("idle");
  live.textContent = "Tap the mic and describe another device, or ask about this one.";
  speak(out.speech || out.reply, lang);
  if (source === "type") $("#type").value = "";
  live.textContent = out.reply.split("\n")[0];
}

/* ---------- speech recognition ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
if (SR) {
  rec = new SR();
  rec.lang = "en-US";
  rec.continuous = false;
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  rec.onstart = () => setState("listening");
  rec.onresult = (e) => {
    let interim = "";
    finalUtterance = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript;
      if (e.results[i].isFinal) finalUtterance += t;
      else interim += t;
    }
    live.textContent = interim || finalUtterance;
  };
  rec.onerror = (e) => {
    if (e.error === "not-allowed" || e.error === "service-not-allowed") {
      live.textContent = "Microphone access is blocked here. You can type the same sentence below.";
      setState("idle");
    } else if (e.error === "no-speech") {
      live.textContent = "I didn't catch that. Tap the mic and try again, or type below.";
      setState("idle");
    }
  };
  rec.onend = () => {
    if (state === "listening") setState("idle");
    if (finalUtterance.trim()) {
      const t = finalUtterance.trim();
      finalUtterance = "";
      submit(t, "voice");
    }
  };
} else {
  micLabel.textContent = "Type below";
  statusText.textContent = "Voice input needs Chrome or Edge — typing works everywhere";
}

mic.addEventListener("click", () => {
  if (!rec) { $("#type").focus(); return; }
  if (state === "thinking") return;
  if (state === "listening") { rec.stop(); return; }
  finalUtterance = "";
  window.speechSynthesis?.cancel();
  try { rec.lang = "en-US"; rec.start(); } catch { setState("idle"); }
});

/* ---------- text, chips, reset ---------- */
$("#form").addEventListener("submit", (e) => {
  e.preventDefault();
  const v = $("#type").value.trim();
  if (v) submit(v, "type");
});

const chips = $("#chips");
chips.addEventListener("click", (e) => {
  const btn = e.target.closest(".chip");
  if (!btn) return;
  window.speechSynthesis?.cancel();
  submit(btn.dataset.say, "chip");
});

$("#newCall").addEventListener("click", () => {
  window.speechSynthesis?.cancel();
  if (rec && state === "listening") { try { rec.abort(); } catch {} }
  agent.reset();
  transcript.innerHTML = `<div class="bubble agent opening"><span class="who">PreCheck Voice</span><p>You've reached the NMPA precheck line. Tell me what the device is and what it's for — one sentence is enough.</p></div>`;
  brief.className = "brief empty";
  brief.innerHTML = `<div class="brief-empty"><span class="eyebrow">THE BRIEF</span><p>Band, catalogue entry, confidence and the first dossier items will be pinned here after the first classification.</p></div>`;
  nowBand.className = "now-band";
  nowBand.textContent = "No device yet";
  nowSub.textContent = "The brief appears here as soon as the agent classifies.";
  traceBody.textContent = "classify_device  ·  waiting for a description…";
  latency.textContent = "— ms";
  live.textContent = "Tap the mic and describe a device in one sentence.";
  clearInterval(timerId); timerId = 0; callTimer.textContent = "00:00";
  setState("idle");
  $("#type").value = "";
});

/* ---------- optional model settings ---------- */
const settingsBtn = $("#settingsBtn");
settingsBtn.addEventListener("click", () => {
  $("#s-base").value = llmConfig.base || "";
  $("#s-model").value = llmConfig.model || "";
  $("#s-key").value = llmConfig.key || "";
  settings.showModal();
});
$("#saveSettings").addEventListener("click", (e) => {
  e.preventDefault();
  llmConfig = { base: $("#s-base").value.trim().replace(/\/+$/, ""), model: $("#s-model").value.trim(), key: $("#s-key").value.trim() };
  try { localStorage.setItem("pcv_llm", JSON.stringify(llmConfig)); } catch {}
  applyEngineBadge();
  settings.close();
});

// Expose a tiny hook for the Devpost demo harness and curious judges.
window.precheckVoice = { agent, submit, reset: () => $("#newCall").click(), get state() { return state; } };
