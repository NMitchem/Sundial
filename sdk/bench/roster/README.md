# Who else could be asked, on a real month?

A nurse calls out. The roster covers 28 days, with night shifts that can't be followed by early ones, limits on days in a row and a cap on shifts per contract. **For every other nurse, what would it cost to change one of their days, and what does the whole repaired roster look like?**

This is the first test under [M5](../../../PLAN.md). Sundial's assignment model can't express rules that span days, so this experiment puts a thin layer over HiGHS. It has no SDK or command contract.

- [`desk.mjs`](desk.mjs) keeps one linear program alive and changes one bound per question. When the answer isn't whole numbers it falls back to an integer program.
- [`check.mjs`](check.mjs) judges each plan and proof from the roster alone, in whole numbers. It shares no code with the layer or the solver.
- [`fetch.mjs`](fetch.mjs) downloads the 36 public Lisbon cases with 32 nurses. They have no stated licence and contain first names, so names become numbers and the files stay out of Git.

## Measurement, fixed before the first full run

**Workload.** All 36 cases. Ask the question for every nurse who has an open day. Then, for each lost shift, ask what it costs for each nurse to take it.

**Correctness.** Costs and the number of nurses who cost more must match the [published table](published.json). Every plan must pass the checker. A proof must reach the exact price, otherwise the row counts as "from search".

**Timing.** Build and first repair, then every nurse, then every check. One warm-up, five runs, median per case, then percentiles over cases.

**Comparison.** The published method bounds the cost for each nurse and returns no plan. Its p95 was 214 ms on another computer, so the two times can't be divided. The same layer without reuse, one new model per nurse, runs on the same machine.

**Predicted.** All 36 cases match. At least 95% of answers come with a proof. Every nurse priced, planned and checked in under 1 second at p95. Nobody who runs a roster has agreed a deadline yet, so meeting that number doesn't graduate M5.

```sh
cd sdk && npm ci
node bench/roster/fetch.mjs
node bench/roster/run.mjs
node --test test/roster.test.mjs
```
