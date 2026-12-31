# Sundial benchmarks and correctness

The [Live preview](../sdk/README.md) at `42805d4` is the basis for these measurements.
The [mixed edit benchmark](#one-thousand-related-decisions) was added at `3cba076`.
These runs measure verified CPU queries and specific process overheads. A first
uncached taxi preview missed 10 ms at p95. Rendered 60 fps, a full Rust port
and an end-to-end GPU win for Live remain open.

## Reproduce

Run from the repository root with Node 22+, npm, rustc and Python 3. The
checked-in NYC sample is used directly. No solver service is involved.

```sh
cd sdk
npm ci
npm test
npm run bench
npm run bench:native
```

The [test suite](../sdk/test/) includes all 512 three-by-three eligibility
graphs for autocomplete and all 4,096 three-by-four graphs for coverage.
These enumerate eligibility patterns at small dimensions. They do not
exhaust all costs, lock sequences or input sizes. Separate tests cover
signed values, ties, intervals, budgets and rejected operations. Benchmark
drivers contain assertions. A failed assertion invalidates the run.

For comparisons, record the Git revision, device, OS, runtime versions, power
mode, workload seed, sample count and warm-up. Retain raw timings, the
correctness result and the first counterexample. Compare the same input,
precision, output detail and allowed edits. Never divide a batch duration
by its length and report the result as interactive p95 latency.

## Measurement environment

Local measurements on 2026-12-30, Apple M5 Pro arm64, Darwin 25.6.0, Node 26.15.1, TypeScript 5.9.3, rustc 1.97.1 and CPython 3.15.3. These are individual runs on one machine with normal OS caching. Latency varies between runs. They measure the specified models only.

Numbers in separate experiments can come from different runs.

## One thousand related decisions

**Can a dispatcher afford to check a complete plan after every change?** On this
fixture all three methods cleared 10 ms p95. Live had the lowest total time.
Rebuilding the assignment from scratch had the lowest p95 in all five runs.
This workload gives us a regression test and leaves the [M5 target](../PLAN.md) open.

The [trace](../sdk/bench/decisions.mjs) runs as part of `npm run bench`. To
repeat just the HiGHS comparisons after `npm ci` in `sdk/`, run the following.
The last line of each log contains all 3,000 timed samples as JSON.

```sh
npm run build
out=$(mktemp -d)
for run in 1 2 3 4 5; do
  node bench/highs.mjs --samples > "$out/trace-$run.log" || break
done
echo "$out"
```

### Workload and checks

Use the [48-post, 64-worker assignment](../sdk/bench/highs.mjs) with integer costs
from seed 187. Each of 100 sequences locks four assignments, releases all four
and temporarily removes and restores a fifth post's cheapest eligible pairing
among workers free of the first two locks. These edits interleave. The sequence
ends at the original problem and the next one changes the people involved.
Across all 1,000 edits, 914 changed the optimal cost. All revisions were feasible.

Each timer covers applying the edit to the engine, obtaining the complete plan
and independently checking it. The checker reads the original costs, current
locks and withdrawn edge. It checks the pairs and total, then reconstructs
dual prices from the submitted assignment to establish optimality. The
[negative tests](../sdk/test/decisions.test.mjs) include a stale plan, a false
total, duplicate use of a worker, an improving swap and a cheaper path to a spare.
After timing, require equal objectives across methods. Tied plans may differ.

- **Live** keeps the compiled SDK plan for locks and unlocks. Removing or
  restoring eligibility recompiles it and reapplies the surviving locks.
- **Rebuild** solves a fresh SDK assignment on every edit. It encodes all
  active restrictions directly in the cost callback in one pass.
- **HiGHS** keeps one Wasm simplex model alive with presolve off and changes
  one column's bounds per edit. Check integrality before extracting pairs.

### Results

Milliseconds on the M5 Pro above. Each cell is the median of five process
runs. Within a run, use nearest-rank percentiles over 1,000 edits after 50
warm-up edits. Rotate the order of methods after every edit. Total is the
sum of the 1,000 timed calls. The check column is included in those calls.

| Method | Total | p50 | p95 | Max | Check p95 | 800 lock edits p95 | 200 eligibility edits p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Live | 78.01 | 0.0612 | 0.1611 | 0.3131 | 0.0173 | 0.0685 | 0.1775 |
| Rebuild | 92.94 | 0.0904 | 0.1074 | 0.3150 | 0.0170 | 0.1076 | 0.1055 |
| HiGHS Wasm | 311.36 | 0.3605 | 0.4169 | 0.5955 | 0.0176 | 0.4214 | 0.4012 |

The slower eligibility edits erase Live's p95 advantage on lock changes.
The next experiment is to repair the matching and its bound after an edge
changes. Measure against rebuilding with the same checker. To demonstrate
a useful capability, also find a real workload where the best existing
method misses a decision deadline or exceeds an integration budget.

The timers exclude initial setup, trace generation, shared bookkeeping,
cross-method comparison, process and network I/O, rendering and disposal.
This measures one optimum per edit on a dense synthetic assignment. It
cannot establish the cost of enumerating every replacement, responding to
infeasibility or maintaining a multi-day roster. Native and hosted solver
comparisons remain open.

## Language decision

**Test Rust next for a short-lived agent tool. Keep TypeScript as the runnable reference and in-process browser API.** See the [language decision](../DECISIONS.md) and [M4 comparison](../PLAN.md). The native experiment is a cost kernel. The complete, checked SDK and JSON Lines command in this milestone are TypeScript and Node.

[The same standby calculation](../sdk/bench/standby.mjs) prices all 66 possible single absences on the Balanced synthetic roster with at most one additional move. Each layer works back from spare workers. In these fixtures every off-diagonal move has positive extra cost, so a cheapest chain cannot revisit a worker. The diagonal base, six fixed posts and precomputed eligibility matrix are shared. Each implementation returns the cheapest additional cost per absence. All values are checked against each other and the full SDK. This omits eligibility generation, initial assignment, per-candidate plans and verification inside the timer.

| Implementation | Fresh process with pipes, p50 / p95 in ms | Warm calculation, p50 / p95 in µs |
| --- | ---: | ---: |
| [Native Rust](../sdk/bench/standby.rs) | 2.27 / 5.10 | 7.71 / 9.21 |
| Node JavaScript | 27.84 / 38.25 | 12.63 / 13.08 |
| [Plain Python](../sdk/bench/standby.py) | 15.80 / 22.99 | 166.63 / 170.92 |

21 fresh processes per implementation in rotating order. All parse the same integer input and emit a vector. The warm runs use 25 warm-ups and 300 samples per implementation. Rust uses optimized native code and JavaScript uses typed arrays. Python uses lists and loops. This comparison says nothing about native solvers called through Python. Startup dominates this small job. A resident agent that can call the SDK directly has little reason to spawn another process per question.

### Actual agent contract

[Runtime benchmark](../sdk/bench/runtime.mjs), Door/Desk example with two tasks, three workers, one forced secondary move. 20 new processes for each row. Measured from spawn through exit, including JSON and pipe I/O. Validating replies in the driver is excluded. A repeated line recompiles the model, a query batch reuses it. These tiny repeated requests characterize overhead.

| Node process | Answers | Total p50 / p95, ms | Output bytes per answer |
| --- | ---: | ---: | ---: |
| SDK inline | 1 | 25.45 / 29.16 | 285 |
| CLI | 1 | 27.59 / 34.60 | 285 |
| CLI, sequential lines | 200 | 36.86 / 46.74 | 285 |
| CLI, full batch | 200 | 29.32 / 38.89 | 233 |
| CLI, summary batch | 200 | 30.13 / 33.15 | 143 |

Five clean output directories gave median compiler times of 228 ms for JS and declarations from the SDK TypeScript sources and 169 ms for the standalone Rust kernel and harness. They cover different amounts of code. Neither includes dependency installation, a full Cargo workspace build, CLI copying or tests. A fair migration decision needs cold and incremental builds of the same complete feature, native and Wasm artifact sizes, and end-to-end verified plans over the same protocol.

## Interactive queries

[Live workload](../sdk/bench/live.mjs), milliseconds for setup and 100 edits following 20 warm-ups. Allocation changes use fixed-seed random budgets over 16 units per recipient. The CPU reference binary-searches each recipient's sorted ranks. Both methods materialize the entire allocation and independently check bounds, total and best available exchange. The separate cross-method comparison and UI are excluded. Setup is a single observation.

| Workload | Setup | p50 | p95 |
| --- | ---: | ---: | ---: |
| 4,096 recipients, SDK | 12.79 | 0.035 | 0.071 |
| 4,096 recipients, CPU rank search | 8.76 | 0.100 | 0.158 |
| 65,536 recipients, SDK | 207.97 | 1.592 | 2.062 |
| 65,536 recipients, CPU rank search | 153.15 | 1.962 | 2.689 |
| 1,024 intervals, preview + lock + all option scores | 1.26 | 0.070 | 0.097 |

The interval timer excludes unlocking and external spot checks. The larger allocation takes over 200 ms to prepare on this run. Compile it off the UI thread when that pause matters.

[Persistent HiGHS 1.16.1 Wasm](../sdk/bench/highs.mjs) uses simplex with presolve off on two integral LP formulations. Times are ms, p50 / p95 across 15 fresh models and 100 edits after five warm-ups. Both paths extract plans. External checks verify feasibility, integrality and equal objectives. HiGHS module startup, fixture generation, disposal, external checks and rendering are excluded. The general LP interface handles a broader model class.

| Workload | SDK | HiGHS |
| --- | ---: | ---: |
| Allocate 1,024 × 16, fresh | 1.619 / 3.146 | 22.258 / 22.865 |
| Allocate, change budget | 0.017 / 0.035 | 2.221 / 3.325 |
| Assign 48 × 64, fresh | 0.092 / 0.162 | 0.971 / 1.353 |
| Assign, replace one lock | 0.041 / 0.056 | 0.232 / 0.450 |

[Taxi](../sdk/bench/taxi.mjs) uses the repository's 1,024 × 1,152 NYC sample with distances rounded to integer feet and a separate dual check. Nine timed builds and first queries, 900 repeated previews after one warm-up round. Setup p50 / p95 was 86.03 / 97.43 ms. The first uncached preview **missed** the 10 ms target at 12.17 / 15.71 ms. Changing the cab for the same rider reused paths and took 0.027 / 0.059 ms. The Rust LP demo uses continuous costs and different accuracy criteria.

[Absence cover](coverage.md) reports the full per-person alternatives on three synthetic staffing patterns. In the Balanced case, direct cover handled 22/66 absences, one additional change handled 61/66 and two handled 66/66. This is a single snapshot of simultaneous posts and fixed costs.

## Browser and GPU boundary

Run `npm run demo` and open `demo/gpu.html` in a WebGPU browser. The optional [hybrid experiment](../sdk/bench/gpu.mjs) builds the rank index on the CPU, searches in parallel on WebGPU, reads back allocations and verifies on CPU. The CPU methods passed their comparisons. Hardware timings remain open. The native Rust gate found no adapter in the execution sandbox. The browser test is in CI and can be run with `npm run test:browser` where Chrome is available. Simulated DOM interaction checks passed locally with canvas calls stubbed. Neither rendered frame rate nor hardware GPU speed is established by these numbers.

## Original Rust and WebGPU LP solver

Run from the repository root. The final two commands need a working GPU adapter.

```sh
cargo test --workspace
cargo run -p sundial-cli --release -- transport --grid 32
cargo test --release -p sundial-core --test gpu_matching -- --include-ignored --nocapture
```

The [LP record](STATUS.md) covers the M4 Pro transport and taxi runs, the
default 20/32 Netlib tolerance passes and the opt-in movement-weight result
of 30/32. Two of the latter passes still had relative objective errors of
5.8e-2 and 1.2e-2. In the separate six-instance infeasibility test, two
were certified and four reached the iteration limit. Keep limits in the
denominator. Do not equate a tolerance pass with an exact discrete optimum.

Use the [original writeup](writeup.md) for the million-variable experiment.
Those measurements predate Live. The native taxi gate could not be repeated
in the current sandbox because the adapter request failed. The default
workspace suite skips hardware-gated tests.

## Evidence still needed

- Trace an actual browser from input event to presented frame. Include model setup,
  checking, worker messages, paint and any stale or dropped frames.
- Compare a complete Rust request with the Node command over identical fixtures.
  Include one-edit builds, cold starts, resident use, peak memory and artifact size.
- Test a strong native CPU solver and a production GPU solver on equivalent LPs.
  Report device and transfer costs and use the same independent quality criteria.
- Record first-use integrations and held-out disruptions separately from solver
  time. The [plan](../PLAN.md) defines how each claim will be judged.
