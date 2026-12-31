# How Sundial answers a question

**Implemented today.** The [Live preview](sdk/README.md) contains three discrete engines in TypeScript. The [Rust LP solver](docs/design/architecture.md) supports sparse and matrix-free linear programs on native and browser GPUs. Each has its own entry point and accuracy contract. Live does no automatic dispatch to the LP solver.

**Portable today.** A [CPU-only Rust command](crates/sundial-live/README.md) implements the assignment and bounded-cover subset. Both it and the SDK export proofs for individual assignment optima and shortages. The caller supplies the trusted model and active locks to a [standalone verifier](sdk/src/verify.ts).

## 1. A problem, a commitment and a question

A model fixes the domain, units, objective and hard constraints. A commitment reduces the feasible set. A question inspects a hypothetical change. These have different lifetimes.

Consider assigning people to simultaneous posts. For every eligible pair let `x[i,j]` be 0 or 1. Minimize `Σ cost[i,j] x[i,j]` subject to one person per post and at most one post per person. A lock fixes one variable to 1. A missing edge is forbidden even if every legal solution is expensive.

Let `F` be the feasible plans respecting current locks and `v(F)` their best cost. For a new choice `c` on an unlocked post, autocomplete accepts it exactly when `F ∩ c` is nonempty. Its price is `v(F ∩ c) − v(F)`. When replacing an existing lock on that same post, remove that lock before imposing `c`. Compare with the original plan, so the change in cost can be negative. For a maximization problem, name the direction explicitly. Losing 5 units of value and gaining 5 units of cost both hurt.

| Question | Current operation | What the caller receives |
| --- | --- | --- |
| Can this be done? | Assignment or schedule `preview` | A full compatible plan or the conflict. |
| Which plan wins? | `solve` | The best objective and a witness for the supported model. |
| What choices remain? | `options` | Full assignments by candidate, or interval scores with witnesses available by preview. |
| What changes if I move the budget? | Allocation `impact` | Signed changes in amounts and total value. |
| What can I repair? | Schedule `repair` or assignment `cover` | Required releases or a list of replacements under a disruption limit. |
| What is the feasible range? | Allocation `range` | Inclusive minimum and maximum spend. |
| Why? | Conflict sets, moves, allocation `explain` | Specific evidence in the input vocabulary. No promise of a smallest conflict. |

These are related questions with different proof obligations. A range need not be contiguous in an arbitrary discrete model. A better score for one person need not be a better total. Do not manufacture a generic operation when the model cannot support its meaning.

## 2. What persists today

The TypeScript constructor snapshots inputs, validates safe integer arithmetic and prepares reusable structure. Never mutate a returned plan to request a change. Keep the object alive. Locks persist until changed, unlocked or cleared. Previews can populate a cache without changing commitments. A new edge cost or eligibility can be committed with `setCost`. Changing the set of IDs, allocation gains or activity endpoints requires a new model. Assignment and allocation `fork()` calls share read-only state. Writes copy affected rows or move a branch's own budget cursor. The Node command names these branches within a line.

The [command](sdk/cli.mjs) accepts one versioned JSON object per line. Within a line queries execute in order over one model. A failed lock aborts the line. A later line starts fresh, even in the same process. A long-lived process saves startup. Batching within a line also saves compilation. A summary saves output bytes while the engine still checks results.

There is no shared server state, durable transaction, cross-line model handle or external side effect. Host applications own data freshness, persistence, authorization and applying changes.

## 3. What each engine knows

### Assignment and autocomplete

[Minimum-cost matching](sdk/src/assignment.ts) stores a chosen slot per task, the inverse ownership map and row and column prices. Given a task, release its current choice hypothetically. An alternative can displace a chain of other owners. Shortest paths price the completions together. Repeated previews for the same task can reuse this calculation.

Check eligibility, locks, distinctness and the objective. For a minimum-cost rectangular assignment, row prices `u` and nonpositive column prices `v` satisfying `u[i] + v[j] ≤ cost[i,j]` on every allowed edge give a lower bound `Σu + Σv`. A feasible assignment attaining the bound is optimal. A set of tasks with fewer eligible neighbors than tasks proves a shortage. Listing complete assignments for `p` choices and `n` tasks can itself cost `O(pn)`.

### Reusing evidence between revisions

An assignment edit replaces one row by copying it and the outer row index. The current matching, prices and locks are immutable. A change to an unused edge can leave the primal plan intact. Check that edge against the old dual. If it passes, the same proof still applies even if its alternatives have changed. Invalidate cached options after every accepted edit.

When a chosen edge gets cheaper, reduce its row price by the same amount. If the edge disappears or an inequality breaks, temporarily release that row. All other rows retain valid prices. A reverse shortest-path search finds the cheapest allowed completion or a shortage. Check the resulting witness before committing. A failed edit restores the original row and cached answers. An initially infeasible graph has no matching to reuse, so the engine retries a fresh solve.

For `prices(task)` the engine checks tight successor edges to the released slot and rejects cycles. Each reachable candidate admits a path attaining its quoted bound. The occupied slots outside the reachable set have no admissible exit, so using one for this task would leave too few slots for their owners. The caller can materialize just the selected plan with `preview`. An edit invalidates the prepared paths even when the original optimum survives.

### Bounded cover

Here the starting plan matters even when multiple optima have equal cost. Remove the person at post `q` everywhere. Keep every other lock. For each candidate at `q` minimize the total cost and then the number of other posts changed, subject to a cap `k`. A plain lock on `q` would allow the absent person at another post.

