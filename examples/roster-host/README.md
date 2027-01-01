# A roster that only accepts good repairs

A month-long roster server. Anyone can propose a repair: a solver, a person or a coding agent. The server never looks for a plan itself. It accepts one only if all of these hold:

- **Up to date.** The plan was built on the roster's current revision.
- **Legal.** It follows every rule, for the roster as it stands now.
- **Honest about its price.** The stated cost is the real one.

Accepting a repair saves the new roster, records the revision and queues a message to each person whose days changed. That's one transaction, so none of it happens without the rest. Otherwise the server answers 409 and says why.

This joins two projects. [Sundial](../../MANIFESTO.md) makes the plans and the [checker](src/roster.rs). [Charpente](https://github.com/NMitchem/charpente) 0.8.2 provides the server, database, queue and simulator. Neither depends on the other.

```sh
cargo test                                     # both checkers agree, then the simulator
(cd ../../sdk && npm ci)                       # the solver, for the next line
cargo build && node live.mjs                   # the whole path against a real server
```

## What's tested

**The checker is a port.** [`tests/parity.rs`](tests/parity.rs) compares it with Sundial's JavaScript one on 900 plans, down to the first rule broken. `node tests/parity.mjs` rebuilds that file.

**The simulator tries to break the host.** [`tests/sim.rs`](tests/sim.rs) sends plans from careful, slow, careless and dishonest authors while Charpente injects crashes, lost requests and outages. Then it checks every repair that was accepted, using rules [written out separately](tests/model/mod.rs). Each must be legal and built on the roster it replaced. Everyone whose days changed must be told once, and nobody else.

It found a real fault in the first version. After a long outage at the message service, a repair stood but a nurse was never told. Messages now keep trying under the same key.

We planted 12 faults, one at a time: no revision check, no legality check, no price check, telling everyone, telling nobody, dropping the message key, and loosening each of six rules. The first version of the test faced eight of them and missed two, one extra day in a row and a rewritten past day, because no simulated author made those mistakes. With better mistakes it catches all 12.

**The live run** kills the server right after it accepts a repair. The restarted server still has the roster, and answers the re-sent request without applying it twice.

## Limits

- **Legal isn't cheapest.** The host knows a plan is legal and what it costs. It doesn't ask whether a cheaper one exists. Sundial's [`checkProof`](../../sdk/bench/roster/API.md) can answer that, but it hasn't been ported.
- **A rule the roster doesn't state isn't checked.**
- **No sign-in.** Every route is public, so don't put this on a network.
- The ward, the staff and the message service are made up. No real roster has run on this.
- Sundial's CI doesn't run this example.
