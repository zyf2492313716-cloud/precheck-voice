import { classify } from "./classifier.js";

const DEVICE_START = /^\s*(a|an|the|my|our|we make|we are building|i have|i'm building|i am building|consider|imagine|new device|another device)\b/i;
const FOLLOW_UP = /\b(it is|it's|its|it has|it also|also|actually|and it|it uses|it runs|it can|it measures|it treats|it monitors|it detects|implanted|implant|software|algorithm|\bai\b|diagnos|treat|therapy|monitor|measure|sensor|worn|wearable|inserted|injected|sterile|single use|for home use|for hospital)\b/i;
const QUESTION = /\b(what|which|why|how|does|do|is|are|can|could|would|should)\b/i;
const RESET = /\b(new device|start over|start again|another device|reset|clear)\b|重新开始|新设备|换一个/i;

function hasCJK(s) {
  return (s.match(/[\u4e00-\u9fff]/g) || []).length >= 2;
}

function sentenceCase(s) {
  s = String(s || "").trim().replace(/\s+/g, " ");
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

function oneLine(s) {
  return String(s || "").replace(/\s+/g, " ").trim();
}

function resultSummary(result) {
  if (!result || !result.ok) return "No classification returned.";
  const cat = result.category ? `${result.category.code} ${result.category.name} (Class ${result.category.class || "—"})` : "no catalogue match";
  return `${result.bandLabel}; ${cat}; confidence ${result.confidence}.`;
}

function buildSpoken(result, lang) {
  const zh = lang === "zh";
  if (!result.ok) return zh ? "我需要一句设备描述。请用一句话说：这是什么设备，用来做什么。" : "I need one sentence about the device. What is it, and what is it for?";
  if (result.band === "NONE") {
    return zh
      ? "按这段描述，它不在医疗器械范围里，因为目前只说了保健或放松用途，没有提到疾病。如果它宣称诊断、治疗或监测某种疾病，就可能会被重新分类。你可以补一句它的宣称用途，我再查。"
      : `On this description, it sits outside medical-device scope: ${result.reason} If the labeling claims to diagnose, treat, monitor or prevent a disease, say that claim and I will re-check it.`;
  }
  const enName = result.category && !/[\u4e00-\u9fff]/.test(result.category.name) ? `, ${result.category.name},` : "";
  const classWord = ({ I: "one", II: "two", III: "three" })[result.category?.class] || result.category?.class || "unstated";
  const cat = result.category ? (zh ? `最接近的目录条目是 ${result.category.code}，${result.category.name}，目录归在 ${result.category.class || "未注明"} 类。` : `The closest catalogue entry is code ${result.category.code}${enName} listed as Class ${classWord}.`) : "";
  const first = result.gaps && result.gaps[0] ? (zh ? `审评首先会看：${result.gaps[0]}。` : `The first dossier item a reviewer opens is: ${result.gaps[0]}.`) : "";
  const follow = zh ? "你可以问我，最可能改变分类的因素是什么，或者让我列出申报准备材料。" : `Ask me what would change the class, or what to prepare first.`;
  const enBand = ({ I: "Class one, record filing", II: "Class two, registration", III: "Class three, registration" })[result.band] || result.bandLabel;
  return zh ? `初筛结果是 ${result.bandLabel}。${cat}${first}${follow}` : `First pass: ${enBand}. ${cat} ${first} ${follow}`;
}

export class PrecheckAgent {
  constructor() {
    this.reset();
  }

  reset() {
    this.description = "";
    this.lastResult = null;
    this.turns = [];
  }

  classifyCurrent() {
    const text = this.description.slice(0, 900);
    const result = classify(text);
    this.lastResult = result;
    return result;
  }

  contextualAnswer(text, lang) {
    const zh = lang === "zh";
    const r = this.lastResult;
    if (!r || !r.ok) return buildSpoken(r, lang);
    if (/\b(file|dossier|prepare|next|document|submit|registration|register)\b|申报|材料|准备|提交|注册/i.test(text)) {
      const gaps = r.gaps.map((g, i) => `${i + 1}. ${g}`).join("\n");
      return zh ? `按 ${r.bandLabel} 这一档，审评最先要看的材料是：\n${gaps}\n\n这是基于目录和描述的首轮判断，不是监管意见。` : `At ${r.bandLabel}, the first items a reviewer opens are:\n${gaps}\n\nThis is a first pass, not a regulatory opinion.`;
    }
    if (/\b(change|higher|lower|reclass|upclass|downgrade|risk)\b|改变|升级|降级|分类会变/i.test(text)) {
      const lines = zh
        ? [
            `当前是 ${r.bandLabel}，依据是：${r.reason}`,
            "最容易改变分类的是这三件事：",
            "1. 是否植入或长期留置在体内，这通常是 III 类触发条件。",
            "2. 是否是有源治疗设备，例如激光、射频、超声刀或消融，通常推到 III 类。",
            "3. 是否声称诊断、筛查或辅助诊断，尤其是软件算法，会把 wording 和软件研究要求一起拉高。"
          ]
        : [
            `Right now: ${r.bandLabel}. ${r.reason}`,
            "Three things move the class most:",
            "1. Implanted or long-term indwelling contact is an explicit Class III trigger.",
            "2. An active treatment device that delivers energy, such as laser, RF, ultrasound knife or ablation, usually lands in Class III.",
            "3. A diagnosis, screening or diagnostic-software claim raises both the wording risk and the software evidence bar."
          ];
      return lines.join("\n");
    }
    if (/\b(confiden|sure|reliable|accurate|opinion|binding|lawyer|nmpa)\b|准确|可靠|依据|正式/i.test(text)) {
      return zh
        ? `这是按 NMPA 分类目录做的规则初筛，置信度 ${r.confidence}，来源是 ${r.source}。它不能替代 NMPA 的书面分类界定；正式申报前应以书面分类结果为准。`
        : `This is a rule-based first pass over the NMPA classification catalogue. Confidence is ${r.confidence}; the signal source is ${r.source}. It does not replace a written classification opinion from NMPA, which is the only binding answer.`;
    }
    return "";
  }

  async respond(userText, opts = {}) {
    const lang = hasCJK(userText) ? "zh" : "en";
    let text = oneLine(userText);
    if (!text) {
      const reply = lang === "zh" ? "请告诉我这是什么设备，用来做什么。" : "Tell me what the device is and what it is for.";
      return { reply, speech: reply, result: null, tool: null, llmUsed: false };
    }
    if (RESET.test(text)) {
      this.reset();
      const rest = text.replace(/^(please\s+)?(new device|start over|start again|another device|reset|clear)[\s.,:;!—-]*/i, "").replace(/^(重新开始|新设备|换一个)[\s，。：；—]*/, "").trim();
      if (rest.split(/\s+/).filter(Boolean).length < 3 && (rest.match(/[\u4e00-\u9fff]/g) || []).length < 4) {
        const reply = lang === "zh" ? "好，重新开始。请用一句话描述新的设备。" : "Starting fresh. Describe the new device in one sentence.";
        this.turns.push({ role: "user", text }, { role: "assistant", text: reply });
        return { reply, speech: reply, result: null, tool: null, llmUsed: false };
      }
      text = rest;
    }

    const hadResult = !!this.lastResult;
    let tool = null;
    let reply = "";

    // Decide whether this turn is new information for the classifier or a question about the last result.
    const questionOnly = hadResult && QUESTION.test(text) && !FOLLOW_UP.test(text);
    const contextual = hadResult ? this.contextualAnswer(text, lang) : "";

    if (contextual && questionOnly) {
      reply = contextual;
      this.turns.push({ role: "user", text }, { role: "assistant", text: reply });
      return { reply, speech: oneLine(reply.replace(/\n+/g, " ")).replace(/·/g, ","), result: this.lastResult, tool: null, llmUsed: false };
    }

    // New device resets the description; otherwise append as follow-up detail.
    const looksNewDevice = !this.description || (DEVICE_START.test(text) && !/\b(it|its|this device|the device)\b/i.test(text) && text.split(/\s+/).length >= 5);
    if (looksNewDevice) this.description = text;
    else this.description = `${this.description} ${text}`.slice(0, 900);

    const result = this.classifyCurrent();
    tool = {
      name: "classify_device",
      input: { description: this.description },
      output: { band: result.band, bandLabel: result.bandLabel, category: result.category, confidence: result.confidence, source: result.source }
    };

    const zh = lang === "zh";
    if (!result.ok) {
      reply = zh ? "我没能解析这句描述。可以换一种说法：它是什么、用来做什么、接触身体哪个部位。" : "I could not parse that. Try: what it is, what it does, and where it touches the body.";
    } else if (result.band === "NONE" && hadResult && !FOLLOW_UP.test(text)) {
      reply = buildSpoken(result, lang);
    } else {
      const headline = zh ? `初筛：${result.bandLabel}。` : `First pass: ${result.bandLabel}.`;
      const cat = result.category
        ? (zh ? `最接近的目录条目：${result.category.code} ${result.category.name}，目录类别 Class ${result.category.class || "—"}。` : `Closest catalogue entry: ${result.category.code} ${result.category.name}, listed as Class ${result.category.class || "—"}.`)
        : "";
      const why = result.reason;
      const risk = result.claimRisk || "";
      const gaps = result.gaps.slice(0, 2).map((g, i) => `${i + 1}. ${g}`).join("\n");
      let next = "";
      if (result.confidence === "low" && result.band !== "III") next = zh ? "我还不太确定，可以再补一句：是否植入或长期留置、是否有源治疗、是否含诊断软件或算法。" : "Confidence is still low. Add one detail: is it implanted or indwelling, does it deliver energy, or does it use diagnostic software?";
      else if (result.band === "NONE") next = zh ? "如果它的包装或说明书写了诊断、治疗、监测或预防疾病，补一句宣称，我再查。" : "If its label or website claims to diagnose, treat, monitor or prevent a disease, say that claim and I will re-check.";
      else next = zh ? "可以继续问我：什么会改变分类，或者按这一档先准备哪些材料。" : "You can ask what would change the class, or what to prepare at this band.";
      reply = [
        headline,
        cat,
        why,
        risk,
        zh ? "审评最先看的材料：" : "First items a reviewer opens:",
        gaps,
        result.gaps.length > 2 ? (zh ? `其余 ${result.gaps.length - 2} 项和完整依据见下方 brief。` : `Plus ${result.gaps.length - 2} more items in the brief below.`) : "",
        next
      ].filter(Boolean).join("\n");
    }

    let llmUsed = false;
    if (opts.llm && opts.llm.key) {
      const polished = await this.polishWithLLM(text, result, reply, opts.llm, lang).catch(() => "");
      if (polished) {
        reply = polished;
        llmUsed = true;
      }
    }

    this.turns.push({ role: "user", text }, { role: "assistant", text: reply });
    return { reply, speech: buildSpoken(result, lang), result, tool, llmUsed };
  }

  async polishWithLLM(userText, result, groundedReply, cfg, lang) {
    const base = String(cfg.base || "").replace(/\/+$/, "");
    if (!base) return "";
    const system = `You are PreCheck Voice, a careful NMPA medical-device precheck concierge on a live voice call. The classifier result below is the only source of truth; never change the band, the catalogue code or the confidence. Reply in ${lang === "zh" ? "Mandarin Chinese" : "English"} in at most 4 short spoken sentences, warm and direct. Preserve the disclaimer that this is a first pass, not a regulatory opinion. No markdown, no lists.`;
    const content = `User said: ${userText}\nClassifier result: ${JSON.stringify({ band: result.band, bandLabel: result.bandLabel, category: result.category, confidence: result.confidence, reason: result.reason, claimRisk: result.claimRisk, gaps: result.gaps })}\nGrounded draft: ${groundedReply}`;
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.key}` },
      body: JSON.stringify({
        model: cfg.model || "gpt-4o-mini",
        messages: [{ role: "system", content: system }, { role: "user", content }],
        temperature: 0.2,
        max_tokens: 220
      })
    });
    if (!res.ok) return "";
    const data = await res.json();
    return oneLine(data.choices?.[0]?.message?.content || "");
  }
}

export { resultSummary, buildSpoken };
