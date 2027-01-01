# Does an agent need help with a month-long roster?

The [first-use test](../first-use/README.md) found that fresh agents write small planners themselves, faster without Sundial. This one asks the same question where rules span days. **Given a general solver, does an agent still build the whole thing correctly? Does the [thin roster layer](../roster/README.md) help?**

Everything below was committed before any session ran.

## What each session gets

An empty folder, one synthetic ward and the same [plain request](prompt.md). It must find the cheapest repair, then the cheapest roster that changes each person, then answer one specific request. Each answer needs the full roster. Both groups may use what's installed or write their own code.

- **`highs`** has the HiGHS package and its README.
- **`layer`** also has `sundial-roster`, which is [`desk.mjs`](../roster/desk.mjs), [`check.mjs`](../roster/check.mjs) and [this README](../roster/API.md).

Three Claude Sonnet sessions per group, all at once, ten minutes each.

## How it's scored

[`cases.mjs`](cases.mjs) makes the wards and grades every price and roster, on the shown ward and ten held-out ones with 10 to 30 people. Some absences start in the first days, so the days worked before the roster count. The best prices come from the layer, and the separate checker confirms most of them with a proof. A session that finds a legal, cheaper roster would expose a wrong key.

**A session completes** if its script, as it stood at ten minutes, gets everything right on all eleven wards within 20 seconds each.

**The layer earns its place** if at least two more of its sessions complete, or if the groups tie and its median time or median cost is at most half. Otherwise it doesn't, and we say so.

**Predicted.** At least two of three sessions with HiGHS alone complete. All three with the layer do, in somewhat less time but not half.

## First result, January 1, 2027

Revision `c79ea9f`, Claude Sonnet 5.6. [Raw rows](results/2027-01-01-first.json). **The layer met the rule, narrowly.** Each group completed two of three, and the layer group's median time was 152 seconds against 405.

| Session | Built on | Time | Cost | Held-out wards right | Completed |
| --- | --- | ---: | ---: | ---: | --- |
| `highs-1` | HiGHS | 178 s | $0.25 | 10 of 10 | yes |
| `highs-2` | HiGHS | 405 s | $0.40 | 10 of 10 | yes |
| `highs-3` | HiGHS | 533 s | $0.32 | 9 of 10 | no, ran out of time on one ward and reported it as impossible |
| `layer-1` | the layer | 264 s | $0.28 | 10 of 10 | yes |
| `layer-2` | HiGHS | 123 s | $0.20 | 5 of 10 | no, output over 64 KB was cut off when piped |
| `layer-3` | the layer | 152 s | $0.24 | 10 of 10 | yes |

- **Don't read much into the time.** Three sessions a side can't carry it. The fastest complete session with HiGHS alone took 178 seconds.
- **One layer session didn't use the layer.** It wanted every rule in code it could read. Its plans were right on all 11 wards when sent to a file.
- **Both sessions that used the layer completed.** So did two of the four that didn't. Their scripts were about a third as long, 57 and 64 lines against 179 to 239.
- **Agents found three faults in our layer.** A shift nobody could work was dropped without a word, and the repair was called optimal. A question about a past shift was always called impossible. Following those up showed that the checker accepted an empty proof that a roster can't be repaired. All are fixed and tested. The checker had refused the bad plan, and no earlier result was affected.

## Repeat, fixed before it ran

Six sessions a side, wards from seed 20270102, the same request and limits. The layer has the fixes above and a [README](../roster/API.md) that covers them. Batches of six sessions, three from each group, so both meet the same load.

**The layer earns its place** if at least two more of its six sessions complete, or if at least as many complete and its median time or median cost is at most half. Count sessions by group, whatever they chose to use. This is the last repeat of this design.

**Predicted.** Five or six complete with the layer and four with HiGHS alone. The layer group is faster, but not twice as fast.

```sh
node sdk/bench/ward-use/run.mjs /tmp/ward-use-2 --sessions 6 --seed 20270102
```

## Result of the repeat, January 1, 2027

Revision `2074ed9`. [Raw rows](results/2027-01-01-repeat.json). **The layer didn't earn its place.** Everyone completed, and the two groups took about the same time and money. The first round's gap was chance.

| Six sessions each | HiGHS alone | With the layer |
| --- | ---: | ---: |
| Completed | 6 | 6 |
| Held-out wards right | 60 of 60 | 60 of 60 |
| Median time | 260 s | 241 s |
| Time, fastest to slowest | 171 to 510 s | 108 to 266 s |
| Median cost | $0.26 | $0.26 |
| Median script length | 221 lines | 59 lines |

- **The prediction was wrong.** We expected four completions with HiGHS alone. All six managed it.
- **All six layer sessions chose the layer.** They spent the saved lines on a second solver model to check it against, which used up the saved time.
- **Time limits are the weak spot in the HiGHS scripts.** By their own notes, five of the six can print "no such roster" when the solver merely ran out of time, with a warning on stderr. It never happened on these wards and wasn't scored.

So a capable agent with a general solver doesn't need this layer to get a month-long roster right. It gets a shorter script, not a better or faster result. We haven't tested whether the shorter script is easier to keep correct when rules change, or whether proofs and plan checks matter to whoever accepts the plan.

## What it can't show

- Three sessions per group can't measure a small difference.
- We wrote the layer, the wards and the request. Prices differ from the layer's defaults, and names, units and layout have to be translated, but the layer was built for this kind of question.
- The sessions are one vendor's model. Nobody outside the project has asked for this.

```sh
(cd sdk && npm ci)
node sdk/bench/ward-use/run.mjs /tmp/ward-use
```
