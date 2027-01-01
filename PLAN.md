# Sundial plan

**Current milestone · M3, interactive optimization.** [Run the preview](docs/GUIDE.md). Give an outside agent the current package and observe the first unassisted integration.

**Central engineering question · M5.** Can an agent afford to check every consequential edit while it decides? Start with the [1,000-decision benchmark](docs/BENCH.md#one-thousand-related-decisions). Work on M4's native `cover` implementation and M6's counterfactual research in parallel. Neither experiment needs to delay measuring reuse in the current SDK.

The [manifesto](MANIFESTO.md) sets the wager. This file owns scope and exit criteria. [Decisions](DECISIONS.md) records why, [research](RESEARCH.md) describes how to try to disprove it and the [ledger](docs/LEDGER.md) records what happened. Future targets below are proposed tests. Freeze workloads, thresholds and reference versions before collecting results. Keep misses in the record.

## Competitive graduation criterion

> What can an agent build with Sundial that would have been economically or computationally impractical using the best existing alternative?

For each open milestone, name the interaction and its real constraint before testing. Give the strongest applicable alternative the same inputs, output requirements, quality guarantees and opportunity to reuse work. Include a small handwritten solution where it fits. Measure the full cost to the caller, including integration and verification.

Record a working example and the budget each approach needs in the [ledger](docs/LEDGER.md). A milestone graduates when its technical checks pass and the example crosses a meaningful threshold the alternative misses. If both fit, publish the comparison and keep the simpler approach. If the strongest comparison is unavailable, leave the advantage unproven.

| Stage | Capability to demonstrate | Comparison to beat |
| --- | --- | --- |
| M3 | A new agent embeds autocomplete with a complete plan behind every choice in five minutes. | Direct matching or a persistent solver integrated from its public docs. |
| M4 | An agent can check a full repair inside a short-lived tool call on its actual host. | The Node command and a resident SDK wherever the host permits one. |
| M5 | A dispatcher can see a checked plan after every edit, including a lost qualification, within the interaction budget. | Rebuilding, the current SDK and the strongest warm solver on the same trace. |
| M6 | An agent can show the least costly permitted way to restore coverage before a dispatcher must act. | A small bounded search, a persistent integer model and an applicable scheduling product. |
| M7 | An outside agent can handle a new model and a rule change without writing a specialist solver. | Explicit constructors and direct general modeling, charging integration time. |
| M8 | The same application meets its latency and cost budgets across devices and workloads. | The best fixed backend available on each device. |
| M9 | An agent can pay for a missing fact only when learning it improves the decision. | A fixed reserve policy and replanning from a point estimate on held-out incidents. |
| 1.0 | Outside agents can deliver and maintain verified decisions across unseen domains within the evaluator's budget. | The strongest conventional and agent-accessible stacks under matched conditions. |

## M0–M2 · Portable GPU optimization [closed]

| Stage | Demonstration | Evidence and boundary |
| --- | --- | --- |
| M0 | Solve LPs from MPS files with restarted PDHG in WGSL. | CPU f64 reference, independent residual checks and a Netlib sweep. Report iteration limits. |
| M1 | Transport mass between two 32 × 32 grids in a browser without materializing the constraint matrix. | 1,048,576 variables, 9.4 s to the documented 1e-4 tolerance on the recorded M4 Pro. Compare native and browser iterations separately from total time. |
| M2 | Distribute a browser library and check evidence of infeasibility or unboundedness. | Human browser gate passed July 14. Packages published August 8, 2026. Partial certificate coverage and accuracy limits remain. |

See the [LP engineering record](docs/STATUS.md). Keep the taxi demo, movement-weight experiment and open LP work there. New execution paths must preserve those APIs and verification standards.

## M3 · Interactive optimization [in progress]

**Question.** Can one small local library make an interaction cheap enough to build into an application?

- [x] Compile ordinary typed data once. Expose the same operations through a versioned agent command with a schema, replayable examples and explicit failures.
- [x] **Render farm.** Drag a budget shared by 4,608 frames. Check every allocation and the value of the next minute.
- [x] **Crew finder.** Offer only choices with a complete assignment behind them. Explain a rejected choice with a shortage.
- [x] **Film festival.** Price a screening and identify which existing commitments must be released.
- [x] **Dispatch.** Price all 256 bids at full fleet cost, inspect one witness and explore alternate commitments without losing the original.
- [x] **Shift cover.** Price each feasible replacement including displaced workers. Vary the number of other posts allowed to change.
- [x] Compare against exhaustive small instances, a direct CPU method and persistent HiGHS Wasm on matched tasks. Record the [uncached taxi miss](docs/BENCH.md).
- [x] Run the browser suite on real Chrome. Record hardware WebGPU and CPU results for the same allocations, including transfer and checks. Record an unavailable adapter as missing evidence. **Done 2027-01-01.** It passes, and [the GPU doesn't win](docs/BENCH.md#browser-and-gpu-boundary) at either size.
- [ ] Record a continuous drag and the crew selection interaction on a named 60 Hz device. Target p95 below 10 ms from edit through verified result, and at least 95% of updates presented by the next refresh during a 30-second drag. Report dropped inputs and long frames separately. **Partly done 2027-01-01.** Both [pass in headless Chrome](docs/BENCH.md#dragging-and-hiring), with p95 at 1 ms or less. On the Mac's own 120 Hz display the hires pass too. The drag was cut short twice, so it still needs a full run there.
- [ ] Give five fresh agent sessions the package and public docs. At least four should identify the right model within 30 seconds and return a correct changed plan within five minutes. Require an actual change to the example and an independently checked failure case. **Tried 2027-01-01, not met.** Two of five passed the [frozen rule](sdk/bench/first-use/README.md). All five built a correct planner within two minutes. So did all five sessions without Sundial, faster and for less.

**Stop or narrow.** Keep performance claims specific to passing workloads. If a simple library plus a few lines matches the experience, document that recipe. If agents consistently omit a constraint, fix the modeling interface before adding more solvers. Native experiments can run while the browser and first-use checks are open.

## M4 · Native Rust decision engine [stopped at the current subset]

**2026-12-31.** The [native subset](crates/sundial-live/README.md) handles complete cover requests. Cross-runtime checks agreed on 512 lines and the separate verifier accepted 512 native certificates. The [local measurements](docs/BENCH.md#persistent-edits) clear the latency thresholds for one synthetic request. Test a real short-lived host before extending the port. Measure a Wasm binding only if the increased footprint serves a concrete consumer.

**2027-01-01, tested in a real host.** Inside [Claude Code's own tool calls](sdk/bench/host/README.md), Rust answers a full repair request 48 ms sooner than Node. That's 2.8% of a step, and the rule we froze asked for 10%. A Node process that's already running comes within 5 ms of Rust. **Stop porting for speed.** Keep the crate and its agreement checks as they are. Extend it only for someone who can't run Node or whose program is already Rust.

**Depends on** the M3 request format, tested examples and independent assignment fixtures. Start with one complete path from a fresh process to all checked replacement plans.

1. Freeze input validation, units, tie semantics and error behavior in shared black-box cases. Include ties where a different starting plan changes which people can cover.
2. Build a small CPU-only Rust crate and command with no dependency on `wgpu`. Implement the initial assignment, locks, bounded cover, reconstruction and checks. Expose the supported subset explicitly, reject every unsupported operation.
3. Run the same traces through Node and native processes. Measure cold spawn, persistent requests, parsing, peak memory, output size, clean and one-edit builds. Compare identical verified outputs and keep a separate kernel measurement.
4. Evaluate a Wasm binding behind the current TypeScript types only if the native path earns its cost. Compare bundle size, cold initialization and repeated calls including copies.

**Exit.** Zero semantic discrepancies on the frozen suite. Predict at least 2× lower median fresh-process latency than Node for checked cover and no more than 10% p95 regression in resident use. Publish the build tradeoff. If only the small cost kernel wins, keep the reference implementation and stop the migration. A second production implementation needs an identified consumer.

## M5 · Incremental mathematical execution [central experiment]

**Depends on** a checked reference path and reproducible edits. A Rust port is optional. Replay the [mixed assignment trace](docs/BENCH.md#one-thousand-related-decisions). Split ordinary lock changes from edits to eligibility. The SDK now updates a single pairing while preserving locks. On the [December 31 replay](docs/BENCH.md#persistent-edits), the 48 × 64 trace improved by 2.28× over rebuilding at p95. That misses the proposed 3× target. The larger 192 × 256 variant reached 3.14×. Both are development workloads. Next, measure a held-out application trace with the same guarantees, including failed edits and time to the first useful answer.

**Target question.** Who else could be asked, and what would each choice cost, on a published roster that spans several weeks? The [closest baseline](NEIGHBORS.md#published-roster-repair) bounds the cost for every nurse in 214 ms at p95 on 32-nurse Lisbon rosters and 5.6 s on 120-nurse benchmark rosters. It does not return a plan for each. Agree the deadline with someone who runs a roster before measuring. If they are content to wait seconds, this workload does not justify the milestone.

**First test.** The current assignment model cannot express rest rules, consecutive-day limits or total assignments. Encode one Lisbon case with those rules, reproduce the baseline's cheapest repair and its bound for every nurse, then return a checked plan for each feasible choice. If that needs a general solver, compare a thin interface over one before writing a specialized method.

**Done 2027-01-01, M5 stays open.** A [thin layer over HiGHS Wasm](sdk/bench/roster/README.md) reproduced all 68 published Lisbon costs. It returned a checked month-long plan for every nurse in 57 ms at p95 on the held-out 19-nurse ward and 189 ms with 32 nurses. About 98% of those answers also carry a proof. No specialized method was needed. Reuse beat rebuilding by 4.5× and 2.5×, so the 3× exit isn't met on both, and nobody who runs a roster has agreed a deadline. In a [test with fresh agents](sdk/bench/ward-use/README.md), six of six built the same planner from HiGHS alone, as fast as with the layer. Solving the month is not where Sundial can claim an advantage.

Retain prices, paths or another justified summary. Compare against a fresh specialized solve, current previews and a warm general solver. Check each revision against a cold oracle. Track invalidation, memory growth, p95 and worst case.

**Exit.** Predict at least 3× lower p95 than rebuilding the same specialized model and sub-10 ms p95 on a declared workload. Publish the result against the strongest warm alternative. Repeat on a held-out edit stream from an outside application and identify the feature that becomes practical. Drop reuse that loses to rebuilding once verification and invalidation are counted. Any stale answer blocks that optimization.

## M6 · Counterfactual optimization [research alongside M4]

**2026-12-31.** The [small repair oracle](docs/repair.md) compares zero, one and two moves on arbitrary published assignments. Our [refusal replay](sdk/bench/dialogue.mjs) checks five successive refusals and 15 proposed substitutions. Every refusal raises cost or prevents cover. In the [published simulation](NEIGHBORS.md#what-happens-when-someone-says-no), about two thirds of first refusals left the minimum cost unchanged.

**Depends on** a real published roster that may be suboptimal, a cost for each permitted edit and independently checked outcomes. Ask dispatchers which edits they would authorize and when they would leave a post open. Preserve immutable rules. Keep these experiments separate from the current `cover` contract.

**2027-01-01.** The first two questions have a [test on published hospital rosters](sdk/bench/roster/README.md#what-would-have-to-change-fixed-before-the-32-nurse-ward-was-run). It matches enumeration on small cases and a general integer model on two wards, and a checker confirms each claim without a solver. Full repair beat direct replacement on 20 of 32 incidents in the small ward and 1 of 36 in the large one. The refusals were simulated and the rules are the study's. No dispatcher has said which changes they'd authorize, so M6 stays open.

**2027-01-01, later.** The third question has [its own test](sdk/bench/roster/README.md#what-would-make-the-choice-you-prefer-the-best-one-fixed-before-the-32-nurse-ward-was-run) on the same wards, and it passed. All 1,578 answers match a general integer model. When one person's price for one day can move, subtracting two prices we already return is always right, so that needs no operation. When all of one person's prices move together, the obvious shortcut is wrong about a quarter of the time. All three questions now have a tested answer. What's missing is a dispatcher who can say which changes they'd make.

1. **Can we restore coverage?** Find the cheapest permitted qualification, lock release or extra hour that makes the requested outcome feasible. Start with one edit.
2. **Which changes can we decline?** Keep prior refusals in force. For each proposed change, show a checked alternative at the same cost, the minimum extra cost with a plan, a proof that refusal prevents cover, or an unresolved result. Reprice after each refusal. Test two individually free refusals that cost extra together.
3. **What would make the preferred outcome optimal?** Try the [bounded experiment](NEIGHBORS.md#when-does-a-preferred-outcome-win) only for inputs the caller can change. Distinguish an outcome that ties for best from one required in every optimum. Check the smallest edit against enumeration before considering an SDK operation.

**Exit.** Return an executable change, a repaired plan and a bound on the price of the cheapest allowed change. Match exhaustive search on small instances and a general integer model on larger checked ones. Beat direct replacement on at least one independently supplied incident under its actual rules. If the edit costs cannot be defended, show tradeoffs in separate units. If users cannot act on the changes, stop expanding that domain.

## M7 · A mathematical compiler [conditional]

**Depends on** recurring model translations in outside integrations and at least two competing implementations. Demonstrate an apparently general binary model whose constraints reduce to matching. Show the reduction, solve it and map a witness back. Add a cross-cutting rule that invalidates the reduction.

**Exit.** Every accepted transformation passes original-model checks and agrees with a general solver on held-out small problems. Every counterexample falls back or explicitly declines. Compare against both a handwritten model and the general solver, including compilation. Stop at explicit constructors if recognition adds no measured coverage or speed.

## M8 · Adaptive hardware execution [conditional]

**Depends on** equivalent verified implementations and evidence of a crossover. Sweep problem size, sparsity, update size and batch width on multiple devices. Compare scalar CPU, SIMD, GPU and hybrid paths with persistent buffers. Include a strong native solver and a production GPU baseline where the same problem and precision are supported.

**Exit.** On held-out traces, predict total time within 15% of the fastest valid backend in aggregate on each device and a win over the best fixed choice. Charge calibration, transfer, readback and verification. Simulate adapter loss. If a fixed CPU policy wins, ship it. A GPU win on a throughput benchmark alone cannot select the interactive path.

## M9 · Continuous optimization under uncertainty [research]

**Depends on** a verified scenario model, meaningful outcome data and decisions that can wait for information. Decide whether to ask Bea about availability, reserve someone else immediately or wait. Replay arrivals in order. Charge for the question, the delay and the consequences of being wrong.

**Exit.** On held-out cases beat both a fixed reserve policy and replanning at the point estimate on realized total cost, within the same hard constraints. Report uncertainty, tail losses and sensitivity to misspecified probabilities. If the ranking reverses under plausible assumptions, return conditional plans and the break-even threshold. Keep deterministic guarantees separate.

## 1.0 · Trustworthy optimization for autonomous software [the wager]

**Depends on** demonstrated use, stable semantics and independent evaluation. M7–M9 are optional ways to get there. A smaller system can win.

1. An evaluator outside the implementation team selects at least three domains and ten unseen cases per domain. Supply all governing rules, units and goals. Hold back the instances used for scoring, the disruptions and the reference answers.
2. Freeze a public protocol before revealing cases. Match agent versions, prompts, time, hardware, retry budget and access to docs. Compare Sundial with the best applicable conventional stack, including direct algorithms, HiGHS or CP-SAT. Include [AgentSolve](NEIGHBORS.md#agent-access) on supported tasks. Report hosted fees and network time separately from local compute. Randomize order and isolate sessions. Give neither side author assistance.
3. Require each agent to model the problem, produce an initial plan, price alternatives, respond to a disruption and reject a deliberately impossible request. Independently reconstruct the original constraints and objective. Test stale plans, malformed inputs and tampered evidence.
4. Score each case end to end. Count unsupported cases, timeouts and abstentions in the denominator. Report false guarantees separately from failures to answer. Measure first correct integration, verified update latency, objective gap, recovery, tokens, compute and total cost.

**Proposed release gate.** Zero false guarantees. At least 90% of cases completed correctly in each domain. At least the baseline's overall completion rate and quality at the declared tolerances, with a 2× improvement in median time to first correct integration or total compute cost per completed case. Report both metrics and all regressions. Freeze how ties, variance and missing answers are scored before running.

Publish the protocol and results even on a loss. Diagnose a miss and allow one rerun on fresh held-out cases. A second miss reopens the thesis and scope. Keep a smaller useful library if that is what the evidence supports.

## Parallel paths

| Path | First independent deliverable | Dependency or reason to wait |
| --- | --- | --- |
| A · Representation | A corpus of application requests with units, immutable rules and expected errors. | Start from the M3 protocol. Generalize only after two applications need the same translation. |
| B · Algorithms | Cold, warm and bounded-repair traces with a cost breakdown. | A supplies semantics. Publish a rebuild baseline first. |
| C · Verification | Independent enumerator, certificate checker and deliberately corrupt outputs. | Work from A and public contracts without sharing B's implementation. |
| D · Execution | End-to-end Rust and Node comparison, then hardware crossover curves. | C validates output. Hardware selection needs an observed crossover. |
| E · Intelligence | A replay that prices one missing fact and the cost of learning it. | Needs trusted scenario data. Start with explicit conditional answers. |
| F · Adoption | First-use recordings and the first outside incident with a known resolution. | Start now. Own the independent release evaluation separately from the builders. |

Use separate worktrees for overlapping changes. One owner controls the protocol fixtures during an experiment. The reviewer owns independent checks and can reject a speedup. Merge the counterexample and its regression test before attempting the next optimization. Record changes to the plan in the [ledger](docs/LEDGER.md).
