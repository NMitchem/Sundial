# Sundial decision log

These are the choices behind the [plan](PLAN.md) as of 2026-12-30. Keep rejected alternatives and the evidence that would change the decision. Earlier LP decisions live in the [original architecture](docs/design/architecture.md) and [engineering record](docs/STATUS.md).

## 1. Make a related question the unit of work

**Adopted.** Compile a problem, then ask what an edit permits, costs or displaces. Keep the exact input, the resulting plan and enough context to replay the change. [Jev's primitives](https://docs.typesafe.ai/introduction) and [discussion of decomposition](https://typesafe.ai/blog/dont-call-it-a-decision-model) inspired this shape. Sundial's answers depend on explicit constraints and caller-supplied values. A probability about the world would need separate evidence.

**Alternative.** Offer a faster one-shot LP call as the main product. That remains useful for existing users, but a caller would still have to construct and verify each alternative and work out what changed.

**Reopen** if outside integrations mostly submit unrelated models, or a simple fresh solve makes the same interactions equally straightforward.

**Evidence against, 2027-01-01.** In the [first-use test](sdk/bench/first-use/README.md) agents without Sundial wrote correct one-shot planners for all five tasks, faster and for less. That meets the second condition for small problems with one structure. It leaves repeated edits, multi-day rules and proofs untested. The owner has not yet decided whether to reopen.

## 2. Lead with a costly consequence

**Adopted.** Use bounded cover as the first hard comparison. Replacing Jo at the door costs 20 there and 5 at the desk. Direct filtering misses the replacement entirely. In the [Balanced fixture](docs/coverage.md), allowing one other move changed the number of repairable absences from 22 to 61 out of 66. In Tight it reached just 9. Useful comparisons include the cases we cannot fix.

**Alternative.** Build a scheduling product around named conflicts and recommended workers. The [neighbors](NEIGHBORS.md) already cover much of this ground. Synthetic single-wave experiments establish an algorithmic effect. They provide no adoption evidence. Preserve the budget and interval examples as independent tests of generality.

**Reopen** if actual incidents depend on conditions absent from the model, dispatchers reject the changes, or incumbent repair tools already return equivalent costs and explanations at acceptable effort. The first paid use case is unknown.

## 3. Let agents own the integration

**Adopted.** A versioned JSON Lines command, a discoverable schema, a typed in-process API and a worked failure. Amortize startup in a resident process. Batch related questions. Include full witnesses by default, with optional smaller replies for exploration. Model constants are data. No model evaluation from untrusted code in the command.

**Alternatives.** A hosted API adds a round trip and infrastructure to every local experiment. A natural-language-only interface makes omitted constraints hard to detect. A modeling language adds another translation before we understand what the first users repeatedly need.

**Reopen** if the main cost becomes serialization, multiple callers need shared revisions, or the same errors recur despite the guide. Benchmark a binary or Wasm boundary against the same checked answers before changing the protocol.

## 4. Choose languages by workload

**Decided for the next experiment.** Build one complete CPU-only path in Rust. Keep TypeScript as the working browser and Node implementation, the public types and the behavioral reference. Keep Python for research and independent solver comparisons. Keep `wgpu` out of the small native tool.

The [standby benchmark](docs/BENCH.md) measured median fresh processes of 2.27 ms in Rust, 27.84 ms in Node and 15.80 ms in plain Python. Warm calculation took 7.71, 12.63 and 166.63 microseconds respectively. This is only a cost vector. Reusing a Node process already removes much of the cost. The complete Rust and Wasm comparison is outstanding.

| Candidate | Why consider it | What would justify changing course |
| --- | --- | --- |
| TypeScript only | One implementation already works in browser and Node with fast builds. | Keep it if persistent full queries meet the goals and native startup buys little in real agent traces. |
| Rust plus a thin TypeScript boundary | Existing Rust workspace, explicit data layout, checked arithmetic and a plausible native and Wasm path. | Require full protocol parity, a measured end-to-end win and tolerable builds before expanding the port. |
| Python with native libraries | Ready access to mature modeling, numerical and research tools. | Use it for a production path if real integrations already live there and a native solver wins including interchange. The pure loop benchmark cannot decide this. |
| Haskell | Algebraic data types and rewrite rules merit consideration for a future compiler. | Prototype one transformation if expressing and checking rewrites becomes the bottleneck. Measure build, startup, distribution and interoperability first. |
| C++, Zig or a specialized code generator | Direct control over layout, vectorization or a fixed workload. | Require a measured bottleneck and an equal verifier. Measure build times and portability alongside runtime. |

**2027-01-01.** The first row's test has an answer. In [real agent tool calls](sdk/bench/host/README.md), native startup saves 48 ms of a 1.7-second step, or 2.8%. Keep TypeScript as the main implementation and leave the Rust crate at its current subset. **Reopen** for a host that can't run Node, a program already written in Rust, or a loop that calls Sundial thousands of times without a model in between.

There are no comparative Haskell, C++ or Zig measurements here. Avoid maintaining parallel production engines by default. Keep an independent test oracle even after replacing an implementation.

## 5. Specialize explicitly before inferring structure

**Adopted.** Assignment, separable allocation and single-resource scheduling have short, distinct optimality arguments. Preserve them as typed constructors. The existing LP engine handles a different class of problems. Use a general solver as a baseline and potential execution path for broader requirements.

**Alternative.** Lower everything to a continuous LP or a new universal intermediate representation. Arbitrary integer models can have fractional relaxations. A universal format would need a precise translation for every lock, tie and repair.

**Reopen** when outside users repeatedly express the same structure through different rules. Require a reversible mapping, counterexamples and a measured advantage over explicit modeling. See [M7](PLAN.md).

## 6. Hardware earns its place per workload

**Adopted.** Keep the WebGPU solver. Use CPU algorithms for the current interactive SDK. Measure a hybrid that indexes on CPU, queries in parallel on GPU and checks on CPU. Keep cold startup, transfer, warm execution and visible latency separate.

**Alternative.** Mandate GPU execution or rewrite the original solver around CPU benchmarks. The million-variable transport run and a two-post repair have radically different costs. Hardware data for the new hybrid is still missing.

**Reopen** when equivalent verified answers on held-out edits show a crossover large enough to pay for dispatch, readback and loss recovery. Keep a fixed backend if it wins.

## 7. Verification survives every optimization

**Adopted.** Check claims at the returned solution. Test small cases by enumeration with an independent implementation. A failure to find a solution within a budget cannot justify rejecting a choice. Report approximation, feasibility, optimality and completeness separately.

**Precedent.** Movement weighting raised the LP sweep from 20 to 30 tolerance passes out of 32. Two attained objectives still had relative errors above 1%. Keep the setting opt-in under the [August decision](docs/STATUS.md). That experience rules out promoting a backend on status counts alone.

**Reopen** the checking method when an independently testable replacement covers the same claims more cheaply. Preserve the obligation to check them.

## 8. Keep sibling projects optional

**Proposed integration experiment.** A Charpente application could persist a roster revision and conditionally apply the chosen repair. A replay test could inject a competing edit between preview and commit. Retrace could help investigate an unexpected execution on a supported machine. Sundial supplies the mathematical question and independently checkable outcome. A recorded execution alone cannot establish that a cheaper feasible plan was impossible.

**2027-01-01.** The owner asked for this experiment before any real incident called for it. [`examples/roster-host`](examples/roster-host/README.md) is a Charpente app that accepts a roster repair only if it's legal, up to date and honest about its price. Both projects stay independent. The checker had to be ported to Rust, and it confirms legality and price, not that a plan is the cheapest. Retrace played no part.

**Later that day.** The host now checks Sundial's proofs too, so it can say that no legal repair costs less than a given price. That only means something if the host keeps its own list of who has said no. An author who could add to the list could make a dear plan look cheapest.

**Reopen** when a real cross-project incident needs this workflow. Today the package depends on neither sibling. Start with a saved request, answer and revision before building an adapter.

## 9. Keep the price menu separate from the selected plan

**Adopted 2026-12-31.** Offer all feasible costs through `prices` and materialize
one full witness with `preview` on the same revision. Keep `options` for callers
that actually consume every plan. On the [NYC sample](docs/BENCH.md#persistent-edits),
this split put the median of five p95 measurements below 10 ms for 1,152 prices
and one plan. Constructing every witness took longer than a frame.

**Reopen** if outside callers regularly request most witnesses, if a separate
verification pass dominates delivery, or if repeated edits invalidate prices
before selection. A price belongs to the branch and revision that produced it.

## 10. Check portable claims against the caller's inputs

**Adopted 2026-12-31.** The [repair comparison](NEIGHBORS.md#published-roster-repair)
reinforced the need to distinguish a feasible plan, a bound, an explanation
and proof that every alternative was considered. Export a witness and dual
prices for an assignment, or a shortage. A [small standalone checker](sdk/src/verify.ts)
uses integer arithmetic and the caller's model and locks. Keep provenance,
revision identity and authorization in the host.

**Reopen** the format before expanding to repair lists or programs with
additional integer constraints. Require explicit evidence for any omitted
choice. A single assignment certificate cannot establish that broader claim.

## 11. Put a thin layer over a general solver when rules span days

**Proposed 2027-01-01, for the owner to decide.** The [month-long roster test](sdk/bench/roster/README.md)
needed rules the three typed engines can't express. HiGHS Wasm handled them
inside one frame for a typical question, and the only new ideas were keeping
the model alive, pinning tied shifts and a separate checker. Keep the typed
engines for what they already prove. Let Sundial own the question, the reuse
and the evidence, and let an existing solver own the search.

**Evidence against packaging it, same day.** The condition below was met. In the
[repeat for agents](sdk/bench/ward-use/README.md), six of six sessions with
HiGHS alone built a correct month-long planner, as fast and as cheaply as the
six with the layer. Our advice is to keep the layer as a research tool and not
ship it as a way to solve rosters. The checker is the part no session could
take on trust from a solver. Whether anyone needs it is untested.

**Alternative.** Write a specialized roster method. Nothing measured so far
calls for one.

**Reopen** if agents given HiGHS alone build the same thing as easily, if the
solver's download size matters to a real user, or if larger rosters miss a
deadline someone has agreed to.
