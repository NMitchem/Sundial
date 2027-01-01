# sundial-roster, experimental

Questions about one disrupted staff roster. It finds the cheapest repair that follows every rule, then prices further questions on the same model. Each answer is a whole roster, and most carry a proof. HiGHS does the search. Everything runs locally.

```js
import { Desk, checkPlan, checkProof } from "sundial-roster";

const desk = new Desk(roster);      // one model, kept alive
desk.repair();                      // the cheapest repair
desk.involve(2);                    // the cheapest repair that changes one of nurse 2's days
desk.take(2, 9, 0);                 // the cheapest repair in which nurse 2 works shift 0 on day 9
desk.refuse([[2, 9], [4, 9]]);      // the cheapest repair that leaves those [nurse, day] pairs alone
desk.answer({ avoid: [2, 9, 0] });  // the cheapest repair in which nurse 2 doesn't work shift 0 on day 9
desk.reprice(price);                // ask the next questions at other prices, on the same model
desk.dispose();
```

## The case

People, days and shifts are numbered from 0. A day is a shift number, or `null` for a day off.

| Field | Meaning |
| --- | --- |
| `days` | Length of the roster. |
| `shifts` | Names of the shifts. Only the count matters. |
| `forbidden` | Pairs `[a, b]`. Nobody works `b` the day after `a`. |
| `need[day][shift]` | The fewest people who must work it. |
| `nurses[n]` | `maxRun` days worked in a row. `maxShifts` in total, including `worked` before day 0. `run` is the days worked in a row just before day 0, and `last` is the shift on the final one, or `null` when `run` is 0. |
| `roster[n][day]` | The published roster. It may already break `need` because of the absence, but should follow each person's own rules. |
| `from` | Optional. The first day that can still change. Without it, that's the first absence. |
| `absent` | Pairs `[n, day]`. None before `from`. Can be empty if you give `from`. |
| `price[n][day]` | Optional whole number, 0 or more. What it costs to change that day in any way. Without it, a worked day costs 1, a day off costs 2 and a weekend adds 1, with day 0 a Monday. |

Days before `from` are past and never change. A day someone is absent costs nothing. A malformed case throws a `TypeError`.

## The answer

`{ status: "optimal", cost, roster, how, proof }` or `{ status: "impossible", how, proof }`. An impossible answer has no proof when `how` is `"absent"`, `"past"` or `"search"`, which means the solver looked and found nothing. `cost` is the full price of that repair. Subtract `desk.repair().cost` for the extra.

`checkPlan(roster, answer.roster, question)` walks the plan day by day and returns its price, or throws the first broken rule. `checkProof(roster, question, answer.proof)` returns a price no legal repair can beat. For an impossible answer, add `true` as a fourth argument and it returns whether the proof rules the question out. Use `{}`, `{ involve: n }`, `{ take: [n, day, shift] }` or `{ avoid: [n, day, shift] }` as the question. Add `keep: [[n, day], …]` to any of them for days that must stay as published. Neither uses the solver. Both throw `range` rather than add numbers too large to add exactly.

## When nothing works

`unlock(roster, desk, question, edits)` from `unlock.mjs` finds the cheapest single change that makes an impossible question possible. You list the changes you would allow, each with a whole-number `price` and one of these:

| Change | Meaning |
| --- | --- |
| `askAgain: [n, day]` | Drop that pair from `keep`. |
| `extraShift: n` | One more shift in total. |
| `extraDayInARow: n` | One more day in a row. |
| `leaveShort: [day, shift]` | One person fewer on that shift. |

It never changes a rule you didn't list, and there is no edit for the rest rule. Between equally priced changes it picks the one with the cheapest repair. It never adds your price to the repair's. The answer is `unlocked` with the change and the repair, `possible` if nothing had to change, or `impossible`. `checkUnlock(roster, question, edits, result)` confirms that no cheaper change on your list would do, without the solver. It throws `unproved` when the evidence falls short.

## When you'd rather have somebody else

You want nurse 2 on a shift, and the cheapest repair uses nurse 5. How far would prices have to move?

**If only nurse 2's price for that day can move, subtract.** Take the cost of `take(2, day, shift)` and subtract the cost of `refuse([[2, day]])`. Lower the price by that much and nurse 2 ties for best. One more and every cheapest repair uses them. It fails in two cases: the gap is more than the price itself, or some other change to nurse 2's day is cheaper.

**If several prices move together, ask.** Subtracting can be wrong here, because the cheapest plans change as the prices do.

```js
import { prefer } from "./prefer.mjs";

const change = { days: [[2, 9], [2, 10], [2, 11]], step: -1, most: 3 };
const result = prefer(roster, { take: [2, 9, 0] }, change);
checkPrefer(roster, { take: [2, 9, 0] }, change, result);
```

The listed days get cheaper (`-1`) or dearer (`1`) together, one unit a step, for at most `most` steps. No price falls below 0. Prices are whole numbers, so multiply them all by 12 first if you care about halves, thirds and quarters.

| Field | Meaning |
| --- | --- |
| `best` | The first step at which some cheapest repair makes your choice. `null` if none does. |
| `needed` | The first step at which every cheapest repair does. `null` if none does. |

A choice no legal repair allows comes back as `impossible`, whatever the prices. Add `keep` to the question for days people have refused. `checkPrefer` confirms both steps and rules out every smaller one without the solver. It throws `unproved` when the evidence falls short. Going past `needed` can undo it, because another plan may gain more from the same change. Ask again at the prices you settle on.

A rule that isn't in the table isn't checked. Add it to your own check before you act on a plan.
