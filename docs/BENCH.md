# Sundial benchmarks and correctness

Start with the [December 31 results](#persistent-edits). The mixed trace first
appeared at `3cba076`. Its original measurements and the earlier `42805d4`
experiments remain below for comparison. None of the CPU timings measures
a rendered frame or establishes hardware GPU performance.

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

**Can a dispatcher afford to check a complete plan after every change?**
The [original run](#original-results) exposed a slow path for eligibility edits.
[Replaying the trace](#persistent-edits) after repairing individual rows
changed the result. Every method clears 10 ms on this small synthetic case.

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

- **Live at `3cba076`** recompiles and reapplies surviving locks on eligibility
  changes. Current Live uses `setCost` on the same assignment instead.
- **Rebuild** solves a fresh SDK assignment on every edit. It encodes all
  active restrictions directly in the cost callback in one pass.
- **HiGHS** keeps one Wasm simplex model alive with presolve off and changes
  one column's bounds per edit. Check integrality before extracting pairs.

### Original results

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
The December 31 run below tests repairing the matching and its bound after
an edge changes, using the same checker. To demonstrate
a useful capability, also find a real workload where the best existing
method misses a decision deadline or exceeds an integration budget.

The timers exclude initial setup, trace generation, shared bookkeeping,
cross-method comparison, process and network I/O, rendering and disposal.
This measures one optimum per edit on a dense synthetic assignment. It
cannot establish the cost of enumerating every replacement, responding to
infeasibility or maintaining a multi-day roster. Native and hosted solver
comparisons remain open.

## Persistent edits

December 31, 2026 on the same M5 Pro, Node 26.15.1 and HiGHS 1.16.1 Wasm.
Revision `108cf6e` introduced the incremental edits and these benchmark
drivers. Use the reproduction loop above, then repeat with
`node bench/highs.mjs --large --samples` for 192 × 256. Five fresh processes
per workload. Each cell is the median of the five corresponding run statistics
in milliseconds. As before, all three paths include an independent check of
each answer. The p95 columns cover individual calls.

| Posts × workers | Method | Total | p50 | p95 | Check p95 | Eligibility p95 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 48 × 64 | Live | 35.89 | 0.0351 | 0.0446 | 0.0176 | 0.0438 |
| | Rebuild | 85.66 | 0.0829 | 0.1016 | 0.0170 | 0.1044 |
| | HiGHS Wasm | 314.11 | 0.3609 | 0.4251 | 0.0176 | 0.4042 |
| 192 × 256 | Live | 457.57 | 0.4623 | 0.5273 | 0.2615 | 0.5318 |
| | Rebuild | 1,443.96 | 1.4018 | 1.6570 | 0.2617 | 1.6223 |
| | HiGHS Wasm | 4,282.59 | 3.5788 | 5.5272 | 0.2673 | 5.4057 |

All 15,000 timed plans per workload agreed on optimal cost. Compared with
rebuilding at p95, Live improved by 2.28× on the original trace and 3.14×
on the larger variant. The larger variant uses the same generator. Keep
the M5 gate open until we have an independent workload and a meaningful
deadline the best alternative cannot meet.

### Pricing a menu of 1,152 cabs

Run `node bench/taxi.mjs` in `sdk/` after building. The consumer wants all
prices and one inspected plan. One path uses `prices` and `preview`. The
other constructs a plan for every choice with `options`. Both start from
fresh forks without cached paths. Alternate order, discard one warm-up and
measure nine calls per process. Five processes, median of their nearest-rank
statistics. With nine samples the p95 is the slowest observation in a run.
Check every quoted price against the independent bound outside the timer.
The SDK's internal checks and the fork are timed. Initial construction is
excluded. Only one rider in the checked-in snapshot was measured.

| Query | p50 ms | p95 ms |
| --- | ---: | ---: |
| Prices plus one plan | 3.93 | 4.95 |
| All 1,152 plans | 34.46 | 38.81 |
| Separate uncached single preview | 4.46 | 7.23 |
| Repeated preview on the same rider | 0.026 | 0.036 |

The price menu and the single preview are separate measurement loops with
different warm-up conditions. The original uncached miss is recorded below.
The menu result supports delaying witness construction when an interface
only needs one. It does not establish a frame rate or a speedup over a
competitor offering the same compact operation.

### Branches and budget queries

Run `npm run bench:branches`. One development run of the [driver](../sdk/bench/branches.mjs)
gave the following measurements.

- 1,000 independent single-lock alternatives from a shared 96 × 128 assignment
  took 112.54 ms total and 0.131 ms p95 after 20 warm-ups. Rebuilding took
  311.23 ms total and 0.359 ms p95. Timers include independent verification.
  Creating the initial shared plan took 1.99 ms separately.
- Pricing 10,000 workers for one of 64 tasks and returning one witness took
  1.75 ms p95 over 50 calls after five warm-ups. This simple synthetic case
  has a closed-form oracle. Its check and 7.13 ms setup are excluded.
- With 10,000 recipients and 160,000 increments, construction took 20.69 ms
  and indexing 2.26 ms. A batch of 100,000 value lookups took 6.93 ms.
  The corresponding 100,000 minimum-spend queries took 17.45 ms. The closed-form
  check runs outside these batch timers. Returning all 10,000 checked amounts
  took 0.225 ms p95 over 100 solves. The scalar queries return much less data.

### Native assignment and cover

Follow the [Rust preview instructions](../crates/sundial-live/README.md).
At `5757a8e` the driver matched 512 parsed replies and checked 512 separate
native certificates with the standalone verifier. The 803,232-byte release
binary and the Node tool each solved the full Balanced request with six locks
and all bounded repairs. Fresh median was 2.35 ms Rust versus 29.46 ms Node.
Resident p95 was 0.383 ms Rust versus 0.908 ms Node. This single run used 21
fresh processes and 100 timed resident requests after 10 warm-ups. Timers
include I/O and internal checks. Independent driver checks run separately.
The comparison applies to this shared subset. It excludes the new Node-only
structural edits, branches and budget engine.

**Inside an agent's tool call, 2027-01-01.** We [repeated the full Balanced
request](../sdk/bench/host/README.md) from fresh Claude Code sessions, 18 calls
per command. Median calls took 50 ms with Rust, 98 ms with Node and 55 ms with
a Node process that was already running. A call that did nothing took 48 ms.
Rust saves 2.8% of a step, because the agent then takes 1.6 seconds to reply.
That missed the 10% we'd set for porting more.

## Original language experiment

The original [language decision](../DECISIONS.md) used a cost-only calculation.
The full checked command comparison is above.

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

Run `npm run demo` and open `demo/gpu.html` in a WebGPU browser. The optional [hybrid experiment](../sdk/bench/gpu.mjs) builds the rank index on the CPU, searches in parallel on WebGPU, reads back allocations and verifies on CPU. The browser test is in CI and can be run with `npm run test:browser` where Chrome is available. The native Rust gate found no adapter in the execution sandbox.

**2027-01-01, real Chrome.** The browser suite passes on Chrome 159.0.8154.113, headless, on an Apple M4 Pro with its own GPU (`metal-3`, not a fallback adapter). Seven fresh pages each made 100 measured budget changes per size, and every method agreed on every allocation. Times are in ms, the median of the seven pages. They include dispatch, readback and checks. Chrome rounds to 0.1 ms, and the machine was busy with other work.

| Allocation | Setup | p50 | p95 |
| --- | ---: | ---: | ---: |
| 4,096 recipients, SDK on CPU | 14.1 | <0.1 | 0.1 |
| 4,096 recipients, rank search on CPU | 8.4 | 0.1 | 0.2 |
| 4,096 recipients, rank search on WebGPU | 10.8 | 0.3 | 0.4 |
| 65,536 recipients, SDK on CPU | 261.2 | 1.0 | 1.7 |
| 65,536 recipients, rank search on CPU | 159.0 | 1.8 | 2.0 |
| 65,536 recipients, rank search on WebGPU | 160.9 | 1.8 | 2.0 |

**The GPU doesn't win at either size.** At the larger one it only draws level with the same search on the CPU, and the SDK beats both. Keep the SDK's CPU path. We didn't time the search, readback and checks separately.

### Dragging and hiring

[`drag.mjs`](../sdk/bench/drag.mjs) drags the render farm's budget with real mouse events for 30 seconds, then hires 15 crews of six. It times each edit from the browser's own event time until the checked result is on the page. A result is on time if it's finished before the next refresh and that refresh happens.

| Headless Chrome, 60 refreshes a second | Drag | Hire |
| --- | ---: | ---: |
| Edits | 1,587 | 90 |
| Edit to checked result, p50 / p95 / max | 0.3 / 0.5 / 4.1 ms | 0.9 / 1.0 / 1.8 ms |
| On time | 100% | 98.9% |
| Edits left unanswered | 0 | 0 |
| Long frames | 0 of 1,799 | 1 of 211 |

Five of the 1,592 mouse moves produced no edit. We didn't look into why. The last position matched the page.

**This isn't a display measurement.** Headless Chrome keeps time without a screen. Run `npm run bench:drag -- --show` for a window on a real one, and keep the pointer off it.

**On a real display, 2027-01-01, half done.** We tried twice on the Mac's built-in Liquid Retina XDR, which ran at 120 refreshes a second. That leaves half the time the plan's 60 Hz does. All 90 hires were answered in the first run, with p50 / p95 / max at 0.9 / 2.3 / 5.3 ms, 96.7% on time and 2 long frames of 356. The load average was over 70, from other work. **The drag has no result.** Something let go of the slider after 4 seconds in the first run and about 1 in the second. We suspect the real pointer and haven't confirmed it.

The recorder passed that first drag. It had 212 edits where the headless run had 1,587, and the last position still matched the page because both had stopped. Now it stops with an error when edits dry up. We checked that by letting go of the slider halfway, and by freezing it.

An earlier fault was in the timing. Our first version called everything on time even with every answer 25 ms late, so we slowed the page on purpose to check this one. It then reports 0% on time, and 91% when about one answer in ten is late.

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
- Measure peak memory over sustained branching, plus comparable native and
  Wasm builds if a second integration needs them.
- Test a strong native CPU solver and a production GPU solver on equivalent LPs.
  Report device and transfer costs and use the same independent quality criteria.
- Record first-use integrations and held-out disruptions separately from solver
  time. The [plan](../PLAN.md) defines how each claim will be judged.
