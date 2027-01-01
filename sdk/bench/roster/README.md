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

## First result, January 1, 2027

Revision `a9b44b8`, Apple M4 Pro, Node 24.13.1, HiGHS 1.16.1 Wasm. All three predictions held. [Raw rows](results/2027-01-01-ward32-first.json).

| Milliseconds over 36 cases | p50 | p95 | Max |
| --- | ---: | ---: | ---: |
| Build the model and find the cheapest repair | 5.2 | 17.4 | 18.2 |
| Price every nurse, with plans and proofs | 70.1 | 637.7 | 663.9 |
| Check all of those plans and proofs | 10.2 | 55.5 | 64.0 |
| **Total** | **90.4** | **694.9** | **699.6** |
| Without reuse, one new model per nurse (one run, no checks) | 268.8 | 2,495.8 | 2,942.3 |
| For one lost shift, price every nurse taking it (no checks) | 19.1 | 58.3 | 65.6 |

- **All 36 costs and nurse counts match the published table.** Only the counts can be compared, because the table doesn't list each nurse.
- **Every price has a whole-month plan that passes the checker.** Of 1,141 answers, 1,130 also have a proof. The other 11 rest on HiGHS's integer search alone.
- **All 12,231 lost-shift questions were settled.** The checker accepted 10,635 plans with proofs and 290 proofs that the swap is impossible. In the other 1,306 the nurse was away that day.
- **Fractions cause the slow tail.** 121 answers needed the integer search, and it took about 80% of the time. In 110 of them the linear bound already equalled the best price.

This needed no specialized method. It is a few hundred lines over a general solver.

## Second version, fixed before the 19-nurse ward was run

When the linear answer has fractions, pin the likeliest shift and solve again, as long as the cost stays at the bound. Only then use the integer search. This was tuned on the 32-nurse ward, so the 19-nurse ward is the test. Its 32 cases had been converted but never solved.

**Predicted for 19 nurses.** All 32 cases match the published table. At least 95% of answers come with a proof. Repairing and pricing every nurse is at least 2× faster at p95 than without pinning, in the same run. The total stays under 300 ms at p95.

```sh
node bench/roster/run.mjs --ward 19
```

## Second result, January 1, 2027

Revision `5c1ba8f`, same machine. All four predictions held for the 19-nurse ward. Raw rows for [19 nurses](results/2027-01-01-ward19.json) and [32 nurses](results/2027-01-01-ward32.json).

| Milliseconds, p50 / p95 | 19 nurses, held out | 32 nurses, tuned on |
| --- | ---: | ---: |
| Build the model and find the cheapest repair | 2.4 / 4.3 | 4.9 / 8.5 |
| Price every nurse, with plans and proofs | 13.6 / 48.5 | 28.7 / 151.5 |
| Check all of those plans and proofs | 2.5 / 5.4 | 8.1 / 34.6 |
| **Total** | **19.6 / 57.4** | **53.0 / 189.3** |
| One nurse, one question | 0.4 / 3.3 | 0.7 / 5.4 |
| Without pinning, repair and prices (one run, no checks) | 88.8 / 278.0 | 60.6 / 388.2 |
| Without reuse, prices only (one run, no checks) | 96.3 / 218.8 | 176.0 / 374.8 |

- **All 68 costs and nurse counts match the published table.**
- **Answers with a proof:** 592 of 605 for 19 nurses, 1,130 of 1,141 for 32. The rest rest on integer search alone.
- **Reuse against a new model per nurse:** 4.5× at p95 on one ward and 2.5× on the other. M5 asks for 3×, so count it as unmet.
- **Don't credit pinning with the whole drop from 695 ms.** The machine was quieter in the second run. The row without pinning comes from the same run and is the fair comparison.

### A hole in the checker, closed the same day

`checkProof` only looked at the size of its final total. JavaScript can't add whole numbers past 2^53 exactly, so a proof with huge weights could round on the way and still end on a small number. We forged one. On a one-day ward where the cheapest repair costs 2, it "proved" that nothing under 12 exists.

Now it also adds up the size of every part, and refuses the proof with `range` if that total can't be exact. A test forges 10,000 of these. We ran both wards again with the stricter checker, for all three experiments on this page. It refused none of HiGHS's own proofs, and every result came out the same.

