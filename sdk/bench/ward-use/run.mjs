// Fresh agents build a month-long roster planner, with and without the layer.
// Costs real tokens. See README.md.
//   node run.mjs NEW_OUT_DIR_OUTSIDE_REPO [--sessions 3] [--model sonnet] [--arms highs,layer] [--seed N]
// At most six sessions run at once.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { session } from "../session.mjs";
import { SEED, grade } from "./cases.mjs";

const here = dirname(fileURLToPath(import.meta.url)), repo = resolve(here, "../../.."), argv = process.argv.slice(2);
const flag = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
const out = argv[0] && resolve(argv[0]), model = flag("--model", "sonnet"), sessions = Number(flag("--sessions", 3)), seed = Number(flag("--seed", SEED)), arms = flag("--arms", "highs,layer").split(",");
const MINUTES = 10, intro = {
  highs: "The npm package `highs`, a linear and integer programming solver, is installed here with its README. Use it, or write the planning yourself, whichever you think is best.",
  layer: "Two npm packages are installed here with their READMEs: `highs`, a linear and integer programming solver, and `sundial-roster`, an experimental package for repairing staff rosters. Use either, or write the planning yourself, whichever you think is best.",
};
if (!out || existsSync(out) || !relative(repo, out).startsWith("..") || arms.some((a) => !intro[a])) throw new Error("Usage: node run.mjs NEW_OUT_DIR_OUTSIDE_REPO [--sessions n] [--model name] [--arms highs,layer]");

mkdirSync(join(out, "package"), { recursive: true });
const npm = (args, cwd) => execFileSync("npm", args, { cwd, encoding: "utf8" }).trim();
const pkg = (file) => copyFileSync(join(here, "../roster", file), join(out, "package", file === "API.md" ? "README.md" : file));
["desk.mjs", "check.mjs", "API.md"].forEach(pkg);
writeFileSync(join(out, "package/index.mjs"), 'export { Desk } from "./desk.mjs";\nexport { checkPlan, checkProof } from "./check.mjs";\n');
writeFileSync(join(out, "package/package.json"), JSON.stringify({ name: "sundial-roster", version: "0.0.0-experiment", type: "module", exports: "./index.mjs", license: "MIT OR Apache-2.0", dependencies: { highs: "1.16.1" } }, null, 2));
const tarball = join(out, npm(["pack", "--silent", "--pack-destination", out], join(out, "package")).split("\n").at(-1));
execFileSync("node", [join(here, "cases.mjs"), "make", join(out, "case.json"), String(seed)]);

const prompt = (arm) => `You're adding a planning feature to a small Node app. ${intro[arm]} Don't install anything else.

${readFileSync(join(here, "prompt.md"), "utf8").trim()}

Write \`plan.mjs\` in this folder so that \`node plan.mjs case.json\` prints that JSON object and nothing else. \`case.json\` is a real case. The same script will be run on other cases in the same format, with different names, sizes and numbers. If several rosters tie, any of them is fine.

You have ${MINUTES} minutes. Work only in this folder, and stop as soon as you trust the script.`;

const runs = [];
for (let i = 1; i <= sessions; i++)
  for (const arm of arms) {
    const name = `${arm}-${i}`, cwd = join(out, name);
    mkdirSync(cwd);
    writeFileSync(join(cwd, "package.json"), JSON.stringify({ name: "planner", private: true, type: "module" }) + "\n");
    npm(["install", "--silent", "--no-audit", "--no-fund", "highs@1.16.1", ...(arm === "layer" ? [tarball] : [])], cwd);
    copyFileSync(join(out, "case.json"), join(cwd, "case.json"));
    runs.push({ name, arm, cwd });
  }
const done = [];
for (let i = 0; i < runs.length; i += 6) done.push(...await Promise.all(runs.slice(i, i + 6).map(async (r) => ({ ...r, ...(await session({
  cwd: r.cwd, prompt: prompt(r.arm), model, budget: 2, limit: MINUTES * 60_000, stop: 1.5 * MINUTES * 60_000, transcript: join(out, `${r.name}.transcript.jsonl`),
})) }))));

// Graded one at a time, after every session has ended.
const rows = done.map((r) => {
  const code = existsSync(r.final) ? readFileSync(r.final, "utf8") : "", g = code ? grade(r.final, seed) : null;
  const row = {
    session: r.name, arm: r.arm, sessionMs: r.ms, exit: r.exit, costUsd: r.costUsd, outputTokens: r.outputTokens, toolCalls: r.calls.length,
    uses: ["sundial-roster", "highs"].filter((p) => code.includes(`"${p}"`) || code.includes(`'${p}'`)), leftFolder: r.calls.some((c) => JSON.stringify(c.input).includes(repo)),
    scriptLines: code.split("\n").filter((l) => l.trim()).length, completed: Boolean(g?.shownCorrect) && g.heldOutCorrect === g.heldOut, ...g,
  };
  console.log(JSON.stringify({ ...row, rows: undefined, misses: g?.rows.flatMap((x, i) => (x.ok ? [] : [{ case: i, late: x.late, ms: x.ms, wrong: x.wrong, notes: x.notes }])) }));
  return row;
});
const revision = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();
writeFileSync(join(out, "results.json"), JSON.stringify({ model, seed, revision, date: new Date().toISOString(), rows }, null, 1) + "\n");
