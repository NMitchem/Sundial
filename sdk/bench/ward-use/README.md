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

## What it can't show

- Three sessions per group can't measure a small difference.
- We wrote the layer, the wards and the request. Prices differ from the layer's defaults, and names, units and layout have to be translated, but the layer was built for this kind of question.
- The sessions are one vendor's model. Nobody outside the project has asked for this.

```sh
(cd sdk && npm ci)
node sdk/bench/ward-use/run.mjs /tmp/ward-use
```
