// Download the public Lisbon rosters and keep only numbered nurses.
//   node fetch.mjs [instances.zip]
// The source states no licence and its files contain first names. The output
// goes to data/, which Git ignores. Names never reach it.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const URL_ = "https://media.githubusercontent.com/media/toniwickert/thesis/master/download/2017/reroster/instances.zip";
const SHA = "193baed1f0898698135cd9e0df9a48e8fe2c41de0f5acd81edf95e2d0475e22c";
const WARDS = [32, 19];
const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const out = fileURLToPath(new URL("data/", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "roster-"));

try {
  let zip = process.argv[2];
  if (!zip) {
    const reply = await fetch(URL_);
    if (!reply.ok) throw new Error(`Download failed: ${reply.status}`);
    writeFileSync((zip = join(temp, "instances.zip")), Buffer.from(await reply.arrayBuffer()));
  }
  const sha = createHash("sha256").update(readFileSync(zip)).digest("hex");
  if (sha !== SHA) throw new Error(`Unexpected archive ${sha}`);
  execFileSync("unzip", ["-q", "-o", zip, "instances/lisbon_instances/*", "-d", temp]);
  mkdirSync(out, { recursive: true });
  for (const ward of WARDS) convert(ward);
} finally {
  rmSync(temp, { recursive: true, force: true });
}

function convert(ward) {
  const ROOT = `instances/lisbon_instances/${ward}_nurses`;
  const lines = (path) => readFileSync(join(temp, ROOT, path), "utf8").split("\n").map((l) => l.trim().split(/\s+/)).filter((l) => l[0]);
  const pair = (s) => s.match(/\((\d+),(\d+)\)/).slice(1).map(Number);

  const text = lines("data/scenario.txt");
  const block = (key) => {
    const at = text.findIndex((l) => l[0] === key);
    return text.slice(at + 1, at + 1 + Number(text[at].at(-1)));
  };
  if (block("SKILLS").length !== 1) throw new Error("Expected one skill");
  const shifts = block("SHIFT_TYPES").map((l) => l[0]), names = block("NURSES").map((l) => l[0]);
  const at = text.findIndex((l) => l[0].startsWith("FORBIDDEN"));
  const forbidden = text.slice(at + 1, at + 1 + shifts.length).flatMap(([a, n, ...b]) => b.slice(0, Number(n)).map((x) => [shifts.indexOf(a), shifts.indexOf(x)]));
  const contracts = new Map(block("CONTRACTS").map((l) => [l[0], { maxShifts: pair(l[1])[1], maxRun: pair(l[2])[1] }]));
  const history = new Map(lines("data/history.txt").filter((l) => l.length === 7).map((l) => [l[0], l]));
  const need = [0, 1, 2, 3].flatMap((w) => {
    const rows = lines(`data/week${w}.txt`).filter((l) => shifts.includes(l[0]) && l.length === 9);
    return WEEK.map((_, d) => shifts.map((s) => {
      const [min, best] = pair(rows.find((r) => r[0] === s)[2 + d]);
      if (min !== best) throw new Error("Expected one staffing level per shift");
      return min;
    }));
  });

  const folders = execFileSync("ls", [join(temp, ROOT, "instances")], { encoding: "utf8" }).trim().split("\n");
  const cases = folders.map((id) => {
    const roster = names.map(() => Array(28).fill(null)), absent = [];
    for (let w = 0; w < 4; w++) {
      const read = (file) => lines(`instances/${id}/${file}`).filter((l) => l.length === 4 && WEEK.includes(l[1])).map((l) => [names.indexOf(l[0]), 7 * w + WEEK.indexOf(l[1]), shifts.indexOf(l[2])]);
      for (const [n, d, s] of read(`sol-week${w}.txt`)) roster[n][d] = s;
      for (const [n, d] of read(`sol-week${w}_absent.txt`)) absent.push([n, d]);
    }
    const nurses = names.map((name, n) => {
      const [, worked, , last, , run] = history.get(name), contract = contracts.get(text.find((l) => l[0] === name && contracts.has(l[1]))[1]);
      // The published roster is accepted as it stands, so it raises a limit it breaks.
      let length = Number(run), longest = 0;
      for (const s of roster[n]) longest = Math.max(longest, (length = s === null ? 0 : length + 1));
      return {
        maxShifts: Math.max(contract.maxShifts, Number(worked) + roster[n].filter((s) => s !== null).length),
        maxRun: Math.max(contract.maxRun, longest),
        worked: Number(worked), run: Number(run), last: Number(run) ? shifts.indexOf(last) : null,
      };
    });
    return { id, days: 28, shifts, forbidden, need, nurses, roster, absent: absent.sort((a, b) => a[0] - b[0] || a[1] - b[1]) };
  });
  // The only text allowed out is a case ID or a shift name.
  const json = JSON.stringify(cases, (key, value) => {
    if (typeof value === "string" && !(key === "id" ? /^[IV]+\d_(19|32)$/.test(value) : shifts.includes(value))) throw new Error(`Unexpected text under ${key}`);
    return value;
  });
  writeFileSync(join(out, `lisbon${ward}.json`), json + "\n");
  console.log(`${cases.length} cases, ${names.length} numbered nurses`);
}