## What would have to change? Fixed before the 32-nurse ward was run

This is the first test of [M6](../../../PLAN.md). We built it on the 19-nurse ward and held back the 32-nurse one. Before this was fixed we had looked at two things on that ward: the published prices, and which rule blocks a nurse from taking a lost shift.

For each published incident, [`changes.mjs`](changes.mjs) asks three things.

1. **Is a full repair worth it?** Compare it with direct replacement, where only people who are off on a day someone is lost may change.
2. **What does each "no" cost?** Draw one person from the current plan at random. They decline that day, every earlier refusal stands, and the plan is priced again. Go on until no repair is left.
3. **What would bring one back?** Find the best single change of each kind: ask one person again, one extra shift, one extra day in a row, or one shift left short. Kinds are never compared on price, because we have no defensible price for any of them.

[`general.mjs`](general.mjs) answers the third question with a separately written integer model. The refusals and swaps published with the study are checked too.

**It passes** if every published price matches, every plan is legal, the general model never disagrees, at least 95% of the claims in the third question check out without a solver, and a full repair beats direct replacement at least once.

**Predicted for 32 nurses.**

- A full repair beats direct replacement on a quarter to a half of incidents. It was 20 of 32 on the smaller ward.
- Asking the right person again always brings a repair back. Going back to the first person asked is as good in fewer than half.
- An extra shift or an extra day in a row never helps once people have refused. Leaving a shift short always does.

```sh
node sdk/bench/roster/changes.mjs 32 --out /tmp/changes-32.json
```

### Result, January 1, 2027

Revision `3fb9ea7`. Raw rows for [19 nurses](results/2027-01-01-changes19.json) and [32 nurses](results/2027-01-01-changes32.json). **It passes, and the first prediction was badly wrong.** On the larger ward a full repair beat direct replacement once in 36 incidents, not a quarter to a half of the time.

| | 19 nurses, built on | 32 nurses, held out |
| --- | ---: | ---: |
| Published refusals and swaps that match | 311 of 311 | 492 of 492 |
| Incidents where direct replacement can't work | 7 of 32 | 1 of 36 |
| Incidents where it works but costs more | 13 of 32 | 0 of 36 |
| Refusals priced, all with a proof | 489 | 1,212 |
| Refusals that left the price unchanged | 302 | 1,028 |
| Median refusals before no repair was left | 12.5 | 28 |
| Incidents where asking one person again restores a repair | 31 of 31 | 36 of 36 |
| Going back to the first person asked: as cheap, dearer, no repair | 8, 5, 18 | 16, 4, 16 |
| Going back to the last person asked: as cheap, dearer, no repair | 4, 27, 0 | 12, 24, 0 |
| Incidents where one extra shift or day in a row helps | 0 | 0 |
| Incidents where leaving one shift short helps | 31 of 31 | 36 of 36 |

- **The general model agreed on all 268 claims,** and all 268 checked out without a solver.
- **On a large ward, just ask someone who's free.** With 32 nurses there was nearly always a legal one at the lowest price. Our direct replacement picks the best legal person, so a dispatcher working by hand may do worse.
- **Who to go back to is the useful answer.** Returning to the first person asked failed outright in 34 of 67 stuck incidents. Returning to the last always works, because theirs was the refusal that broke it, but it cost more than the best choice in 51.
- **The refusals are simulated.** Nobody declined anything. An earlier version always had the earliest person decline, and there going back to the first person was as good in 30 of 31. The order matters that much.
- **Some requests can't be unlocked.** On both wards, all 436 single nurses who couldn't take a lost shift were blocked by rest after a shift already worked. We offer no change to that rule.

## What would make the choice you prefer the best one? Fixed before the 32-nurse ward was run

This is the third question in [M6](../../../PLAN.md). Somebody wants a particular nurse on a shift, and the cheapest repair uses somebody else. **How far would prices have to move before their choice is the best one?**

There are two answers. At the first step their choice *ties*, so some cheapest repair makes it. At the second it's *needed*, so every cheapest repair does.

[`preferred.mjs`](preferred.mjs) draws up to four nurses per incident. Each could take a shift the absence leaves short, but costs more than the best plan. It moves one kind of price at a time, in twelfths of the study's prices:

