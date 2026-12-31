# Sundial research questions

The central experiment is whether a program can afford to ask *all the nearby questions* while it is still deciding what to do. Use the [baseline catalog](NEIGHBORS.md), [measurement protocol](docs/BENCH.md) and [milestone gates](PLAN.md) together. The questions below are open unless an observation is linked.

## A · When can a program discover the model?

**Start with a reduction that can fail.** Given binary variables, look for one required task and one capacity-limited resource per variable, additive costs and no unaccounted coupling. Compare recognized assignments with handwritten assignments and a general integer model. Permute and rename rows, use equivalent sign conventions, then introduce one cross-team quota.

Keep a proof of the mapping in both directions. A plan feasible in the original model proves only that a plan exists. If the translation discarded a better solution, the reported price can still be wrong. Include an example in which the optimum changes while the candidate remains feasible.

**Falsifier.** Translation errors on realistic cases or recognition overhead that exceeds the saving. Prefer an explicit constructor until recognition pays for itself.

## B · How much of the next solve is already known?

### The cost of the thousandth question

**Start with the [mixed edit trace](docs/BENCH.md#one-thousand-related-decisions).**
Keeping the plan alive saved total time, yet rebuilding won at p95. Which
part of the cost can we avoid when a worker loses a qualification?

1. Remove an unused eligible edge. The old optimal plan remains feasible
   and the feasible set only shrank. Check that the old bound still holds.
2. Remove a chosen edge. Attempt to repair the displaced assignment and
   its prices. Include cases where no completion exists.
3. Restore an edge. The old plan is feasible, but the new pairing might
   make it suboptimal. Check its dual inequality and repair any violation
   before claiming optimality.

Replay those edits over 1, 10, 100, 1,000 and 10,000 related questions.
Compare a direct rebuild, the existing SDK, a persistent general solver
and the proposed reuse strategy. Keep the first answer, cumulative cost
including setup and p95 by edit type. Track how much time goes to
invalidation, solving, producing the answer and checking it. Report peak
memory and the first query count where retaining state pays for itself.

**Falsifier.** Test the policy on held-out sequences with repeated edits,
unrelated workers and bursts that invalidate most of the model. A policy
that only wins on the development trace should stay experimental. If all
methods meet the caller's budget, identify a harder real application
before claiming that reuse enables a new feature.

### Completion and sensitivity

[Régin's work on all-different filtering](https://cdn.aaai.org/AAAI/1994/AAAI94-055.pdf) motivates asking which edges can participate in a complete matching. Sundial also wants the cheapest completion per edge. Compare a feasibility filter, a fresh weighted solve per choice, the current shared path calculation and a persistent general solver. Vary the fraction of unavailable edges, number of locks, ties and surplus workers.

A sensitivity question reverses the query. Suppose an unused eligible edge costs 7 more to force than the current optimum. If only that edge becomes 6 cheaper, every plan using it is still worse by at least 1. At a discount of 7, one such plan ties. Test this threshold with signed costs, alternative optima and unreachable edges. Do not extrapolate single-edge thresholds to simultaneous edits.

The [taxi trace](docs/BENCH.md) shows a large gap between first and repeated previews for one rider. Alternate riders, change an unused edge and invalidate a price. Count the work to restore a valid bound. Include a trace in which reuse always loses.

### Budgets and intervals

[Greedy resource allocation](https://business.columbia.edu/sites/default/files-efs/pubfiles/4071/federgruen_greedy_procedure.pdf) and [weighted interval scheduling](https://www.cs.princeton.edu/~wayne/kleinberg-tardos/pdf/06DynamicProgrammingI-2x2.pdf) give small exact reference problems. Compare a moving prefix with rank lookup for tiny and full-range budget changes. Measure the cost of writing every amount. In schedules, compare prefix and suffix scores with forcing each interval and solving afresh. Verify ties on the realized plan.

**Falsifier.** If returning complete witnesses dominates, try an explicit two-stage query for prices followed by one witness. Verify that both refer to the same revision. Count the second call and the cost of checking omitted choices.

### Repair beyond an optimal anchor

Start this M6 investigation alongside the M4 port. Give the independent
oracle a tiny published roster, a desired outcome and an explicit list of
allowed edits with costs. First enumerate the allowed edits and all their
completions. Record the cheapest successful change and a reason every
cheaper edit fails. If no permitted edit works, say so. Include cases
where an immutable constraint blocks an otherwise cheap repair.

Use an independently supplied feasible assignment `a`, an absent worker and a cap `k`. For each possible first replacement, solve the original assignment with the absence, all other locks and `Σ(i ≠ q) (1 − x[i,a[i]]) ≤ k`. Minimize cost, then disruption at that cost. Compare exhaustive enumeration, a general integer solver and any specialized method. Use a second solve for the tie break to avoid arbitrary large penalty weights.

Construct a counterexample with a direct replacement costing 5 extra and an unrelated two-post swap saving 8. With two other moves allowed the true change can be −3. A chain-only algorithm returns +5. Ask separately whether the dispatcher permits an unrelated swap. Changing that answer changes the problem.

**Falsifier.** If a general solver already returns all checked alternatives within the budget, use it. If users want only the smallest number of changes irrespective of cost, change the objective and rerun the experiment.

## C · Can a stranger check the result more cheaply than solving it?

Separate three claims. A witness establishes feasibility. A matching dual or path bound can establish optimality. An assertion that *every* available replacement is listed also requires evidence for missing choices.

### What does it cost to verify every alternative?

For each revision, price every replacement under zero, one and two allowed
extra moves. Compare three ways of verifying the set. Solve afresh with each
candidate forced, check a separate witness and bound per candidate, or share
one set of price labels across the answers for that revision. For each
excluded candidate require a checkable obstruction or mark it unresolved.
Test both a missing cheap option and a missing expensive but feasible one.
Either omission invalidates a claim of completeness.

Record time to the first verified option and to the complete verified set,
evidence bytes, peak memory and total cost over the full trace. Repeat with
a request for one selected plan after the prices arrive. Change a lock
between these calls and require the stale selection to be rejected or
recomputed. The current one-plan benchmark establishes a baseline for this
experiment. It cannot settle the question of completeness.

Build a checker from the public model and a proposed evidence format. Never import the solver's search or cached state into it. Corrupt one field at a time, including a slot, a unit, an objective sign, an omitted cheap candidate, a model revision and the permitted number of moves. Measure verification time and proof size against solving afresh. Use [the small enumeration tests](sdk/test/oracle.test.mjs) and [independent cover checks](sdk/test/cover-oracle.test.mjs) as a starting point.

For continuous problems, test a returned point in original units after every transformation. Preserve the [ray criteria](docs/design/infeasibility-detection.md). Report objective error against a trusted reference in addition to residuals. [The weighting experiment](docs/STATUS.md) shows why both matter.

**Falsifier.** If a proof is larger or slower than a second independent solve, keep the latter as an option. A flag in the same process cannot provide independent third-party replay.

## D · When should work leave the CPU?

Use two separate competitions. For exact integer allocation, compare the cursor, CPU rank search, SIMD and WebGPU rank search at fixed output size. For sparse continuous LP edits, compare fresh and warm simplex bases, reused PDHG iterates and resident GPU buffers. Include native HiGHS and a production GPU solver such as [cuOpt](https://docs.nvidia.com/cuopt/user-guide/latest/convex-features.html) on supported hardware with matched tolerances.

Record cold process, adapter acquisition, compilation, upload, change size, dispatch, synchronization, readback, CPU checking and delivery to the consumer. Test both a single UI event and thousands of independent scenarios. Revisit [presolve](docs/notes/gpu-presolve-memo.md) only when measured time saved exceeds preprocessing, mapping the solution back and rechecking it.

**Falsifier.** Faster kernel time with slower verified delivery is a loss. A policy tuned on one machine must predict the crossover on another or defer to a fixed choice.

## E · Which uncertainty is worth resolving?

Consider two actions. A known reserve costs 40 extra. Asking Bea costs 2, then coverage costs 25 if she accepts and 60 if she declines and we must find late cover. Assume both outcomes remain feasible and all values share units. With acceptance probability `p` the expected extra cost of asking is `2 + 25p + 60(1 − p) = 62 − 35p`. Asking wins when `p > 22/35`.

Even without a probability estimate the system can return the threshold. With a plausible interval crossing the threshold it should expose both branches and the loss if the guess is wrong. If there is no fallback, impose the coverage rule first. Expected savings cannot override a hard constraint.

Compare asking, acting now and waiting against a replay with delayed responses. Charge delay and acquisition costs. Separate the value of perfect information from the value of a noisy answer that arrives late. Include adverse scenarios, correlated absences and shifts in acceptance rates.

**Falsifier.** If a simple reserve policy does as well out of sample, retain deterministic what-if analysis. Never label a synthetic probability as calibrated.

## F · Does this change what gets built?

Give fresh agents a staffing incident, a shared compute budget and a booking problem. Ask for a working interaction in an existing application. Provide the governing rules and a conventional baseline. Observe time to discover the right operation, time to first verified edit, omitted constraints, recovery after a disruption and the cost of continued use.

The strongest evidence is an outside application that keeps the feature after a trial. Ask for cases where an operator declined a mathematically feasible suggestion and record the missing rule. Count outcomes in which a tiny custom function is easier to maintain.

**Falsifier.** If agents produce equally correct integrations with existing tools at comparable cost, the distribution problem remains. Do not treat stars, download counts, synthetic savings or our own examples as usage. The [1.0 evaluation](PLAN.md) tests a technical claim. Commercial demand requires separate evidence.

## December 31 follow-up · A conversation about a repair

The [published roster comparison](NEIGHBORS.md#published-roster-repair)
makes the sequence of questions a natural unit of evaluation. In our
[small replay](sdk/bench/dialogue.mjs), an absence raises the best plan
from 277 to 285. Five successive refusals yield 289, 292, 293, 298 and
a verified shortage. Each refusal forbids just that pairing. The checker
uses a separate copy of the input and verifies each proposed substitution
under its own lock. Restoring any one refusal rescues the schedule.

Next, compare a ward with real interactions across days. Hold the published
plan, disruption prices, immutable rules and time limits fixed. Record
the fraction of answers proved by a dual bound, the fraction needing
integer search, and unresolved outcomes. Compare explanation length only
when the same rules count as one reason. Test an alternative minimal
explanation with different commitments before claiming a shortest reason.
We have yet to run the external campaign.
