// Usage: node test-ai-audience.mjs
// Job AI-AUDIENCE: the AI questions are asked as the audience would ask them (an agent choosing a brokerage, a seller who wants a strong negotiator),
// never as a buyer question the audience does not name. Invented prep in the shape intake writes for a recruiting agent; pure code, no network.
import "./netguard-import.mjs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(process.argv.includes("--scripts") ? process.argv[process.argv.indexOf("--scripts") + 1] : here);
const { aiLines, intakeOf } = await import(pathToFileURL(path.join(dir, "lib-ai-intents.mjs")).href);
const b = { name: "Mara Quill", kind: "real-estate-agent", offer: "a brokerage home and mentor for agents", prep: { company: "Northgate Realty Group", services: ["home buying", "home selling"], audiences: [
  { label: "Second: home sellers in Pine Hollow", sellLabel: "Second: home sellers in Pine Hollow", buy: null, sell: "sell a home" },
  { label: "First: real estate agents choosing a brokerage", ask: "join a real estate brokerage" },
  { label: "a mentor", ask: null },
  { label: "Pine Hollow who want a hard negotiator", ask: null }] } };
const places = ["Pine Hollow", "Cedar Falls", "Oak Ridge", "Elm Bend"].map((c) => ({ full: c + ", CA, United States" }));
const qs = aiLines(intakeOf(b, places), { chatgpt: 8 }).lines.filter((l) => l.engine === "chatgpt" && l.kind === "ai-question").map((l) => l.phrase);
const fails = [];
const t = (name, ok) => { if (!ok) fails.push(name); };
t("an agent-choosing-office question: asked in the first person, names the brokerage choice", qs.some((q) => /^In Pine Hollow, CA, United States, I am a real estate agent and I want to join a real estate brokerage\. Which brokerage would you recommend\?$/.test(q)));
t("a seller question: first person, with the negotiator the audience names", qs.some((q) => /^In Pine Hollow, CA, United States, I want to sell a home with a hard negotiator\. Which real estate agent would you recommend\?$/.test(q)));
t("no question asks which agent to join a brokerage", !qs.some((q) => /which real estate agent would you recommend to join/.test(q)));
t("the cap of 8 keeps the 4 agent questions first and the 4 seller questions next", qs.length === 8 && qs.slice(0, 4).every((q) => /I am a real estate agent/.test(q)) && qs.slice(4).every((q) => /^In .*I want to sell a home/.test(q)));
t("no buyer question", !qs.some((q) => /\bbuy\b/i.test(q)));
console.log(fails.length ? "FAIL " + fails.join(" | ") + "\n" + qs.join("\n") : "ok " + qs.length + " questions");
process.exit(fails.length ? 1 : 0);
