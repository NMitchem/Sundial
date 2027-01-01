# Sundial Live native preview

A local Rust implementation of the assignment and bounded-cover subset of
[Sundial Live](../../sdk/README.md). It exposes a JSON Lines command and a
single-request Rust function, `sundial_live::answer(&str)`. It uses Serde and
serde_json and builds without wgpu. This crate is experimental and unpublished.

## Try it

Run from the repository root.

```sh
cargo build --release --locked -p sundial-live
target/release/sundial-live --example | target/release/sundial-live
```

The [example](example.json) starts at 190. When Jo calls out, direct cover
fails. Moving Bea to Desk frees Alex for Door and raises the total to 215.
The reply includes the complete assignments and the downstream move.

## Supported requests

Send one UTF-8 JSON object per line with `version` equal to 1, an assignment
`model`, nonempty `queries` and optional `detail` set to `full` or `summary`.
Use unique strings within `tasks` and within `slots`. `costs` is a task-by-slot
matrix. A null entry forbids a pairing. Use integer JSON literals in the
[SDK's safe range](../../sdk/README.md), including for `maxMoves`. Decimal
and exponent forms are outside this subset. Bound input and output sizes
in the caller. This experiment has no resource quota.

| Operation | Fields | Effect |
| --- | --- | --- |
| `solve` | — | Return a verified optimum or a set of tasks with too few eligible slots. |
| `certificate` | — | Export the checked plan with dual prices or a verified shortage. Full detail required. |
| `preview` | `task`, `slot` | Replace this task's lock hypothetically and return a plan or conflict. |
| `lock` | `task`, `slot` | Commit the choice for later queries on this line. |
| `unlock` | `task` | Remove that lock and optimize again. |
| `clear`, `locks` | — | Restore the original solution or list active locks, respectively. |
| `cover` | `task`, `maxMoves` | Remove the current worker from every post and price all possible replacements, changing at most this many other posts. Keep all other locks. |

The whole line succeeds or fails. A failed lock returns `INFEASIBLE_LOCK`
with the failing query index and a conflict. Unsupported operations such
as `options`, `prices`, `setCost`, `fork` and `use`, other models, unknown fields and invalid costs are rejected.
The command supports `--example`. The Node command's `--schema` describes
a wider interface. Error message wording can differ between implementations.
Exit codes are 0 for success, 1 after any failed line and 2 for invalid
arguments. A resident process saves startup. Only queries on the same
line share state.

## Guarantees

The initial matching uses a rectangular Hungarian algorithm. A lock change
reuses the matching, reverse shortest paths and integer prices. Tie order
matters because coincident optima can give different absence repairs.
Check eligibility, lock consistency, unique use, dual inequalities and
objective equality on the selected plan. Check shortages directly against
the model. The native implementation keeps the SDK's cost limit of
`floor((2^53 − 1) / (64 × (tasks.length + 1)^2))` in absolute value and
compresses dual price gaps after lock changes.

The [bounded repair argument](../../DESIGN.md#bounded-cover) requires an
optimal starting assignment. Each returned replacement minimizes total
cost and then the number of other changes. The checker verifies lower
bounds on all allowed transitions and reconstructs each complete witness
even when `summary` omits pairs. A separate `certificate` query exports proof of the
current assignment. Use the [standalone checker](../../docs/GUIDE.md#verify-an-answer)
with the original matrix and trusted locks. Cover price labels stay internal. Arbitrary published rosters, multi-day rules and multiple
simultaneous absences remain outside the model.

## Reproduce the checks and timings

```sh
cargo test --locked -p sundial-live
cargo build --release --locked -p sundial-live
(cd sdk && npm ci && npm run build)
node sdk/bench/native-cover.mjs
```

If your Cargo target directory differs, pass the path to the release
executable as an argument to the script. Rust tests enumerate every
injective completion across all 4,096 three-by-four eligibility graphs.
The [cross-runtime driver](../../sdk/bench/native-cover.mjs) compares
parsed replies on 512 fixed-seed lines with ties, signed costs, locks,
previews, cover and rejected commitments. All 371 successful replies
and 141 rejected locks agreed on the development run. The driver also verifies
512 native assignment certificates with the standalone TypeScript checker.

Historical run before certificate export on 2026-12-31, Apple M5 Pro arm64, Rust 1.97.1 in release mode
and Node 26.15.1 with the SDK built from `9c5f2cf`. Times in milliseconds
are p50 / p95. The Balanced case locks six of 72 posts, solves over 78
workers and asks for all replacements at post 1 with at most two other moves.

| Request | Runtime | Fresh process | Resident process |
| --- | --- | ---: | ---: |
| Door and Desk | Node | 23.443 / 24.771 | 0.059 / 0.103 |
| Door and Desk | Rust | 1.741 / 2.015 | 0.024 / 0.072 |
| Balanced | Node | 29.512 / 32.864 | 0.873 / 1.181 |
| Balanced | Rust | 2.178 / 2.385 | 0.255 / 0.371 |

Fresh timings span spawn to exit with 21 processes per implementation in
alternating order. Resident timings cover 100 individual line round trips
after 10 warm-ups. Both include pipes, parsing, initial assignment, checks,
full witnesses and serialization. The comparison of parsed replies is
outside the timer. These synthetic requests do not establish performance
for other machines, the in-process SDK or a browser.

Inside an agent's tool call the faster start hardly shows. In
[Claude Code](../../sdk/bench/host/README.md) it saves 48 ms of a 1.7-second
step, so this crate won't grow for speed alone. Use it where there's no Node
or where your program is already Rust.

The native executable was 801,072 bytes. With cached dependencies and a
new Cargo target directory, one offline release build took 8.29 seconds
and rebuilding after touching `src/cover.rs` took 0.90 seconds. Debug builds
took 7.59 and 0.27 seconds. Two full `npm run build` invocations took
0.42 and 0.34 seconds after dependency installation. These are individual
observations covering different amounts of code. A timestamp change does
not measure the cost of a semantic code change.
