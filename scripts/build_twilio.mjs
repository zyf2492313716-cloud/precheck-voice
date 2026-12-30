import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(root, "web/classifier.js"), "utf8");
const cjs = src
  .replace('import catalog from "./catalog.json" with { type: "json" };', 'const catalog = require("./_catalog.json");')
  .replace(/export function classify\b/g, "function classify")
  .replace(/export function textReply\b/g, "function textReply");
if (cjs.includes("export ")) throw new Error("unconverted export in classifier");
fs.writeFileSync(path.join(root, "twilio/functions/_classifier.js"), `${cjs}\nmodule.exports = { classify, textReply };\n`);
fs.copyFileSync(path.join(root, "web/catalog.json"), path.join(root, "twilio/functions/_catalog.json"));
console.log("Built twilio/functions/_classifier.js and _catalog.json");
