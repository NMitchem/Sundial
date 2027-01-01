# A roster that only accepts good repairs

A month-long roster server. Anyone can propose a repair: a solver, a person or a coding agent. The server never looks for a plan itself. It accepts one only if all of these hold:

- **Up to date.** The plan was built on the roster's current revision.
- **Legal.** It follows every rule, for the roster as it stands now.
- **Honest about its price.** The stated cost is the real one.

**It can also say how cheap a repair could be.** If the author sends Sundial's proof along with the plan, the server adds it up itself and answers with a floor: no legal repair costs less than this. When the floor equals the cost, the plan is a cheapest one, and nobody has to trust the solver or its author. A weak proof gives a low floor. A wrong one is turned down.

**The server keeps its own list of who said no.** A floor depends on that list. If authors supplied it, they could refuse on everyone's behalf and make a dear plan look cheapest. Tell the server instead, and every later plan has to leave that day alone.

Accepting a repair saves the new roster, records the revision and queues a message to each person whose days changed. That's one transaction, so none of it happens without the rest. Otherwise the server answers 409 and says why.

This joins two projects. [Sundial](../../MANIFESTO.md) makes the plans and the [checker](src/roster.rs). [Charpente](https://github.com/NMitchem/charpente) 0.8.2 provides the server, database, queue and simulator. Neither depends on the other.

```sh
cargo test                                     # both checkers agree, then the simulator
(cd ../../sdk && npm ci)                       # the solver, for the next line
cargo build && node live.mjs                   # the whole path against a real server
```

## What's tested

**The checker is a port.** [`tests/parity.rs`](tests/parity.rs) compares it with Sundial's JavaScript one on 985 plans and 860 proofs, down to the first thing wrong. Most of the proofs have been tampered with. `node tests/parity.mjs` rebuilds that file.

**The simulator tries to break the host.** [`tests/sim.rs`](tests/sim.rs) sends plans from careful, slow, careless and dishonest authors while Charpente injects crashes, lost requests and outages. Then it checks every repair that was accepted, using rules [written out separately](tests/model/mod.rs). Each must be legal and built on the roster it replaced. Everyone whose days changed must be told once, and nobody else. For each floor, a [full search](tests/model/mod.rs) that knows nothing about proofs looks for a cheaper legal repair, and must not find one.

It found a real fault in the first version. After a long outage at the message service, a repair stood but a nurse was never told. Messages now keep trying under the same key.

We planted 12 faults, one at a time: no revision check, no legality check, no price check, telling everyone, telling nobody, dropping the message key, and loosening each of six rules. The first version of the test faced eight of them and missed two, one extra day in a row and a rewritten past day, because no simulated author made those mistakes. With better mistakes it catches all 12.

Proofs and refusals brought 20 more faults, and the two tests together missed four: a shift listed twice in a rule, a no that was never recorded, an absence turned away because of an old no, and a floor worked out for the wrong roster. A fifth, citing a past day, was caught or missed depending on which random cases we drew, so each kind of tampering now has its own quota. Planted again, all 32 are caught by at least one of the two tests.

**The live run** kills the server right after it accepts a repair. The restarted server still has the roster, and answers the re-sent request without applying it twice. Then someone who trusts neither the author nor the server reads `/wards/1/history` and checks the price and the floor again, without a solver.

## Limits

- **A plan without a proof is still accepted,** with no floor. Whether to insist on one is up to whoever runs the roster. Sundial can't always supply one. On [two hospital wards](../../sdk/bench/roster/README.md), 24 of 1,746 answers came from a search that leaves no proof.
- **Cheapest means at the roster's own prices.** Nobody has defended those.
- **A no can't be taken back.** There's no route for it yet.
- **A rule the roster doesn't state isn't checked.**
- **No sign-in.** Every route is public, so don't put this on a network. An author could still post a no for somebody else. It would show in the history, and nothing would stop it.
- The ward, the staff and the message service are made up. No real roster has run on this.
- Sundial's CI doesn't run this example.
