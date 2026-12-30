# Choosing the right baseline for interactive optimization

The SDK's bet is that a developer can ask a small typed question such as
“which slots still permit a complete assignment?” and inspect a complete
answer locally. Its value depends on how hard that is to implement and check
with the alternatives below. Local solving, incremental updates and each of
these algorithms already have precedents.

## What to borrow

[Jev](https://docs.typesafe.ai/introduction) separates focused judgments
from the application logic that combines them. For optimization, the useful
analogue is a concrete plan and the change in its objective. A cost increase
of 12 means 12 units under the caller's model. It says nothing about the
probability that the input estimates are correct.

| Question | Prior art | Boundary to test |
| --- | --- | --- |
| Can I finish after making this choice? | [Régin's filtering algorithm](https://cdn.aaai.org/AAAI/1994/AAAI94-055.pdf) uses matchings to filter an all-different constraint. [SciPy](https://docs.scipy.org/doc/scipy/reference/generated/scipy.optimize.linear_sum_assignment.html) uses a modified Jonker–Volgenant algorithm for minimum-cost rectangular assignments. | Three tasks with domains `AB`, `AB`, `ABC` leave only `C` for the third task. A filter that only checks whether a slot is occupied can offer two dead ends. |
| Where does one more unit go? | [Federgruen and Groenevelt](https://business.columbia.edu/sites/default/files-efs/pubfiles/4071/federgruen_greedy_procedure.pdf) discuss when allocating by marginal return is optimal. | One exact budget and independent non-increasing gains justify taking the best remaining increments. A setup fee or a shared secondary resource can invalidate the argument. |
| What does booking this interval displace? | [Kleinberg and Tardos](https://www.cs.princeton.edu/~wayne/kleinberg-tardos/pdf/06DynamicProgrammingI-2x2.pdf) describe weighted interval scheduling by dynamic programming. | Test touching endpoints, mandatory negative-value jobs and multiple cheaper jobs beating one expensive job. Multiple simultaneous rooms require a different model. |

## What would disprove the advantage?

- **General models.** [HiGHS in WebAssembly](https://github.com/ERGO-Code/highs-js)
  already offers persistent sparse models, bound updates and solution extraction
  in JavaScript. The [HiGHS comparison](../sdk/bench/highs.mjs) should give
  it the same sequence of edits, with its model kept alive. If new requirements
  fall outside the three structures above, consider a general LP or MIP model
  or [OR-Tools CP-SAT](https://developers.google.com/optimization/cp/cp_solver).
  A timeout with unknown status cannot rule out a choice.
- **Interactive editing.** [Cassowary](https://constraints.cs.washington.edu/solvers/cassowary-tochi.pdf)
  supports adding and removing linear constraints incrementally.
  [OSQP](https://osqp.org/docs/interfaces/python.html) supports data changes
  and warm starts for convex quadratic programs. Compare repeated edits on a
  loaded model separately from initial setup. A direct specialized routine
  such as sorting marginal gains is also a meaningful CPU baseline.
- **Throughput.** [Gurobi](https://docs.gurobi.com/projects/optimizer/en/current/features/multiscenario.html)
  supports related scenarios and [cuOpt](https://docs.nvidia.com/cuopt/user-guide/latest/convex-features.html)
  supports GPU PDLP warm starts. The [existing WebGPU taxi result](STATUS.md)
  measures a full solve on continuous distances. A small integer assignment
  preview has different inputs and output guarantees. Dividing those times
  would give a misleading speedup.
- **Correctness.** [Small exhaustive checks](../sdk/test/oracle.test.mjs)
  can expose missing options, impossible suggestions, stale locks and incorrect
  opportunity costs. For ties, compare objectives and validate each witness
  independently. Two different plans can both be optimal.

Report model size, input generation, setup, changed constraints, verification,
result extraction and visible frame timing separately. A fast solver call alone
cannot establish a 60 fps interaction.

## What would justify adoption?

[dabke](https://github.com/christianklotz/dabke) already expresses scheduling in TypeScript, [WaSHI](https://washi.ohtaman.dev/getting-started/runtimes) supports browser modeling, and [prima-lp](https://docs.rs/crate/prima-lp/latest) combines restarted PDHG, integer columns and a Rust engine. A TypeScript surface or portable LP implementation alone is weak differentiation.

[Fivexer](https://5xer.com/features/shift-cover/) already ranks cover candidates and explains exclusions. [Timefold](https://docs.timefold.ai/field-service-routing/latest/real-time-planning/real-time-planning-pinning-visits) can preserve locked visits during replanning. The hypothesis to test is whether agents need an inexpensive local answer for **every** feasible replacement, including the cheapest full plan at a specified disruption limit. Neither the novelty of this workflow nor willingness to pay follows from public feature lists or synthetic results. Compare it against real accepted and rejected substitutions with live constraints before generalizing it to a roster product.
