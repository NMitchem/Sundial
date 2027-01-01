# First-use test

**Can an agent that has never seen Sundial Live build a working planner with it in five minutes?** This is the open first-use check under [M3](../../../PLAN.md). The cases, prompts, grader and pass rule below were committed before any session ran.

## What each session gets

An empty folder with the packed `sundial-live` tarball, the public docs, one case and a [plain-language request](prompts/). The request never names an engine. The session has shell and file tools and no project instructions, plugins or memory. It writes `plan.mjs`, which reads a case and prints an answer.

| Task | What it asks | Engine that fits | Rule that's easy to drop |
| --- | --- | --- | --- |
| `clinic` | Who can take a sick person's post if one other post may change? | assignment | The sick person can't work elsewhere. |
| `tutors` | Which tutors can a student still choose after a withdrawal? | assignment | Promised pairs stay. A withdrawal can leave no plan at all. |
| `render` | How should an exact budget be split, then a different one? | allocation | Minimums, and budgets that can't be spent. |
| `studio` | Which bookings go ahead once a client insists on one? | schedule | Cleaning time between bookings. |
| `cases` | Who takes which case, then the same without one worker? | assignment | Workers hold several cases, and higher fit is better. |

Each request has three parts: a first plan, a changed plan and a question whose answer on the shown case is "impossible".

## How it's scored

[`tasks.py`](tasks.py) enumerates every plan and has no Sundial code in it. It checks the plan that came back, not only its total, and accepts any tied plan. It also runs the script on 20 held-out cases that the session never sees.

**A session passes** if it names the right engine within 30 seconds, and its script, as it stood at five minutes, uses the package and gets all three parts of the shown case right. **The test passes** if at least four of five sessions pass. Held-out misses don't change that result. Each one is listed, because it usually means a dropped rule.

**Comparison.** The same five requests also go to sessions that get [HiGHS](https://github.com/ERGO-Code/highs-js) instead, and may write their own algorithm. Compare correctness on held-out cases, time and cost. If they do as well, say so.

## Result, January 1, 2027

**Not passed. Two of five sessions met the rule, and it needs four.** Revision `a9dd93a`, Claude Sonnet 5.6, one session per task and arm. The [raw rows](results/2027-01-01.json) are in the repository.

| Task | Sundial: engine named | Session | Cost | Without Sundial: session | Cost | How it was solved |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| `clinic` | 19.8 s | 106 s | $0.16 | 75 s | $0.11 | HiGHS |
| `tutors` | never | 72 s | $0.15 | 54 s | $0.08 | Own matching |
| `render` | never | 74 s | $0.15 | 49 s | $0.08 | Own dynamic program |
| `studio` | 17.7 s | 68 s | $0.10 | 50 s | $0.07 | Own search |
| `cases` | never | 64 s | $0.14 | 90 s | $0.08 | Own min-cost flow |

- **Every script was right.** All ten got the shown case and all 20 held-out cases. Nobody dropped a rule, including cleaning time, minimums and workers who hold several cases.
- **The misses are about naming, not building.** Three sessions skipped the `MODEL:` line. The engine first appears in their code at 29.0, 30.2 and 30.6 seconds. Counting those would give three of five, which still fails.
- **Sundial didn't help on these tasks.** The sessions without it had a lower median time (54 s against 72 s) and a lower total cost ($0.42 against $0.70). Four of the five ignored HiGHS and wrote a short exact algorithm, then checked it by brute force.
- **Sundial scripts were shorter** in four of five tasks. The sessions spent the difference reading docs.

One session per cell can't settle the size of the gap. It does show that a capable agent can write a correct one-shot planner for a small, single-structure problem without this package. Speed on repeated edits, large inputs and portable proofs weren't tested here.

## What it can't show

- The sessions are one vendor's model, run by the people who built Sundial. That isn't outside adoption.
- The prompt tells the session to use the package. It doesn't test whether an agent would find or choose it.
- The cases are small and were written with the three engines in mind. They can't show coverage of real problems.
- One session per task and arm can't separate a close difference from chance.

## Run it

From the repository root with Node 22+, Python 3 and a signed-in `claude` command. This spends tokens, capped at $1 a session.

```sh
(cd sdk && npm ci && npm run build)
node sdk/bench/first-use/run.mjs /tmp/first-use-sundial
node sdk/bench/first-use/run.mjs /tmp/first-use-highs --arm highs
```

The [reference solutions](reference/) answer every case correctly and show what a short integration looks like. To grade one, copy it into a project that has the package installed and run `python3 tasks.py grade clinic path/to/clinic.mjs`.
