#!/usr/bin/env node
// A line is a transaction: compile from plain data, run in order, discard.
// No model expressions are evaluated as code. stdout is exclusively JSON.
import { createInterface } from "node:readline";
import { once } from "node:events";
import { allocation, assignment, schedule } from "./index.js";

const text = { type: "string" };
const name = { ...text, minLength: 1 };
const int = { type: "integer", minimum: Number.MIN_SAFE_INTEGER, maximum: Number.MAX_SAFE_INTEGER };
const natural = { ...int, minimum: 0 };
const list = (items) => ({ type: "array", items });
function object(properties, optional = []) {
  return {
    type: "object",
    properties,
    required: Object.keys(properties).filter((k) => !optional.includes(k)),
    additionalProperties: false,
  };
}
const literal = (value) => ({ const: value });
const op = (name, fields = {}) => object({ op: literal(name), ...fields });
const story = (model, ops) =>
  object(
    {
      version: literal(1),
      model: object(model),
      queries: { ...list({ oneOf: ops }), minItems: 1 },
      detail: { enum: ["full", "summary"] },
    },
    ["detail"],
  );
const branches = [op("fork", { name }), op("use", { name })];
const common = [op("solve"), op("clear"), op("locks")];
const schema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  title: "Sundial Live request",
  oneOf: [
    story(
      {
        kind: literal("assignment"),
        tasks: list(text),
        slots: list(text),
        costs: list(list({ oneOf: [int, { type: "null" }] })),
      },
      [
        ...common,
        ...branches,
        op("certificate"),
        op("prices", { task: text }),
        op("setCost", { task: text, slot: text, cost: { oneOf: [int, { type: "null" }] } }),
        op("options", { task: text }),
        op("cover", { task: text, maxMoves: natural }),
        op("lock", { task: text, slot: text }),
        op("preview", { task: text, slot: text }),
        op("unlock", { task: text }),
      ],
    ),
    story(
      {
        kind: literal("allocation"),
        items: list(object({ id: text, gains: list(int), min: natural }, ["min"])),
      },
      [
        ...branches,
        op("valueAt", { budget: natural }),
        op("minBudget", { target: int }),
        op("range"),
        op("solve", { budget: natural }),
        op("preview", { budget: natural }),
        op("impact", { from: natural, to: natural }),
        op("explain", { budget: natural }),
      ],
    ),
    story(
      {
        kind: literal("schedule"),
        activities: list(object({ id: text, start: int, end: int, value: int })),
      },
      [
        ...common,
        op("options"),
        op("lock", { id: text }),
        op("unlock", { id: text }),
        op("preview", { id: text }),
        op("repair", { id: text }),
      ],
    ),
  ],
};
const example = {
  version: 1,
  model: {
    kind: "assignment",
    tasks: ["Door", "Desk"],
    slots: ["Jo", "Alex", "Bea"],
    costs: [
      [100, 120, null],
      [null, 90, 95],
    ],
  },
  queries: [
    { op: "solve" },
    { op: "cover", task: "Door", maxMoves: 0 },
    { op: "cover", task: "Door", maxMoves: 1 },
  ],
};

// Enforce the small schema above with the same field definitions used by
// --schema. Each union is discriminated by model.kind, op, or scalar type.
function validate(rule, value, path) {
  if (rule.oneOf) {
    const selected = rule.oneOf.find((r) =>
      r.properties?.model
        ? r.properties.model.properties.kind.const === value?.model?.kind
        : r.properties?.op
          ? r.properties.op.const === value?.op
          : r.type === (value === null ? "null" : "integer"),
    );
    if (!selected) throw new TypeError(path + " has an unknown model or operation");
    return validate(selected, value, path);
  }
  if (rule.type === "object") {
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new TypeError(path + " must be an object");
    for (const k of rule.required)
      if (!Object.hasOwn(value, k)) throw new TypeError(path + "." + k + " required");
    for (const k of Object.keys(value)) {
      if (!Object.hasOwn(rule.properties, k)) throw new TypeError(path + "." + k + " is unsupported");
      validate(rule.properties[k], value[k], path + "." + k);
    }
    return;
  }
  if (rule.type === "array") {
    if (!Array.isArray(value) || value.length < (rule.minItems ?? 0))
      throw new TypeError(path + " must be an array with at least " + (rule.minItems ?? 0) + " items");
    for (let i = 0; i < value.length; i++) validate(rule.items, value[i], path + "[" + i + "]");
    return;
  }
  if (
    rule.type === "integer" &&
    (!Number.isSafeInteger(value) || value < rule.minimum || value > rule.maximum)
  )
    throw new RangeError(path + " expects a safe integer in range");
  if (
    (rule.type === "string" && (typeof value !== "string" || value.length < (rule.minLength ?? 0))) ||
    (rule.type === "null" && value !== null) ||
    (rule.enum && !rule.enum.includes(value)) ||
    ("const" in rule && value !== rule.const)
  )
    throw new TypeError(path + " has an invalid value");
}

