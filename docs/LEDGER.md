# Sundial development ledger

A chronological record of experiments, misses and changes of direction. Append the date, revision, question, evidence, limitation and next action. The [plan](../PLAN.md) owns open milestones. [Decisions](../DECISIONS.md) owns the reasons for taking or abandoning a path. [Benchmarks](BENCH.md) owns reproduction instructions.

## 2026-07-07 · M0 · Can the GPU solve an LP we can check?

`2f22953` records the first solver, parser, command and CPU reference. The lasting constraint is that a fast iteration cannot grade its own answer. Keep the [original architecture](design/architecture.md) and the [full LP history](STATUS.md) for the numerical details.

## 2026-07-10 · M1 · Remove the matrix

`02489b1` and `579be4f` record the matrix-free transport experiment and browser confirmation. A 32 × 32 grid on each side gives 1,048,576 flows. The native solve took about 9.4 seconds to a checked relative residual of 9.83e-5. Browser iteration time was comparable on the tested machine. This establishes the viability of portable computation for that workload.

## 2026-07-14 · M2 · When can we say impossible?

`f811acf` closes the human browser gate. The [certificate work](design/infeasibility-detection.md) gave the solver a way to justify infeasible and unbounded statuses. On the six-instance set, two certified and four reached the limit. Preserve the unresolved outcome.

## 2026-07-19 · M3 · From transport to dispatch

`bca07a3` records the [taxi demo](design/taxi-demo.md). A dispatcher needs an integral assignment. Recover one from the continuous solution and compute a dual floor to bound its cost. This distinction matters again in autocomplete, where a suggested choice needs an actual completion.

## 2026-08-08 · M3 · A precision hypothesis fails

The CPU f64 reference reproduced all twelve LP stalls. `1dbc804` added opt-in movement weighting. The GPU passed the tolerance on ten more Netlib instances, yet some objective errors and residual regressions remained. Keep the default unchanged. The [LP release record](STATUS.md) also records publication of the original packages.

## 2026-12-30 · M3 · A question inside the application

`42805d4` adds the local Live preview. Four offline applications share three discrete engines. The [guide](GUIDE.md) starts with one absence and the [coverage study](coverage.md) varies permitted disruption. A one-move policy improves coverage substantially on the Balanced fixture and leaves most Tight absences unsolved. Seek a real incident before assuming how often these repairs matter.

The [first measurements](BENCH.md) show cheap verified budget edits and repeated same-rider previews. A first uncached taxi preview took 15.71 ms at p95. The Rust cost-only calculation justified a full native experiment. It left the cost of producing and checking every plan unanswered.

## 2026-12-30 · M3 · Recheck the claims before planning the port

Replayed the CPU and native comparison harnesses against `42805d4`. The second taxi run gave 13.84 ms p95 for the first preview across nine samples and 0.030 ms for repeated previews across 900 samples. Both runs missed 10 ms on the first preview. The Balanced cover counts repeated at 22, 61 and 66 of 66 for zero, one and two other moves.

The default Rust workspace suite passed. The SDK's original 29 tests passed. A guide regression test now runs five documented requests and a price edit through the built command. The offline demo builds, but browser frame timing, real browser interaction checks in this environment, hardware WebGPU timings and unassisted integrations remain open.

**Next.** Freeze the cover fixtures and tie behavior before implementing the small Rust command. In parallel, observe an outside agent using the current package and try to break its assumptions with a feasible, suboptimal roster.

## 2026-12-31 · M4–M6 · Reuse, proof and repair

- **M4.** `91afb78` adds a [CPU-only Rust preview](../crates/sundial-live/README.md).
  The new command lowered fresh and resident time on a full bounded-cover
  request. Keep the native subset explicit until an outside consumer needs
  more operations. The existing GPU solver remains independent.
