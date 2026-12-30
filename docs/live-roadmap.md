# Sundial Live

Working milestone for the local TypeScript SDK. The existing Rust and WebGPU LP APIs retain their contracts.

## Acceptance criteria

- [x] A new developer can use ordinary objects and one import from a locally packed module.
- [x] A single budget edit updates thousands of linked allocations with a checkable result.
- [x] Every autocomplete suggestion leaves a complete assignment possible. A blocked choice has an explanation.
- [x] A third domain shows the cost of a proposed change and can repair conflicting locks.
- [x] Independent checks, CPU baseline comparisons, agent process measurements and a runnable WebGPU comparison accompany the examples. [Results and limitations](live-measurements.md).
- [ ] Confirm hardware WebGPU timings, rendered frame rate and first-use completion times.

## Decision log

**2026-12-30 · Separate typed questions.** TypeSafe's [primitives](https://docs.typesafe.ai/introduction) and [decomposition guide](https://typesafe.ai/blog/dont-call-it-a-decision-model) illustrate composing small queries over shared state. Here the developer supplies an objective and explicit constraints. Return checked plans and costs in domain units. Probability estimates would require a statistical model.

**2026-12-30 · Three specialized engines.** A single formulation would make the smallest tasks pay for a parser and a general solver, and an LP relaxation alone cannot guarantee discrete outcomes. Use sorted marginal gains for integer allocation, matching for assignment, and weighted intervals for schedules. Keep feasibility and optimality checks on the returned objects. Compile immutable input once and expose pure previews separately from commits.

**2026-12-30 · Packaging.** ESM and declarations, no runtime dependency. Build a separate local demo from the same package exports that consumers import. Keep the existing web app independently buildable. Give each parallel implementer exclusive files, and the independent reviewer only the public contract.

**2026-12-30 · Agent-first execution.** One JSON Lines request describes a model and ordered queries. Fail closed on unknown fields and impossible locks. Return full plans or compact results. Keep a persistent process or batch related requests. Retain TypeScript for direct browser access. Prefer a separate, small Rust crate for the next native implementation, with the same black-box oracle cases and wire protocol. Keep wgpu out of the CPU-only build graph. Port bounded coverage first, compare startup, throughput, build times and output equivalence, then decide which other engines merit migration. Keep one authoritative implementation per production target.

**2026-12-30 · Bounded disruption.** The [competitive review](landscape.md) moved the focus to what changes after a worker calls out. The fourth example prices every replacement while limiting additional moves. See [model, checks and caveats](coverage.md). A pre-existing nonoptimal plan can have independent improving cycles. It needs a different proof.

## Experiments after this milestone

- Track first interaction and animation frame times across browsers and low-power devices before broadening latency claims.
- Compare warm-started LP bases, retained WebGPU buffers and CPU/GPU crossover on larger changing sparse models. Require independently checked output, time to transfer and setup, and matched tolerances.
- Test first use with developers unfamiliar with optimization. Measure time to a meaningful edit and mistakes in model construction. Expand the API only where real tasks get stuck.
