# Who can cover a sick call?

On the **Balanced** synthetic rota, 22 of 66 absences could be covered directly.
Allowing one other post to change raised that to 61. Two changes covered all 66.
On the **Tight** rota the same two-change policy covered only 19. The value of
moving people depends on how many qualified workers are available.

Each query starts from a complete minimum-cost assignment. `plan.cover(post, k)`
removes the post's current worker from the whole plan, keeps the other locked
posts fixed, and prices every possible replacement. The limit counts **other
posts that change worker**. Each result includes a complete assignment, its
extra cost, and the chain of moves. The query leaves the published plan intact.

## Try one absence

From the repository root, install the SDK development dependencies and run the
[benchmark](../sdk/bench/cover.mjs).

```sh
cd sdk
npm ci
npm run build
node bench/cover.mjs
```

The following example uses the same [fixture](../sdk/bench/roster.mjs).
Run it as an ES module in `sdk/` after the build.

```js
import { assignment } from "sundial-live";
import { roster, scenarios } from "./bench/roster.mjs";

const data = roster(scenarios[1]);
const plan = assignment(data);
for (const i of data.closed) plan.lock(String(i), String(i));

for (const k of [0, 1, 2, data.tasks.length - 1]) {
  const options = plan.cover("1", k);
  console.log(k, options.length, options[0]?.extraCost, options[0]?.moves);
}
```

Worker 1 is absent from post 1. The published cost for the whole wave is
$7,405.50. No reserve qualifies for post 1 directly.

| Other posts changed, at most | Possible replacements | Cheapest chain of workers | Extra cost | Whole wave |
| --- | ---: | --- | ---: | ---: |
| 0 | 0 | No cover | — | — |
| 1 | 2 | 13 → 77 | $31.04 | $7,436.54 |
| 2 | 4 | 10 → 41 → 77 | $28.11 | $7,433.61 |
| Unlimited | 4 | 10 → 41 → 77 | $28.11 | $7,433.61 |

With two changes allowed, worker 10 takes post 1 (+$14.51), worker 41 takes
post 10 (+$7.02), and reserve 77 takes post 41 (+$6.58). The second change
saves $2.93 compared with the cheapest one-change repair. A dispatcher can
weigh that saving against the disruption.

## What changed across rotas?

Each fixture has 72 simultaneous posts. Workers 0–71 each have one home post
where they are uniquely cheapest. The other workers are reserves. Six posts
are closed to changes (0, 12, 24, 36, 48 and 60). The 66 trials remove one
of the remaining workers at a time, always from the same initial plan.

The generator uses a fixed random stream per post. Each non-home pairing
qualifies if its draw falls below the scenario threshold. The three fixtures
share the draws for workers they have in common. Base costs are $100–$106
per post, and each eligible non-home pairing adds $3–$27.99. These are
illustrative costs in integer cents.

| Rota | Reserves | Eligibility threshold | Eligible pairs including home |
| --- | ---: | ---: | ---: |
| Tight | 2 | 3% | 235 of 5,328 |
| Balanced | 6 | 7% | 463 of 5,616 |
| Flexible | 18 | 13% | 910 of 6,480 |

**Covered** counts absences with at least one full repair. **Choices** sums
the distinct replacement people offered per absence. The same worker may
qualify in multiple separate trials. **Mean premium** averages the cheapest
repair only over covered absences. It can increase as newly repairable cases
enter the average. For the same absence, more allowed moves can only maintain
or reduce the best price.

| Rota | Max other moves | Covered | Choices | Mean premium | p50 ms | p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Tight | 0 | 2/66 | 2 | $20.63 | 0.0034 | 0.0139 |
| Tight | 1 | 9/66 | 9 | $31.71 | 0.0176 | 0.0553 |
| Tight | 2 | 19/66 | 23 | $41.77 | 0.0319 | 0.0558 |
| Tight | Unlimited | 60/66 | 120 | $70.41 | 0.1507 | 0.2752 |
| Balanced | 0 | 22/66 | 25 | $14.07 | 0.0035 | 0.0120 |
| Balanced | 1 | 61/66 | 131 | $21.40 | 0.0213 | 0.0373 |
| Balanced | 2 | 66/66 | 306 | $20.73 | 0.0432 | 0.0738 |
| Balanced | Unlimited | 66/66 | 325 | $20.30 | 0.0953 | 0.1472 |
| Flexible | 0 | 59/66 | 141 | $11.69 | 0.0061 | 0.0110 |
| Flexible | 1 | 66/66 | 664 | $9.65 | 0.0340 | 0.0659 |
| Flexible | 2 | 66/66 | 722 | $9.57 | 0.0560 | 0.0883 |
| Flexible | Unlimited | 66/66 | 722 | $9.55 | 0.1137 | 0.1675 |

Unlimited uses 71, the largest possible number of other posts. Measurements
come from one local run with Node 26.15.1 on an Apple M5 Pro, arm64. After
one warm-up pass, each row reports nearest-rank percentiles over five passes
of 66 calls. Each timer covers the full SDK query, including verification
and the complete plan for each replacement. Fixture generation, initial
assignment, locking, external checks and rendering are excluded.

## Validation and limits

The benchmark independently enumerates all legal chains for zero, one and
two moves. For the unrestricted case it searches backward from reserves
using a shortest-path algorithm. This works on these fixtures because every
change away from a home post costs more, so an unrelated cycle cannot improve
a repair. Every timed answer must match the independently calculated people,
prices and minimum move counts. The benchmark also checks each returned
assignment, lock, absence, chain and total. The [small exhaustive tests](../sdk/test/cover-oracle.test.mjs)
exercise more general costs and eligibility patterns.

These fixtures model **one absence in one wave** of assignments. Multi-day
shift scheduling would also need rest rules, overlapping shifts, travel,
overtime and other constraints. The benchmark assumes that eligible workers
accept a move. Real standby rates and acceptance data could change the results
substantially. It does not estimate a customer's actual savings.
