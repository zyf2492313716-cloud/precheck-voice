import { PrecheckAgent } from "../web/agent.js";

const agent = new PrecheckAgent();
const script = [
  "I have a smart massage gun for sore muscles.",
  "It adds an ECG algorithm that flags atrial fibrillation.",
  "What would change the class?",
  "New device. A wearable single-lead ECG patch worn for 14 days.",
  "It is implanted."
];
for (const line of script) {
  const r = await agent.respond(line);
  console.log(`\n> ${line}\n${r.reply}\n[speech] ${r.speech}`);
  if (!r.result) throw new Error("expected a classification result");
}
console.log("\nAll turns classified.");
