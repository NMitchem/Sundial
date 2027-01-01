# Sundial Live

Ask which choices leave a complete plan, how much a change costs, and what else has to move. This local preview ships a zero-runtime-dependency ESM library and a JSON Lines command. The command runs on Node. The [CPU-only Rust preview](https://github.com/NMitchem/Sundial/blob/main/crates/sundial-live/README.md) supports the assignment and cover subset, including portable certificates. Python is used for comparisons.

The [agent guide](https://github.com/NMitchem/Sundial/blob/main/docs/GUIDE.md) covers five executable requests, including a rejected commitment. The [design](https://github.com/NMitchem/Sundial/blob/main/DESIGN.md) explains which claims the engines check.

## Run a request

From the repository root with Node 22+ and npm installed, build once.

```sh
cd sdk
npm ci
npm run demo
node dist/cli.js --example | node dist/cli.js
```

The example has Jo at the door, Alex at the desk and Bea available. If Jo calls out, nobody can cover directly. Moving Bea to the desk frees Alex for the door. The total rises from 190 to 215.

Use `node dist/cli.js --schema` for the request schema. Send one JSON object per line via standard input. This example is executable as written.

```json
{"version":1,"model":{"kind":"assignment","tasks":["Door","Desk"],"slots":["Jo","Alex","Bea"],"costs":[[100,120,null],[null,90,95]]},"queries":[{"op":"solve"},{"op":"cover","task":"Door","maxMoves":0},{"op":"cover","task":"Door","maxMoves":1}]}
```

**Agent contract**

- One reply per line in input order. Use a long-lived process to amortize startup. Batch related queries within one line to preserve locks and compiled state. No state crosses lines. Keep the line for replay.
- The model is data. Names are unique strings within their category. Use safe integers, e.g. cents and minutes. Costs are a task-by-slot matrix. Only `null` forbids a pairing. Unknown fields and operations are errors. The schema describes structure. Domain bounds and cross-field validation run during compilation or querying.
- Check `ok` first. On success, read `results` in query order. A solve or preview can have `status: "infeasible"` and a conflict witness. An empty options or cover list means no supported choices. An infeasible lock or cost edit aborts the line with `INFEASIBLE_LOCK` or `INFEASIBLE_EDIT`, so later queries cannot silently use weaker constraints. Errors include `phase`, a code and, for execution errors, zero-based `queryIndex`. Remaining lines still run. Exit codes are 0 for success, 1 if any line failed, 2 for bad arguments.
- Set `"detail":"summary"` to omit `pairs`, `ids`, `amounts` and `deltaAmounts` in successful replies. This saves output tokens only. Request full detail before applying a plan. A verified result certifies the supplied model. It says nothing about whether an agent captured every real constraint.
- Supply trusted, bounded-size inputs. There is no memory or execution quota. Costs, IDs and model contents can appear in output. All computations are local.

## Use the library

Within `sdk/` after building, the package imports itself. For a separate project, run `npm pack` here and install the resulting tarball with `npm install /path/to/sundial-live-0.1.0-dev.0.tgz`. It includes type declarations and the `sundial-live` executable. No registry publication is required.

```ts
import { assignment, allocation, schedule } from "sundial-live";

const crew = assignment({
  tasks: ["Door", "Desk"],
  slots: ["Jo", "Alex", "Bea"],
  cost: (task, slot) => task === "Door"
    ? { Jo: 100, Alex: 120, Bea: null }[slot]
    : { Jo: null, Alex: 90, Bea: 95 }[slot],
});
const hires = crew.options("Door"); // every option has a full, checked crew
const [swap] = crew.cover("Door", 1);
console.log(swap.extraCost, swap.moves); // 25, Desk moves from Alex to Bea

const farm = allocation([
  { id: "title", gains: [12, 9, 4] },
  { id: "pan", gains: [14, 6, 5] },
]);
console.log(farm.solve(3).amounts); // [2, 1]
console.log(farm.impact(3, 4).deltaValue); // 6

const day = schedule([
  { id: "Dusk", start: 16, end: 18, value: 8 },
  { id: "Moon", start: 18, end: 20, value: 7 },
  { id: "Tide", start: 17, end: 19, value: 10 },
]);
day.lock("Moon");
console.log(day.repair("Tide").release); // ["Moon"]
```

## Which model fits?

| Constructor | Data and objective | Operations |
| --- | --- | --- |
| `assignment` | Fill every task with a distinct eligible slot at minimum cost. Each callback runs once per pair. | `solve()`, `certificate()`, `fork()`, `setCost(task,slot,cost)`, `prices(task)`, `options(task)`, `preview(task,slot)`, `cover(task,maxMoves)`, `lock(task,slot)`, `unlock(task)`, `locks()`, `clear()` |
| `allocation` | Distribute an exact integer budget to maximize total gain. Each recipient has nonincreasing gains and an optional minimum. Negative gains are allowed. | `range` property, `fork()`, `valueAt(budget)`, `minBudget(target)`, `solve(budget)`, `preview(budget)`, `impact(from,to)`, `explain(budget)` |
| `schedule` | Choose nonoverlapping weighted intervals on one resource, maximizing total value. Endpoints may touch. | `solve()`, `options()`, `preview(id)`, `repair(id)`, `lock(id)`, `unlock(id)`, `locks()`, `clear()` |

CLI models use `kind` plus `tasks`, `slots`, `costs` for assignment, `items` for allocation and `activities` for scheduling. Query fields follow the parameter names above. CLI locks are arrays of entries or IDs. Direct library calls throw on invalid inputs. Infeasible locks in the library return a conflict and leave the plan unchanged.

Plans retain compiled state. Results are immutable. Preview, options, repair and cover do not commit changes. Use `setCost` for single-pair edits. Compile a new plan for different dimensions, gains or timestamps. The [offline examples](examples/) connect a slider and selection events to these synchronous APIs. Use a worker when input size makes setup or witness generation too slow for the UI thread.

### Explore an alternative

```ts
const trial = crew.fork();
const changed = trial.setCost("Door", "Jo", null);
if (changed.status === "optimal") {
  const bids = trial.prices("Door"); // exact total and extraCost for each choice
  console.log(trial.preview("Door", bids[0].slot)); // materialize one assignment
}
console.log(crew.solve()); // original costs and commitments
console.log(farm.minBudget(35)); // 3
```

A fork shares immutable data until an edit. A successful assignment edit keeps all locks. A failed one returns the proposed graph's shortage and rolls back. `clear()` releases locks and keeps accepted cost edits. A single edit can rescue an initially impossible plan if it makes the whole graph feasible. To apply several changes that are infeasible individually, construct the revised model directly.

In JSON Lines, `{"op":"fork","name":"trial"}` creates and selects a branch of an assignment or allocation. `{"op":"use","name":"main"}` switches back. Names are unique per line. See [verification and replay](https://github.com/NMitchem/Sundial/blob/main/docs/GUIDE.md#verify-an-answer) for the standalone `sundial-live/verify` import.

### Guarantees and boundaries

- **Assignment** uses a rectangular minimum-cost matching and independently checks integer dual prices, feasibility and equality of objective and bound. A failure identifies a set of tasks with too few eligible slots. The maximum absolute individual cost is `floor(Number.MAX_SAFE_INTEGER / (64 * (tasks.length + 1) ** 2))`. Repeated previews on one task share a shortest-path calculation. A query replaces that task's own lock. `extraCost` can be negative. Listing every complete witness takes space proportional to tasks times returned options. `prices(task)` checks a shared path for each feasible choice and omits the individual witnesses. `certificate()` exports the current assignment with dual prices, or its shortage. It requires full detail in the CLI.
- **Cover** removes the requested task's current worker everywhere for this preview, preserves other locks and caps how many other tasks may move. It starts from the SDK's actual optimal snapshot, including tie choices. Returned options minimize complete cost per replacement, then secondary changes. Apply the returned pairs as a single plan after checking the inputs are still current. A plain lock would leave the absent worker available. See the [worked example](https://github.com/NMitchem/Sundial/blob/main/docs/coverage.md). No arbitrary published roster, multi-day rules or simultaneous absences.
- **Allocation** sorts the optional increments once. Each budget change updates the affected units and checks every recipient's bounds, total value and the absence of a profitable exchange. Equal gains prefer input order. Time per changed result is proportional to recipients plus the budget change. Storage scales with the number of marginal gains. The first `valueAt` or `minBudget` indexes all feasible budgets. Thereafter a value lookup is constant time and finding the smallest budget reaching a target is logarithmic in the number of optional units. It returns `null` if impossible.
- **Scheduling** computes best prefixes and suffixes and checks path bounds. Each feasible unlocked activity gets a total score and opportunity loss. A preview materializes one checked witness using the same tie rule as commit. Repair proposes releasing exactly the overlapping locks. Lock updates rebuild the linear passes on the sorted graph. For schedules and allocations the sum of absolute input values must fit in the safe integer range.

## Check it

`npm test` checks types, runtime contracts, exhaustive comparisons and CLI behavior. `npm run demo` generates offline `demo/index.html` and `demo/gpu.html`. `npm run test:browser` uses installed Chrome or `CHROME_BIN`. `npm run bench` runs the CPU comparisons. `npm run bench:branches` tests branching, large choice sets and budget queries. `node bench/dialogue.mjs` checks five refusals. `npm run bench:native` also requires rustc and Python 3. See the [measurement report](https://github.com/NMitchem/Sundial/blob/main/docs/BENCH.md) and [roadmap](https://github.com/NMitchem/Sundial/blob/main/PLAN.md).