| Price that moves | Range |
| --- | --- |
| That nurse, that day | Down to free |
| That nurse, every day | Down to free |
| Everyone's days off | Down by 2 or up by 3 |
| Everyone's weekends | Down by 1 or up by 3 |

[`prefer.mjs`](prefer.mjs) solves a few steps and settles the rest. Each plan's price moves in a straight line, so the cheapest price can't dip below the line between two solved steps. `checkPrefer` confirms every step from that, without a solver.

**What it has to beat.**

- *Subtract.* For one price on one day, compare the plan with the nurse to the plan that leaves their day alone. The gap is the answer. This uses questions we already had.
- *Cross two plans.* Take today's plan with the nurse and today's plan without, and find where their prices meet.
- *Solve every step.* Ask both questions at each step on the same live model. Always right, but slower.

**It passes** if the general model never disagrees, at least 95% of answers check out without a solver, crossing two plans is wrong on at least 1 in 10 of the questions about one nurse's prices, and the search is at least 2× faster at p95 than solving every step. If crossing is good enough, we drop the search and write down the recipe.

**Predicted for 32 nurses,** after building on the 19-nurse ward, where the two wrong rates were 29 of 124 and 0 of 124:

- Crossing two plans is wrong on 1 in 10 to 1 in 4 of the questions about one nurse's prices.
- Subtracting is right on every question about one day.
- Moving everyone's days off or weekends makes the choice best in under 5% of questions. It was 7 of 496.
- Search and check together take under 500 ms at p95.

We had already run other questions on this ward. None of them moved a price.

```sh
node sdk/bench/roster/preferred.mjs 32 --out /tmp/preferred-32.json
node sdk/bench/roster/preferred.mjs 32 --time
```

### Result, January 1, 2027

Revision `8989962`. Raw rows for [19 nurses](results/2027-01-01-preferred19.json) and [32 nurses](results/2027-01-01-preferred32.json). **It passes, and all four predictions held.**

| | 19 nurses, built on | 32 nurses, held out |
| --- | ---: | ---: |
| Questions, all agreeing with the general model and checked without a solver | 744 | 834 |
| One nurse, one day: a lower price makes them best | 66 of 124 | 65 of 139 |
| One nurse, one day: subtracting is right | 124 of 124 | 139 of 139 |
| One nurse, every day: a lower price makes them best | 87 of 124 | 97 of 139 |
| One nurse, every day: crossing two plans is wrong | 29 of 124 | 33 of 139 |
| Everyone's days off or weekends: a new price makes the nurse best | 7 of 496 | 0 of 556 |

| Milliseconds, p50 / p95 | 19 nurses | 32 nurses |
| --- | ---: | ---: |
| Search | 6.9 / 20.1 | 12.3 / 41.6 |
| Check | 3.5 / 10.8 | 7.5 / 69.5 |
| Both | 10.6 / 29.7 | 20.6 / 102.1 |
| Solve every step, no check | 29.0 / 101.1 | 56.2 / 254.7 |

- **For one price, subtract.** It needs two questions we already had and was right every time. There's nothing to add to the library for it.
- **For several prices, two plans aren't enough.** On the larger ward, crossing them was wrong on about 1 in 4. In 14 of those 33 it named a price that would do when none would. In 7 it found none when there was one.
- **The study's weights hardly matter here.** We can't defend what a weekend or a day off costs. Within the ranges we tried, getting one of them wrong almost never turned a dearer nurse into the best choice.
- **Often no price will do.** In 74 of 139 cases on the larger ward, the nurse still wasn't best with that day free.
- **The search is 6× faster at p95 than solving every step** on the larger ward, or 2.5× with the check included. Most questions took two solves. The machine was busy with other work, so compare the rows with each other and not with the tables above.
- **Nobody asked for these nurses.** We drew them at random. A real preference may fall on people who are closer to best, or further from it.

## What it can't show

- The absences are published test cases on two wards from one hospital. The prices of changing a day are the study's, not a manager's.
- "Could change a day" includes changes that don't help anybody. A dispatcher is more likely to ask who can take a particular lost shift.
- We moved one kind of price at a time. Two weights that are both wrong could still change the answer.
- Soft preferences, several skills, part shifts and agreements between staff are missing.
- The published times come from another computer and return bounds without plans, so they can't be divided by these.
