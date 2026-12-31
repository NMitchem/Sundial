# What would make cover possible?

Jo calls out. Nobody can take the door while Desk and Archive stay locked.
A dispatcher has permission to change **one** rule. Which permission costs
the least, who moves and what will the whole shift cost?

Run the [M6 research experiment](../sdk/bench/repair.mjs) from the repository
root with Node 22+. No build or dependencies are required.

```sh
node sdk/bench/repair.mjs
node --test sdk/test/repair.test.mjs
```

Each output line gives one move cap and every trial, including leaving the
rules unchanged. Inspect `best.options[0]` for the chosen repair when
`best` is non-null. The other entries in `options` price each distinct
eligible replacement that permits a complete plan. The `blocked` list
accounts for excluded people.

## One change, two kinds of cost

The published shift costs 270. Jo works Door for 100, Alex works Desk for
90 and Dev works Archive for 80. Bea is available. The three permissions
carry separate administrative prices in points. Lower is better. An
authorized qualification changes one eligibility entry and specifies
the worker's wage on that post. All figures are illustrative.

| Permission | Points | No other post may change | One or two other posts may change |
| --- | ---: | --- | --- |
| Leave rules unchanged | 0 | Impossible | Impossible |
| Qualify Dev for Door | 1 | Impossible | Archive is still locked to Dev |
| Release Desk | 4 | Needs one more move | Alex to Door, Bea to Desk. Wages 295 |
| Qualify Bea for Door | 7 | Bea to Door. Wages 275 | Bea to Door. Wages 275 |

If nobody else may move, the least expensive permission costs 7 points.
Allow one more move and the answer changes to 4 points, with wages 20 higher.
This is a policy choice. The experiment minimizes permission price first.
It never adds points to wages. An application that values wage savings more
can inspect every trial and choose differently.

## Why the published roster matters

Consider a different roster. Each of three posts costs 10. A reserve can
take Door for 15. The other two workers can swap posts for 6 each. The
published shift was feasible but suboptimal.

| Other posts allowed to change | Best total | Change from 30 |
| ---: | ---: | ---: |
| 0 | 35 | +5 |
| 1 | 35 | +5 |
| 2 | 27 | −3 |

The two-worker swap never touches Door. A search that follows only the
displaced workers would miss it. The [SDK cover method](coverage.md) has
a different starting condition. It uses the SDK's own optimal assignment,
where an independent improving swap cannot exist.

## Exact scope

The [oracle](../sdk/bench/repair.mjs) accepts a cost matrix with tasks in
rows and workers in columns. `null` forbids a pair. `published` lists the
assigned workers in task order. `target` identifies the post whose worker
disappears everywhere. `maxMoves` counts other posts that change worker.
Each locked post keeps its published worker, including a locked target,
unless the selected permission specifically releases that lock.

The caller lists allowed edits. A release changes one lock. A qualification
opens one previously forbidden pair. Every trial starts from the original
rules and uses zero or one edit. Unlisted changes are forbidden. An
infeasible outcome gives `best: null` even if combining edits could work.

For each possible first worker, a subset dynamic program assigns all other
posts. Each suffix retains a cheapest completion and the number of completions
for **each exact move count**. The used workers determine the next post.
This accounts for disconnected changes and avoids enumerating every
permutation individually. The search can report the minimum required moves
when the cap alone blocks a candidate.

Within a trial, rank by wages, then fewer additional moves, then worker input
order. The plan's `count` includes all valid completions for that candidate
within the cap, including costlier ones. Across trials, compare permission
prices first, prefer leaving rules unchanged on a price tie, then compare
wages and moves. Remaining ties keep the caller's edit order.

The search is exponential, limited to 12 workers, and rejects unsupported
sizes and unsafe integer costs. It models one wave and one absence. It makes
no promises about real-world availability, shift overlap, rest rules or
operator acceptance. This is an independent reference for [further
research](../RESEARCH.md#repair-beyond-an-optimal-anchor). It has no public
SDK or CLI contract.

The [tests](../sdk/test/repair.test.mjs) check the example and the independent
swap, compare the oracle against direct permutations on all 512 three-post,
four-worker eligibility patterns containing a fixed published assignment,
and count 39,916,800 completions for 11 unrestricted posts after one absence.