function compile(m) {
  if (m.kind === "allocation") return allocation(m.items);
  if (m.kind === "schedule") return schedule(m.activities);
  if (m.costs.length !== m.tasks.length || m.costs.some((r) => r.length !== m.slots.length))
    throw new RangeError("Expected one cost row per task and one entry per slot");
  const rows = new Map(m.tasks.map((t, i) => [t, i])),
    cols = new Map(m.slots.map((s, i) => [s, i]));
  return assignment({ tasks: m.tasks, slots: m.slots, cost: (t, s) => m.costs[rows.get(t)][cols.get(s)] });
}

function query(p, q) {
  switch (q.op) {
    case "range":
      return p.range;
    case "solve":
      return p.solve(q.budget);
    case "impact":
      return p.impact(q.from, q.to);
    case "explain":
      return p.explain(q.budget);
    case "options":
      return p.options(q.task);
    case "certificate":
      return p.certificate();
    case "prices":
      return p.prices(q.task);
    case "setCost":
      return p.setCost(q.task, q.slot, q.cost);
    case "valueAt":
      return p.valueAt(q.budget);
    case "minBudget":
      return p.minBudget(q.target);
    case "cover":
      return p.cover(q.task, q.maxMoves);
    case "repair":
      return p.repair(q.id);
    case "lock":
      return p.lock(q.id ?? q.task, q.slot);
    case "unlock":
      return p.unlock(q.id ?? q.task);
    case "preview":
      return p.preview(q.id ?? q.task ?? q.budget, q.slot);
    case "locks":
      return [...p.locks()];
    case "clear":
      return p.clear();
    default:
      throw new TypeError("Unknown operation");
  }
}

function answer(line) {
  let phase = "parse",
    queryIndex;
  try {
    const req = JSON.parse(line);
    phase = "validate";
    validate(schema, req, "request");
    phase = "compile";
    let plan = compile(req.model);
    const plans = new Map([["main", plan]]);
    phase = "query";
    const results = [];
    for (const [i, q] of req.queries.entries()) {
      queryIndex = i;
      if (q.op === "fork" || q.op === "use") {
        if (q.op === "fork") {
          if (plans.has(q.name)) throw new TypeError("Branch already exists");
          plans.set(q.name, plan.fork());
        }
        if (!plans.has(q.name)) throw new TypeError("Unknown branch");
        plan = plans.get(q.name);
        results.push({ branch: q.name });
        continue;
      }
      if (q.op === "certificate" && req.detail === "summary") {
        throw new TypeError("Certificates require full detail");
      }
      const result = query(plan, q);
      // A failed constraint cannot silently let later queries run against
      // a weaker plan. Return its certificate and the stopped query index.
      if ((q.op === "lock" || q.op === "setCost") && result.status === "infeasible") {
        return {
          version: 1,
          ok: false,
          error: { phase, queryIndex: i, code: q.op === "lock" ? "INFEASIBLE_LOCK" : "INFEASIBLE_EDIT", ...result },
        };
      }
      results.push(result);
    }
    return { version: 1, ok: true, detail: req.detail ?? "full", results };
  } catch (e) {
    const code =
      phase === "parse"
        ? "INVALID_JSON"
        : e instanceof TypeError || e instanceof RangeError
          ? "INVALID_REQUEST"
          : "SOLVE_FAILED";
    return { version: 1, ok: false, error: { phase, queryIndex, code, message: e.message } };
  }
}

const args = process.argv.slice(2);
if (args.length === 1 && ["--schema", "--example"].includes(args[0])) {
  console.log(JSON.stringify(args[0] === "--schema" ? schema : example));
} else if (args.length) {
  console.error("Usage: sundial-live [--schema | --example]  (default: JSON Lines on stdin)");
  process.exitCode = 2;
} else {
  const omit = new Set(["pairs", "amounts", "deltaAmounts", "ids"]);
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    const result = answer(line);
    if (!result.ok) process.exitCode = 1;
    const json = JSON.stringify(
      result,
      result.detail === "summary" ? (k, v) => (omit.has(k) ? undefined : v) : undefined,
    );
    if (!process.stdout.write(json + "\n")) await once(process.stdout, "drain");
  }
}