- **M5.** `108cf6e` replaces eligibility rebuilds with one-row repair. Live
  now beats rebuilding on the [mixed trace](BENCH.md#persistent-edits).
  It missed the 3× p95 target on the original size and reached it on the
  larger variant. Both came from the same generator. `94b7305` adds
  Dispatch, where the lowest bid costs the fleet 14 more. The simulated
  DOM interaction passed. Local Chrome exited before launch, so the
  rendered interaction and frame rate still need a real device.
- **M6.** `a458e85` prices one permitted rule change on published assignments
  with up to 12 workers. `5757a8e` adds portable assignment proofs and an
  original [refusal sequence](../sdk/bench/dialogue.mjs) inspired by
  [Exp_NR_Repair](../NEIGHBORS.md#published-roster-repair). The independent
  checker accepted 512 native certificates. The five-refusal replay checked
  15 proposals and established that each refusal was necessary for the
  final shortage. It concerned one post in one wave.

**Next.** Obtain a held-out sequence with accepted and rejected proposals.
Compare a retained general solver on the same objective, rules and evidence
requirements. Record live memory, failed updates and latency through
verification. An outside integration and a real operational budget remain
the most important missing evidence.

## 2026-12-31 · M5 · Find a workload where the baseline is slow

The synthetic traces finish in milliseconds under every method, so they
cannot show that reuse makes anything newly practical. The published results
of [Exp_NR_Repair](../NEIGHBORS.md#published-roster-repair) take 1.9 to 5.6
seconds at p95 to bound the cost of involving every nurse, on its Family A
wards of 60 or more. The Lisbon instances are public without a stated
licence. The same question takes 214 ms at p95 on the 32-nurse unit there.
We read the results and have not rerun them.

A replay of three runs per size at `04027c2` put Live 2.26× ahead of
rebuilding at p95 on the original trace and 3.02× on the larger one. A
reviewer's rerun gave 2.23× and 2.95×, so treat the 3× target as unmet.

**Next.** Ask someone who runs a roster what delay they would accept. Then
encode the multi-day rules for one Lisbon case and compare every answer.

## 2027-01-01 · M3 · A fresh agent doesn't need us for the easy version

Five fresh Claude Sonnet sessions got the packed SDK, the public docs and a
plain request. Five more got HiGHS and permission to write their own code.
`c830d25` froze the cases, prompts, grader and pass rule. `a9dd93a` fixed two
runner faults found before any session had run.

The [test did not pass](../sdk/bench/first-use/README.md). Two of five sessions
named the right engine within 30 seconds and finished correctly. The other
three built correct planners without naming it. All ten scripts answered every
held-out case. The sessions without Sundial had a lower median time, 54 seconds
against 72, and cost $0.42 in total against $0.70. Four of them wrote their own
algorithm.

The sessions are one vendor's model and the cases are ours, so this says nothing
about demand. It does rule out a claim we might have made, that an agent needs
this package to get a small plan right.

The package README also linked to seven files that the tarball doesn't contain.
They now point to the repository.

**Next.** Stop improving the small single-wave case. Take the question to rules
that span days, where a short handwritten algorithm no longer works, and give
both sides the same Lisbon roster.

## 2027-01-01 · M5 · A month of rules fits in a thin layer

`a9b44b8` froze the [first roster test](../sdk/bench/roster/README.md) and
`5c1ba8f` froze the second. Both wrap HiGHS Wasm and use a checker that shares
no code with the layer. All 68 published Lisbon costs matched. Every nurse got
a checked plan for the whole month, 98.6% of them with a proof.

Fractional answers caused the slow tail in the first version. Most of them were
ties, so pinning one shift at a time found a whole-number plan without a search.
That was tuned on 32 nurses and then held up on 19, where the total was 57 ms at
p95.

Reuse was worth 4.5× on one ward and 2.5× on the other. That misses the 3× exit.
The public cases also say nothing about the deadline a real ward needs.

**Next.** The first-use test showed that agents can write the small planners
themselves. Ask whether that still holds here. Give one group HiGHS and the
other group this layer, on the same month-long request.

## 2027-01-01 · M5 · Agents can build the month too, and they found our bugs

`c79ea9f` froze the [month-long test for agents](../sdk/bench/ward-use/README.md).
Three sessions got HiGHS and three also got our roster layer. Two completed in
each group. The layer group had the lower median time, 152 seconds against 405,
which met the rule we had set. Three sessions a side is thin evidence.

A general solver is enough for a capable agent to get most of the way. What went
wrong without the layer was timeouts reported as "impossible" and output cut
short, not the rules themselves.

Two sessions read the layer's source and worked around its gaps. The layer had
dropped a shift that nobody could work and called the rest optimal. The checker
would have refused that plan, but it had its own hole and accepted an empty
proof of impossibility. Our enumeration tests never drew either case. They do
now, along with free changes, past days and wards where everyone is away.

**Next.** Repeat once with six sessions a side, new wards and the fixed layer.

## 2027-01-01 · M5 · The repeat says agents don't need the layer either

`2074ed9` froze a [repeat with six sessions a side](../sdk/bench/ward-use/README.md)
on new wards. All twelve completed and all 120 held-out wards were right. Median
times were 260 seconds with HiGHS alone and 241 with the layer, at the same
cost. That misses the rule, and the first round's gap was chance.

Put this beside the first-use test. Agents can write small planners unaided and
month-long ones from a general solver. Offering them a solver, or a wrapper
around one, is not the wedge. This meets the condition we set for reopening
proposed decision 11, and it adds to the evidence on decision 1.

Three things remain that no session had to face. Somebody else has to decide
whether to accept a plan the agent made. The roster can change between the
answer and the moment it's applied. The rules change after the script is
written.

**Next.** Pick one of those and test it. The strongest candidate is a host that
refuses an illegal or outdated plan whoever made it, using only the checker.

## 2027-01-01 · M6 · Who is worth asking again

`3fb9ea7` froze a [test of what would have to change](../sdk/bench/roster/README.md#what-would-have-to-change-fixed-before-the-32-nurse-ward-was-run)
on the published hospital rosters. People in the plan decline one at a time
until no repair is left. Then we look for the best single change of each kind.

It passed on the held-out ward. All 803 published prices across both wards
match, a general integer model agrees on all 268 claims, and the checker
confirms them without a solver.

We expected full repair to beat direct replacement on at least a quarter of the
larger ward's incidents. It did once in 36. With 32 nurses somebody free can
nearly always take the shift. On the 19-nurse ward it was 20 of 32.

The best answer came from a question we hadn't planned. Once everyone has said
no, overtime doesn't help, and leaving the shift short is no surprise. What a
dispatcher can use is the name of the one person worth asking again. Going back
to the first person asked failed in about half the stuck incidents.

These refusals are simulated, and nobody who runs a roster has seen this.

**Next.** A host that accepts or refuses a repair with the checker alone.

## 2027-01-01 · 1.0 · A host that accepts good plans and refuses the rest

[`examples/roster-host`](../examples/roster-host/README.md) is a roster server
built on Charpente. It never solves anything. It accepts a repair from anyone if
the plan was built on the current roster, follows every rule and states its real
price. Saving the roster and queuing the messages is one transaction.

Charpente's simulator sends it good, late, careless and dishonest plans through
crashes and outages. It found that a long outage could leave a nurse untold
about a changed shift. That's fixed. Our own test needed work too. It missed two
of the first eight faults we planted, and now catches all 12.

In the live run the solver proposes, the server refuses an outdated plan, an
illegal one and one that understates its price. It accepts the next one and is
killed. The restarted server still has the roster, and a re-sent request
changes nothing.

This is the stale and tampered part of the 1.0 test, on made-up data and judged
by us. It says nothing yet about whether anyone wants it.

**Next.** Put it in front of someone who runs a roster, and ask which rules and
changes they'd trust it with.

## 2027-01-01 · M6 · What would make your choice the best one

`8989962` froze a [test of preferred choices](../sdk/bench/roster/README.md#what-would-make-the-choice-you-prefer-the-best-one-fixed-before-the-32-nurse-ward-was-run)
on the published hospital rosters. Somebody wants a nurse the cheapest repair
doesn't use. How far would prices have to move before that nurse is the best one?

It passed on the held-out ward. All 1,578 answers across both wards match a
general integer model and check out without a solver.

The simplest case needs nothing new. When one person's price for one day can
move, subtract two prices we already return. That was right 263 times out of
263. When all of one person's prices move together, crossing today's two plans
was wrong on 62 of 263. That's the only part that earns a search.

One result matters beyond this question. We've said all along that we can't
defend what a weekend or a day off costs. Moving either one made a dearer nurse
the best choice in 7 of 1,052 questions. So for these nurses, and moving one
weight at a time, the answer rarely depends on the numbers we can't defend.

The first search reused proofs across prices and was no faster than solving
every step. The second uses the fact that the cheapest price can't dip between
two solved steps, and mostly needs two solves. Our first tests missed 8 of 14
planted faults. Reading the checker again turned up a hole they hadn't: it
accepted a point from beyond a bend, where the argument fails. That's closed,
and all 15 faults in the final set are caught.

The preferred nurses were drawn at random. Nobody wanted them.

**Next.** All three M6 questions have tested answers on borrowed rosters. Ask a
dispatcher which changes they'd make. Meanwhile, finish M3's browser
measurements.

## 2027-01-01 · M3 · The browser, measured

The browser suite passes on real Chrome with the Mac's own GPU, which closes one
M3 item. [WebGPU never beat the SDK's CPU path](BENCH.md#browser-and-gpu-boundary),
at 65,536 units or at 1,048,576. For this workload the CPU path stays, and there's
no crossover here for M8 to use.

A 30-second drag and 90 hires both pass in headless Chrome, with a checked
result within 1 ms at p95. Headless Chrome has no screen, so that item stays open.

Our recorder was wrong at first. It called every update on time while we made
every one 25 ms late. Test a stopwatch before trusting it.

**Next.** One run of `npm run bench:drag -- --show` on a real display.

**Later that day.** We ran it twice on the Mac's 120 Hz screen. The 90 hires
pass at 2.3 ms p95. The drag was cut off both times, after 4 seconds and after 1,
so it has no result. Worse, the recorder passed the 4-second one. It compared the
slider with the page and both had stopped. It now fails when the edits stop.

## 2027-01-01 · M4 · A faster start gets lost in the tool call

`bea89ce` froze the question the plan had left open. Does the Rust command's
start matter on a real short-lived host? [Claude Code sessions](../sdk/bench/host/README.md)
ran the same repair request 90 times. Rust answers 48 ms sooner than Node, and
that's 2.8% of a step. The rule asked for 10%, so we stop porting for speed.

All four predictions held, which mostly means the pilots had told us the answer.
They also showed something we hadn't thought about. In auto mode the host's own
permission check took seconds on some calls, far more than either command.

We planted a 300 ms pause to test the stopwatch, and it read 316.

**Limitation.** One host, one model and a busy machine. A host without Node is
still a good reason for the Rust command. Nobody has asked for that yet.

**Next.** Leave the crate alone. Work on what a solver can't give: evidence that
somebody else can check.

## 2027-01-01 · M6 · The checker could be fooled by rounding

Reading the roster checker before porting it turned up a hole. It tested its
final total and not the sums on the way there. With weights near 2^53 those
round, so a forged proof on a ward whose cheapest repair costs 2 "proved" that
nothing under 12 exists. Random tampering hadn't found it in 160,000 tries. A
shift that needs everyone available found it at once, because the weights cancel
and only the rounding is left.

It now refuses any proof whose parts can't be added exactly. [Both wards run
again](../sdk/bench/roster/README.md#a-hole-in-the-checker-closed-the-same-day)
give the same results. The SDK's own verifier adds in BigInt
and was never affected.

**Lesson.** We tested the checker against proofs our solver might write. Test it
against proofs somebody would write to fool it.

## 2027-01-01 · M6 · A repair anyone can check is the cheapest

The [roster host](../examples/roster-host/README.md) could tell that a plan was
legal, but not whether a cheaper one exists. Now it can. The author sends
Sundial's proof with the plan, the host adds it up in Rust, and the answer comes
back with a floor. In the live run a repair costs 17, the floor is 17, and a
reader with the history and no solver gets the same two numbers.

Writing it settled a design question. The floor depends on who has said no. If
authors supply that list, they can make a dear plan look cheapest, so the host
keeps it.

The Rust checker agrees with the JavaScript one on 985 plans and 860 proofs,
most of them tampered with. In about 250 simulated histories a full search never
finds a repair cheaper than a recorded floor. We planted 20 new faults. The tests
missed four at first and caught another only by luck. All 32, old and new, are
caught now.

**Limitation.** The ward is made up. Nobody has said they'd want a proof before
approving a repair.

**Next.** Ask someone who runs a roster two things: which changes would they
make, and would a proof change what they approve?
