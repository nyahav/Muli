// Runs the real server against a stand-in for WhatsApp. Needs the database and prices.
// One topic: npm run e2e recipes. A few: npm run e2e lists members. Everything: npm run e2e.
// The core always runs first. Add "all" to read every conversation.
import agent from "./e2e/agent.ts";
import core from "./e2e/core.ts";
import deals from "./e2e/deals.ts";
import history from "./e2e/history.ts";
import { run, start } from "./e2e/kit.ts";
import lists from "./e2e/lists.ts";
import members from "./e2e/members.ts";
import menu from "./e2e/menu.ts";
import prices from "./e2e/prices.ts";
import recipes from "./e2e/recipes.ts";
import settings from "./e2e/settings.ts";
import signup from "./e2e/signup.ts";
import site from "./e2e/site.ts";
import suppliers from "./e2e/suppliers.ts";
import week from "./e2e/week.ts";

const TOPICS = { core, menu, prices, recipes, week, suppliers, deals, lists, members, signup, settings, site, agent, history };
const said = process.argv.slice(2), all = said.includes("all"), names = said.filter((x) => x !== "all");
const unknown = names.filter((n) => !(n in TOPICS));
if (unknown.length) { console.log(`No such topic: ${unknown.join(", ")}. There are: ${Object.keys(TOPICS).join(", ")}.`); process.exit(1); }

const stop = await start();
let ok = false;
try {
  const topics = Object.entries(TOPICS).map(([name, topic], place) => ({ name, go: () => run(name, place, topic, all) }));
  ok = await topics[0]!.go(); // alone, because it also measures how fast an answer comes
  if (ok) ok = (await Promise.all(topics.slice(1).filter((t) => !names.length || names.includes(t.name)).map((t) => t.go()))).every(Boolean);
} finally { stop(); }
console.log(ok ? "All passed" : "Something failed");
process.exit(ok ? 0 : 1);
