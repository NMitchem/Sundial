# Does a faster start matter inside an agent's tool call?

The [Rust command](../../../crates/sundial-live/README.md) answers a full repair request about 27 ms sooner than the Node one when each starts fresh. We timed that from a script. Agents don't call it from a script. They call it through a host that starts a shell, collects the output and hands it to a model that then has to reply. **Does the head start survive that, and is it worth porting more of Sundial to Rust for?**

Everything below was committed before the counted run.

## The test

The host is Claude Code. Each fresh Claude Sonnet session gets a list of shell commands and runs them one at a time. All of them read the same request, the Balanced case with 72 posts, 78 workers, six locks and every replacement for one post. They come in random order within each round.

| Command | What it does |
| --- | --- |
| `rust` | Starts the Rust command. |
| `node` | Starts the Node command. |
| `resident` | Asks a Node command that's already running, through a socket. |
| `nothing` | Copies the request. This is what the host costs by itself. |
| `late` | Waits 300 ms, then does the same as `node`. |

Three sessions, six rounds each, 18 calls per command. We time each call from the moment the host reports it to the moment it reports the result. A **step** is the call plus the agent's reply, up to its next call. A call counts only if it was the planned command, was made alone and left the right answer in its file.

`late` is there to test the stopwatch. **If it doesn't read 200 to 400 ms slower than `node`, or if under 90% of calls count, the run is void.**

## The rule

**Rust's speed earns more porting if it shortens the median step by at least 10% compared with Node.** We take the difference between the two median calls and divide it by the median step. If it falls short, we stop porting for speed. The crate stays, and CI keeps it in agreement with the SDK. It grows only for someone who can't run Node or whose program is already Rust, which is what the [plan](../../../PLAN.md) asks for anyway.

Three choices favor Rust. The agent is told not to think or comment between calls, so steps are about as short as they get. Answers go to a file, so the model doesn't spend time reading them. The commands are approved in advance, so the host doesn't stop to check them.

**Predicted.**

1. Outside the agent, Rust answers 25 to 60 ms sooner. The machine is busy, so both are slower than on our earlier runs.
2. Inside it the saving is about the same, and under 5% of a step.
3. The host takes longer to run `nothing` than Rust takes to answer.
4. `resident` comes within 15 ms of `rust`.

## Result, January 1, 2027

Revision `bea89ce`, Claude Code 2.1.358 with Claude Sonnet, on an Apple M4 Pro. [Raw rows](results/2027-01-01-claude-code.json). **Rust's speed doesn't earn more porting.** It answers 48 ms sooner inside a tool call, which is 2.8% of a step. The rule asked for 10%.

| 18 calls each | p50 | p95 |
| --- | ---: | ---: |
| `nothing` | 48 ms | 73 ms |
| `rust` | 50 ms | 117 ms |
| `resident` | 55 ms | 153 ms |
| `node` | 98 ms | 123 ms |
| `late` | 414 ms | 506 ms |
| A whole step | 1,695 ms | |

The run counts. All 90 calls were as planned and left the right answer, and `late` read 316 ms slower than `node`. Resampling the calls puts the saving between 43 and 56 ms.

- **All four predictions held.** Started from a script at the same load, Rust answers in 5.8 ms and Node in 52.5, a gap of 47.
- **The saving is real and too small to matter here.** Rust costs about as much as doing nothing. But the agent then takes 1.6 seconds to reply, with nothing to think about.
- **Keeping Node running saves nearly all of it.** `resident` came within 5 ms of `rust`, without a second implementation.
- **Permission checks can cost far more than either.** See the first pilot below.

So we stop porting for speed. The crate stays as it is.

**What it doesn't show.** One host, one model, one machine with a load average of 46 to 58, and $0.27 of sessions. A host without Node is a different case. There the Rust command is a 0.8 MB file and Node is 119 MB. So is a program that calls Sundial thousands of times without a model in between.

## What we knew already

Three pilots of five calls shaped this. They aren't counted.

- In auto mode the host checks commands itself before running them. Three of the five calls took 2.1 to 7.8 seconds, which hid everything else, including the 300 ms pause. We approve the exact commands instead. An unplanned command is refused, and we checked that.
- The first try at approving them refused all five, because it didn't cover writing to a file.
- The first call of a session took 1.8 seconds whatever it ran, so each session now starts with a warm-up we don't count.

So we already expect the answer. A whole Node run takes about 55 ms here, and a step takes well over a second. The run is to measure the size of it and to check that the host doesn't stretch the difference.

```sh
cargo build --release --locked -p sundial-live && (cd sdk && npm ci && npm run build)
node sdk/bench/host/run.mjs --check
node sdk/bench/host/run.mjs /tmp/host
```
