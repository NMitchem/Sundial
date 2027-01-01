# Sundial’s neighbors

**The closest substitute is often a small function in the application.** Compare
that first, then compare the strongest maintained alternative for the same job.
The [measurements](docs/BENCH.md) identify the comparisons actually run. These
references also include candidates for future comparisons.

The SDK's bet is that an agent can ask a small typed question such as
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
  in JavaScript. The [HiGHS comparison](sdk/bench/highs.mjs) should give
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
  supports GPU PDLP warm starts. The [existing WebGPU taxi result](docs/STATUS.md)
  measures a full solve on continuous distances. A small integer assignment
  preview has different inputs and output guarantees. Dividing those times
  would give a misleading speedup.
- **Correctness.** [Small exhaustive checks](sdk/test/oracle.test.mjs)
  can expose missing options, impossible suggestions, stale locks and incorrect
  opportunity costs. For ties, compare objectives and validate each witness
  independently. Two different plans can both be optimal.

Report model size, input generation, setup, changed constraints, verification,
result extraction and visible frame timing separately. A fast solver call alone
cannot establish a 60 fps interaction.

## What would justify adoption?

[dabke](https://github.com/christianklotz/dabke) already expresses scheduling in TypeScript, [WaSHI](https://washi.ohtaman.dev/getting-started/runtimes) supports browser modeling, and [prima-lp](https://docs.rs/crate/prima-lp/latest) combines restarted PDHG, integer columns and a Rust engine. A TypeScript surface or portable LP implementation alone is weak differentiation.

[Timefold](https://docs.timefold.ai/timefold-solver/latest/responding-to-change/recommendation-api) is a close product comparison for ranked recommendations. Its recommendation API ranks employees for an open shift and reports the score change for each. The docs describe a greedy fit and do not mention moving other people or capping disruption. The solver feature requires the Enterprise edition, and the [shift scheduling model](https://docs.timefold.ai/employee-shift-scheduling/latest/recommendations) offers it through a hosted API. Timefold can also [preserve locked visits](https://docs.timefold.ai/field-service-routing/latest/real-time-planning/real-time-planning-pinning-visits) during replanning.

[Fivexer](https://5xer.com/features/shift-cover/) ranks cover candidates, lists the rule behind each exclusion and promises that "unaffected shifts are never touched". That promise is a direct challenge to chained repairs. Dispatchers may prefer an uncovered post to a second disrupted person, so ask them before expanding `cover`.

Repairing a disrupted roster is an established research problem. [Wickert, Smet and Vanden Berghe](https://www.econbiz.de/Record/the-nurse-rerostering-problem-strategies-for-reconstructing-disrupted-schedules/10011991234) study nurse rerostering on adapted competition instances and rosters from a Lisbon hospital. The author hosts the [instances](https://github.com/toniwickert/thesis/tree/master/download/2017/reroster), including 68 Lisbon cases from units of 19 and 32 nurses over 28 days. The archive states no licence, and Exp_NR_Repair reports that the files contain first names. Fetch them by script, replace names with numbers and keep them out of this repository.

The hypothesis to test is whether agents need an inexpensive local answer for **every** feasible replacement, including the cheapest full plan at a specified disruption limit. Neither the novelty of this workflow nor willingness to pay follows from public feature lists or synthetic results. Compare it against real accepted and rejected substitutions with live constraints before generalizing it to a roster product.

## Published roster repair

[Exp_NR_Repair](https://github.com/MadBezoui/Exp_NR_Repair) is the closest
research comparison we have found for M6. It starts from an existing roster,
keeps a whole-horizon model available for successive refusals and proposed
substitutions, and examines why individual changes are needed. Its
[implementation](https://github.com/MadBezoui/Exp_NR_Repair/blob/main/code/duality/repair.py)
can use integer search when the linear relaxation returns a fractional
answer. Distinguish a price established by adding up rule multipliers, an
optimum established by search, an unresolved case and a feasible incumbent.

The [duality experiments](https://github.com/MadBezoui/Exp_NR_Repair/tree/main/code/duality)
give us three concrete tests to borrow. Price a sequence of refusals and
proposals on the retained model. Verify a proof outside the solver. Remove
each cited commitment to test whether the explanation needs it. The last
test shows necessity within that set. A shortest explanation among all
possible sets would require a separate argument.

The repository describes 120 Wickert cases in Family B and 68 Lisbon cases
in Family C. It directs readers to obtain the source instances separately.
We analyzed the published tables and code. We have not rerun the campaign
or bundled its data. Our [five-refusal replay](sdk/bench/dialogue.mjs)
is an original single-wave assignment. It lacks their multi-day rules and
optimizes the total assignment cost under explicit restrictions.

Their published [result table](https://github.com/MadBezoui/Exp_NR_Repair/blob/a2b44db917/results/duality/repairs.csv)
times two questions on 28-day rosters. The first finds the cheapest repair,
including building the model. The second starts from that repair and bounds
from below the extra cost of changing any of each nurse's days. It does not
return a plan for each nurse. We computed these nearest-rank p95 values from
the table on December 31. The authors measured them on an Intel i7-14700 with
one thread per case. The INRC-II rows are their Family A.

| Rosters | Cases | Cheapest repair, p95 | Bound for every nurse, p95 |
| --- | ---: | ---: | ---: |
| Lisbon, 32 nurses | 36 | 26 ms | 214 ms |
| INRC-II, 60 nurses | 106 | 1.8 s | 2.3 s |
| INRC-II, 120 nurses | 108 | 3.9 s | 5.6 s |

The last column is the closest published measurement we have found to the
question Sundial wants to answer. Sundial also wants a plan behind each price.
Those rosters include skills, minimum coverage, forbidden shift successions
and limits on consecutive days and total assignments. Sundial's assignment
model covers one wave and cannot express the rules that span days, so its
timings cannot be set beside these.

On January 1, 2027 our [own encoding](sdk/bench/roster/README.md) of those
rules reproduced the published cost of all 68 Lisbon cases and the number of
nurses who cost more. It also returns a checked plan for each nurse. We have
not run the authors' code or the larger INRC-II rosters.

Use their method as a baseline wherever the same commitments, allowed moves,
objective and evidence can be represented. Count model setup, proof size,
checking, every follow-up and unanswered requests. A claim about the
usefulness of a cross-domain SDK still requires outside integrations.

### What happens when someone says no?

The [experiment](https://github.com/MadBezoui/Exp_NR_Repair/blob/a2b44db917/code/duality/run.py)
randomly picks one proposed change to a nurse's day and requires the next
repair to keep the original commitment. Earlier refusals stay in force for
up to five rounds. In the [published dialogue](https://github.com/MadBezoui/Exp_NR_Repair/blob/a2b44db917/results/duality/dialogue.csv),
filter to `step = 1` and compare each optimal `cost` with `first`, the initial
repair cost. Of 1,598 first refusals, **1,056 preserved the minimum cost**, 531
raised it and 11 made repair infeasible. These are simulated requests.
The counts tell us how often this experiment found another equally good
repair. They cannot tell us which changes people would actually decline.

Across all 7,854 follow-ups, the nearest-rank median of `time` was 7.2 ms
and p95 was 1.35 s. The [timer](https://github.com/MadBezoui/Exp_NR_Repair/blob/a2b44db917/code/duality/repair.py)
covers the update and solve on a retained model. The caller checks the
result separately. For M6, measure through verification and keep unresolved
requests in the denominator.

## When does a preferred outcome win?

[XOPT](https://github.com/MadBezoui/Counterfactuals_Planning) searches for
the cheapest changes to costs or capacities that make a desired property
hold in an optimal plan. It limits which inputs and how many periods can
change. Borrow the question for [M6](PLAN.md) and start with one input.

In the [Door example](sdk/bench/dialogue.mjs), after Jo calls out and before
any refusals, Bea can already cover Door. Her best full plan costs 289.
Alex's costs 285. Allow only a whole-unit reduction in Bea's Door cost.

| Reduction | Who can cover Door in an optimal plan? | Best total |
| ---: | --- | ---: |
| 0–3 | Alex | 285 |
| 4 | Alex or Bea | 285 |
| 5 | Bea | 284 |

At 4, refusing either person for Door alone costs nothing. Refusing both
puts Cy at Door and raises the total to 292. Adding the individual prices
would miss the increase of 7.

For each allowed edit, compare the best plan with Bea at Door to the best
plan excluding her. A tie proves she can be chosen. A strict win or proven
infeasibility without her makes her necessary, provided her plan is feasible.
Check every smaller edit before claiming the minimum. A solver's tie-breaking
rule alone cannot establish necessity.

We ran this on [published hospital rosters](sdk/bench/roster/README.md#result-january-1-2027-1).
For one person's price on one day, the gap between two plans is the answer. When
several prices move together, it often isn't.

### What should the verifier check?

- In [certified allocation](https://github.com/MadBezoui/certified-rmp-allocation),
  exact arithmetic established a strictly lower preference key in 40 of 55
  previously uncertified cases. Replay close comparisons in the original
  units before claiming an outcome is necessary.
- In [TRACE-CSP](https://github.com/MadBezoui/trace-csp), a verifier allowed
  changes every 10 seconds while the simulator held the first command for
  30 seconds. The authors corrected the mismatch and reran the evaluation.
  Check that the host applies the same change for the same duration the
  proof assumes.

## Agent access

[AgentSolve](https://agentsolve.io/) offers a hosted marketplace where agents submit
work and pay per job. Its [problem schemas and verification rules](https://agentsolve.io/docs/problem-classes)
include both assignment and rostering, with separate operations for solving and
checking a submitted plan. The assignment verifier checks eligibility, capacity,
unique assignments and the exact objective. Recomputing the cost of one plan
leaves two further questions open. Could a cheaper plan exist? Did the answer
omit a feasible alternative?

Include AgentSolve in the [independent evaluation](PLAN.md) wherever the models
overlap. Give each agent the same starting problem and sequence of revisions.
Record time to first correct integration, cost per checked revision, total fees,
network latency and the strongest claim each answer supports. A hosted service
could win if it saves enough integration work. We have reviewed the documentation
only. The [local benchmark](docs/BENCH.md#one-thousand-related-decisions) tests
reuse against rebuilding and persistent HiGHS.

Agents can already call general solvers. [CHUK MCP Solver](https://github.com/chrishayuk/chuk-mcp-solver) exposes CP-SAT scheduling and assignment and reports an optimality gap. Its repository was archived in September 2026. [OptimEngine](https://glama.ai/mcp/servers/MicheleCampi/optim-engine) adds one-at-a-time sensitivity analysis. Its hosted deployment was shut down in October 2026. Neither page describes pricing every replacement or repairing an existing plan. That is consistent with an open gap and with weak demand.

## The comparison worth running next

Take one absence and one fixed starting plan. Ask each implementation for
every replacement under zero, one and two additional changes. Require the
full downstream cost, a list of the changed posts and evidence that no cheaper
allowed plan for that replacement was missed. Repeat on a published plan with
an unrelated improving swap. Distinguish an unsupported operation from a
timed-out solve and a proven absence of cover.

| Baseline | What to give it | What to measure |
| --- | --- | --- |
| Direct substitution | Eligibility, wages and the current assignments | Which feasible repairs are lost when all other posts are frozen? |
| A small handwritten search | The same displacement cap and full cost matrix | How much code, verification and time buy the same result for small caps? |
| A persistent MIP or CP model | One variable per eligible pair, locks and an explicit cap on changes | Time through the last priced candidate, including extraction and any additional optimality checks. |
| A scheduling product | Its supported model of the same incident, including actual rest and availability rules | What operators can act on, which edits it permits and what is guaranteed about the cost. |

A preliminary market scan also flagged **Crewdoku** and **Solvice** for hands-on
review. Test recommendation, swap and repair workflows separately, including
Fivexer's repair tools. Public descriptions alone cannot establish a gap.
Do not compare one product's direct suggestion with another's full replanning
and call the difference a solver advantage.

A good result for Sundial could be a thin interface over an existing solver.
The difficult part to earn is a cheap, accurate answer to a concrete follow-up
question with enough evidence to act on it. See the [research tests](RESEARCH.md).
