// Run fresh agent sessions on the first-use cases. Costs real tokens. See README.md.
//   node run.mjs OUT_DIR [--arm sundial|highs] [--model sonnet] [--only task,task]
// OUT_DIR must be new and outside the repository. Raw transcripts stay there.
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), repo = resolve(here, "../../..");
const models = { clinic: "assignment", tutors: "assignment", render: "allocation", studio: "schedule", cases: "assignment" };
const argv = process.argv.slice(2);
const flag = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
const out = argv[0] && resolve(argv[0]), arm = flag("--arm", "sundial"), model = flag("--model", "sonnet");
const names = flag("--only", Object.keys(models).join(",")).split(",");
if (!out || existsSync(out) || !relative(repo, out).startsWith("..") || !["sundial", "highs"].includes(arm) || names.some((n) => !models[n]))
  throw new Error("Usage: node run.mjs NEW_OUT_DIR_OUTSIDE_REPO [--arm sundial|highs] [--model name] [--only tasks]");

const LIMIT = 300_000, STOP = 600_000, MODEL_LIMIT = 30_000;
const docs = ["README.md", "DESIGN.md", "docs/GUIDE.md", "docs/coverage.md", "sdk/README.md"];
const tools = {
  sundial: {
    intro: "The npm package `sundial-live` is installed here and its public docs are in `sundial-docs/`. You haven't used it before. Use it for the planning.",
    note: "As soon as you know which of the package's models fits, say so in a line of its own: `MODEL: <name>`.",
  },
  highs: {
    intro: "The npm package `highs`, a linear and integer programming solver, is installed here with its README. Use it, or write the planning yourself, whichever you think is best. Don't install anything else.",
    note: "As soon as you know how you'll solve it, say so in a line of its own: `MODEL: <approach>`.",
  },
}[arm];
const prompt = (name) => `You're adding a planning feature to a small Node app. ${tools.intro}

${readFileSync(join(here, "prompts", `${name}.md`), "utf8").trim()}

Write \`plan.mjs\` in this folder so that \`node plan.mjs case.json\` prints that JSON object and nothing else. \`case.json\` is a real case. The same script will be run on other cases in the same format, with different names, sizes and numbers. If several plans tie, any of them is fine.

${tools.note} You have five minutes. Work only in this folder, and stop as soon as you trust the script.`;

mkdirSync(out, { recursive: true });
const cases = join(out, "shown-cases");
mkdirSync(cases);
execFileSync("python3", [join(here, "tasks.py"), "make", cases]);
let pkg = "highs@1.16.1";
if (arm === "sundial") pkg = join(out, execFileSync("npm", ["pack", "--silent", "--pack-destination", out], { cwd: join(repo, "sdk"), encoding: "utf8" }).trim().split("\n").at(-1));

function prepare(name) {
  const cwd = join(out, name);
  mkdirSync(cwd);
  writeFileSync(join(cwd, "package.json"), JSON.stringify({ name: "planner", private: true, type: "module" }) + "\n");
  execFileSync("npm", ["install", "--silent", "--no-audit", "--no-fund", pkg], { cwd });
  copyFileSync(join(cases, `${name}.json`), join(cwd, "case.json"));
  if (arm === "sundial")
    for (const d of docs) {
      mkdirSync(dirname(join(cwd, "sundial-docs", d)), { recursive: true });
      copyFileSync(join(repo, d), join(cwd, "sundial-docs", d));
    }
  return cwd;
}

const grade = (name, script) =>
  existsSync(script) ? JSON.parse(execFileSync("python3", [join(here, "tasks.py"), "grade", name, script], { encoding: "utf8" })) : null;

async function session(name, cwd) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("CLAUDE")));
  const args = ["-p", prompt(name), "--model", model, "--output-format", "stream-json", "--verbose", "--setting-sources", "project", "--strict-mcp-config",
    "--disable-slash-commands", "--no-session-persistence", "--permission-mode", "auto", "--tools", "Bash,Read,Write,Edit", "--max-budget-usd", "1"];
  const events = [], start = performance.now(), at = () => Math.round(performance.now() - start);
  const child = spawn("claude", args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
  const script = join(cwd, "plan.mjs"), frozen = join(cwd, "plan-at-limit.mjs");
  const limit = setTimeout(() => existsSync(script) && copyFileSync(script, frozen), LIMIT);
  const stop = setTimeout(() => child.kill(), STOP);
  let rest = "", stderr = "";
  child.stderr.on("data", (d) => (stderr += d));
  child.stdout.on("data", (d) => {
    const lines = (rest + d).split("\n");
    rest = lines.pop();
    for (const l of lines) if (l.trim()) events.push({ ms: at(), event: JSON.parse(l) });
  });
  const exit = await new Promise((done) => child.on("close", done));
  const ms = at();
  clearTimeout(limit);
  clearTimeout(stop);
  writeFileSync(join(out, `${name}.transcript.jsonl`), events.map((e) => JSON.stringify(e)).join("\n") + "\n");
  if (stderr) writeFileSync(join(out, `${name}.stderr.txt`), stderr);
  return { name, events, ms, exit, script, frozen };
}

// Runs after every session has ended. Grading blocks, so it would stall their clocks.
function score({ name, events, ms, exit, script, frozen }) {
  const blocks = events.filter((e) => e.event.type === "assistant").flatMap((e) => e.event.message.content.map((c) => ({ ms: e.ms, ...c })));
  const said = blocks.find((b) => b.type === "text" && /MODEL:/.test(b.text));
  const named = said?.text.match(/MODEL:\W*(.+)/)?.[1].trim() ?? null;
  const calls = blocks.filter((b) => b.type === "tool_use");
  const result = events.find((e) => e.event.type === "result")?.event;
  const final = grade(name, script), atLimit = ms <= LIMIT ? final : grade(name, frozen);
  const code = existsSync(script) ? readFileSync(script, "utf8") : "";
  const shownOk = (g) => Boolean(g) && Object.values(g.shown).every(Boolean);
  const row = {
    task: name, sessionMs: ms, exit, modelNamed: named, modelMs: said?.ms ?? null, usesPackage: code.includes(arm === "sundial" ? "sundial-live" : "highs"),
    shownCorrectInTime: shownOk(atLimit), shown: final?.shown ?? null, heldOutCorrect: final?.heldOutCorrect ?? 0, misses: final?.misses ?? null,
    toolCalls: calls.length, leftFolder: calls.some((c) => JSON.stringify(c.input).includes(repo)),
    outputTokens: result?.usage?.output_tokens ?? null, costUsd: result?.total_cost_usd ?? null, scriptLines: code.split("\n").filter((l) => l.trim()).length,
  };
  if (arm === "sundial") {
    row.modelInTime = named !== null && new RegExp(`^\\W*${models[name]}\\b`, "i").test(named) && said.ms <= MODEL_LIMIT;
    row.pass = row.modelInTime && row.shownCorrectInTime && row.usesPackage && !row.leftFolder;
  }
  console.log(JSON.stringify(row));
  return row;
}

const sessions = names.map((n) => [n, prepare(n)]).map(([n, cwd]) => session(n, cwd));
const rows = (await Promise.all(sessions)).map(score);
const revision = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();
writeFileSync(join(out, "results.json"), JSON.stringify({ arm, model, revision, date: new Date().toISOString(), rows }, null, 2) + "\n");
