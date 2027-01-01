// One fresh agent session with no project instructions, plugins or memory.
// Costs real tokens. Used by first-use/, ward-use/ and host/.
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Run a prompt in `cwd`. Copies plan.mjs aside at `limit` ms, and stops the session at `stop` ms. With `only`, those exact commands are approved, along with edits inside `cwd`. */
export async function session({ cwd, prompt, model, budget, limit, stop, transcript, only }) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("CLAUDE")));
  const args = ["-p", prompt, "--model", model, "--output-format", "stream-json", "--verbose", "--setting-sources", "project", "--strict-mcp-config",
    "--disable-slash-commands", "--no-session-persistence", "--max-budget-usd", String(budget),
    ...(only ? ["--permission-mode", "acceptEdits", "--tools", "Bash", "--allowedTools", ...only.map((c) => `Bash(${c})`)] : ["--permission-mode", "auto", "--tools", "Bash,Read,Write,Edit"])];
  const events = [], start = performance.now(), at = () => Math.round(performance.now() - start);
  const child = spawn("claude", args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
  const script = join(cwd, "plan.mjs"), frozen = join(cwd, "plan-at-limit.mjs");
  const timers = [setTimeout(() => existsSync(script) && copyFileSync(script, frozen), limit), setTimeout(() => child.kill(), stop)];
  let rest = "", stderr = "";
  child.stderr.on("data", (d) => (stderr += d));
  child.stdout.on("data", (d) => {
    const lines = (rest + d).split("\n");
    rest = lines.pop();
    for (const l of lines) if (l.trim()) events.push({ ms: at(), event: JSON.parse(l) });
  });
  const exit = await new Promise((done) => child.on("close", done)), ms = at();
  timers.forEach(clearTimeout);
  writeFileSync(transcript, events.map((e) => JSON.stringify(e)).join("\n") + "\n");
  if (stderr) writeFileSync(transcript.replace(/\.jsonl$/, ".stderr.txt"), stderr);
  const blocks = events.filter((e) => e.event.type === "assistant").flatMap((e) => e.event.message.content.map((c) => ({ ms: e.ms, ...c })));
  const result = events.find((e) => e.event.type === "result")?.event;
  return { ms, exit, script, final: ms <= limit ? script : frozen, blocks, calls: blocks.filter((b) => b.type === "tool_use"), outputTokens: result?.usage?.output_tokens ?? null, costUsd: result?.total_cost_usd ?? null };
}