Let `D[h,s]` be the cheapest extra cost to free person `s` in at most `h` other moves. At depth zero, spare people cost zero and occupied people cost infinity. For a movable owner at post `i` currently using `s`, compute

```text
D[h,s] = min(D[h-1,s], min over eligible replacements t
                       (cost[i,t] - cost[i,s] + D[h-1,t]))
```

Exclude the absent person from replacement edges. Locked owners cannot move. Add the direct change at `q` to the label for each possible first person. Follow successors to a spare. Check all label inequalities independently of those successors, reconstruct each plan and verify that it attains the bound. A lower bound at a smaller depth rules out an equally cheap shorter chain.

**Why this works.** Comparing a repair with its optimal starting assignment gives a chain from the changed post to a spare, plus possibly disjoint cycles or paths. Any disjoint component could also have been applied to the original plan. A negative-cost one would contradict optimality. Dropping the others preserves the chosen replacement and never increases cost or moves. The same argument removes repeated cycles from a chain.

**Where it breaks.** On an arbitrary published roster an unrelated improving swap may pay for the repair. The chain alone can overprice it. More than one absence, shifts over time or agreements between workers also change the mathematics. [Worked cases and limits](docs/coverage.md).

### Allocation

For recipient `i` taking `a[i]` units, the value is the sum of its first `a[i]` marginal gains. Satisfy minima and sort optional increments by descending gain. Nonincreasing gains make a prefix of this order optimal at every feasible exact budget. Equal gains use deterministic ordering. A negative last gain may be necessary to spend the exact budget.

The [engine](sdk/src/allocation.ts) moves a cursor over that prefix. Check bounds, the exact total, the objective and whether any removable unit could be exchanged for a better available one. This costs a scan of recipients even for a one-unit edit. Increasing returns or a second resource invalidate this proof.

The optional `valueAt` index checks every increment against each recipient's next available unit and verifies global order. It stores the cumulative objective for each feasible spend. `minBudget` binary-searches the increasing prefix up to the first maximum. This handles mandatory losses, a plateau and a declining tail. These queries share an index across branches without constructing amount vectors.

### Scheduling

[Weighted interval scheduling](sdk/src/schedule.ts) uses half-open intervals on one resource. Account for locked activities and exclude conflicting choices. Forward and backward values bound admissible paths on the ordered endpoints. Forcing an available activity combines the best prefix, that activity and the best suffix with the required value. Check the path inequalities, realized score and nonoverlap. A repair releases precisely the locks overlapping the proposed activity. Pricing a second room is a different problem.

### Continuous LP

The existing path uses restarted PDHG on f32 GPU iterates. [CPU f64 residual checks](crates/sundial-core/src/kkt.rs) measure relative primal, dual and gap criteria on the returned point. [Ray checks](crates/sundial-core/src/farkas.rs) guard infeasibility and unboundedness claims. An iteration limit leaves the question open. Passing a relative tolerance does not imply a corresponding relative error in the objective. A fractional relaxation alone cannot certify that a whole person can fill a post.

## 4. Proposed asynchronous revision protocol

Keep the local in-process path. Introduce explicit revision identity only once the caller can edit structure or run work asynchronously. The model, active locks, chosen anchor and units together determine the meaning of an answer.

1. Validate an edit against a base revision. Build a candidate revision without changing published state.
2. Identify invalid information. A changed budget can reuse the sorted order. A changed gain can invalidate it. A newly eligible edge can invalidate a lower bound even if no chosen edge changed.
3. Reuse only facts whose preconditions still hold. Rebuild on uncertainty. Warm starts change the search order, never the acceptance test.
4. Verify a witness against the original edited problem. Return the revision, the relevant changes and the quality claim. Discard stale replies before display or commit.
5. Apply an accepted change atomically in the host if the revision still matches. A cover applies a complete replacement plan and the absence together. A replay includes the original anchor whenever ties affect costs or moves.

Stress this with edits that cancel out, reversals, rejected locks, out-of-order completions, corrupted caches and device loss. Cap cache space and compare against recompiling after every edit.

## 5. Machine boundary

Both runtimes accept [v1 requests](docs/GUIDE.md) within the documented native subset. Keep IDs and integer units stable across JSON, Rust, JavaScript and Wasm. Use checked arithmetic and reject unsupported ranges before solving. A larger Rust integer range cannot silently change the meaning of a v1 request. Keep the TypeScript surface usable without a background process. Use Python for independent experiments and solver comparisons.

The `certificate` query returns assignment pairs and dual prices in input order, or a shortage. The independent verifier uses BigInt to check every allowed inequality, the total cost and the lower bound. On a shortage it reconstructs the neighbor set. The `verified` field alone is insufficient. The caller must provide the correct revision. A proof can remain valid under multiple revisions, and says nothing about who supplied it. Portable proofs for whole candidate lists, bounded repairs and approximate results remain open.

If a future backend can time out, distinguish a feasible incumbent with a bound, a proved optimum, certified infeasibility, an unsupported request and an unresolved search. A partial candidate list must carry a completeness flag. Keep those semantics out of the existing v1 contract until implemented and tested.

## 6. Proposed compiler and execution policy

Recognize structure conservatively. For a candidate matching reduction, account for every original variable, objective term and constraint. Provide the inverse map to original IDs. Prove that every valid original plan maps into the reduced problem and every returned solution maps back at the stated cost. Checking feasibility alone cannot show that a reduction preserved the optimum.

Measure setup, updates, memory traffic, solving, verification, result materialization and transfer across the actual boundary. Include the cost of selecting a backend. Keep a deterministic override and report the chosen method so a bad decision can be reproduced. Adopt automatic selection only after the [held-out tests](PLAN.md) beat a fixed policy.
