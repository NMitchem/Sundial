# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Sundial answers questions about a decision while it is still being made: which choices still work, what each one costs, and what else has to move. Agents are the primary users. The direction changed on 2026-12-30, from a GPU solver to this. The repo holds two products with separate entry points and separate accuracy contracts:

- **Sundial Live** (`sdk/`, `crates/sundial-live`) is where current work happens. It runs small exact models (assignment, allocation, scheduling) on the CPU, keeps them alive across edits, and checks every answer. It is a local preview and unpublished.
- **Sundial LP** (the other four crates, `web/`) is the original linear-programming solver: restarted PDHG (the PDLP family) as WebGPU compute shaders via wgpu, native (Metal/Vulkan/DX12) and in the browser as wasm. It is published and maintained. Live does not call it.

Read these when picking up work:

- `PLAN.md` owns milestones, scope and exit criteria. Start here.
- `MANIFESTO.md` is the thesis. `DESIGN.md` is how each engine works and what it can prove.
- `DECISIONS.md` records choices and what would reopen them. Check it before proposing a change of direction.
- `docs/LEDGER.md` is the dated experiment record. Append to it. `docs/BENCH.md` holds the measurements and how to reproduce them.
- `NEIGHBORS.md` and `RESEARCH.md` hold the baselines to beat and the open questions.
- `docs/STATUS.md` and `docs/design/` are the LP engineering record.

If a working copy contains `.superpowers/sdd/`, `docs/superpowers/`, or `docs/or-project-proposals.md`, those are gitignored local planning scratch and are not part of the repository — never reference them from published docs or code comments.

## Commands

```bash
# Tests
cargo test --workspace                        # CPU suite (what CI runs)
cargo test --workspace -- --include-ignored   # + GPU suite (needs a GPU); run the 1M transport gate in --release
cargo test -p sundial-core --test kkt         # one integration-test file
cargo test -p sundial-core --test gpu_transport -- --include-ignored --nocapture  # one GPU test file

# Lint gates (CI fails on any of these)
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo build -p sundial-lp --target wasm32-unknown-unknown
cargo clippy -p sundial-lp --target wasm32-unknown-unknown -- -D warnings

# Sundial Live: TypeScript SDK and JSON Lines command (Node 22+)
cd sdk && npm ci && npm test                      # build, type check, all SDK tests
cd sdk && npm run build && node dist/cli.js --example | node dist/cli.js   # the sick-call example, 190 -> 215
cd sdk && npm run demo                            # writes sdk/demo/index.html, opens offline
cd sdk && npm run test:browser                    # needs Chrome, or set CHROME_BIN
cd sdk && npm run bench                           # CPU comparisons, including HiGHS Wasm

# Sundial Live: native Rust subset. CI checks that it agrees with the SDK
cargo test --locked -p sundial-live
cargo build --locked --release -p sundial-live && (cd sdk && npm run build && node bench/native-cover.mjs --parity-only)

# LP CLI
cargo run -p sundial-cli --release -- solve crates/sundial-mps/tests/fixtures/afiro.mps
cargo run -p sundial-cli --release -- transport --grid 32     # 1M-variable hero (~9.4 s on M4 Pro)
cargo run -p sundial-cli --release -- bench <dir> --out results.csv
cargo run -p sundial-cli --release -- report results.csv --out report.md

# LP web demo (Vite + TS; pages import from crates/sundial-web/pkg/)
wasm-pack build crates/sundial-web --target web   # or: bash scripts/build_npm.sh (adds npm packaging steps)
cd web && npm install && npm run dev              # index.html = transport hero, bench.html = drop-a-file, taxi.html = Manhattan dispatch
cd web && npx tsc --noEmit && npm run build

# Fresh-clone verification of the Rust workspace and LP web demo. Does not cover sdk/
bash scripts/verify_clean_checkout.sh

# Netlib instances for benching (bench/ is gitignored, reproducible)
bash scripts/fetch_netlib.sh
```

GPU tests are `#[ignore]`d so CI (GitHub runners, no GPU) stays green; always run them locally with `--include-ignored` before claiming a GPU change works.

**Never publish a release.** `sundial-lp` is on npm and the four LP crates are on crates.io at 0.1.0, published by hand on 2026-08-08. Both things named `sundial-live` (the crate and the npm package in `sdk/`) are unpublished. Cutting any further release is a human-run step on `docs/RELEASE.md`, as is everything else on that checklist: never run `npm publish` or `cargo publish`.

## Architecture

Workspace of five crates:

- `crates/sundial-core` — everything solver. `problem.rs` (types, `SolveOptions`, `Solution`), `scale.rs` (Ruiz + Pock–Chambolle equilibration), `reference.rs` (CPU f64 reference PDHG), `kkt.rs` (CPU f64 KKT verification), `farkas.rs` (CPU f64 infeasibility/unboundedness certificates), `linop.rs` (matrix-free operator abstraction), `transport.rs` (optimal-transport instance generation, presets, draw-your-own masses), `weight.rs` (PDLP primal-weight ω), `gpu/` (wgpu engine, buffers, kernel dispatch; WGSL shaders in `gpu/shaders/`).
- `crates/sundial-mps` — MPS parser, pure (no wasm/GPU deps).
- `crates/sundial-web` — wasm-bindgen bindings; **the crate/package is named `sundial-lp`** (so `cargo build -p sundial-lp` but the directory is `sundial-web`). Wasm-only via `#![cfg(target_arch = "wasm32")]`; compiles as an empty rlib on native so `cargo test --workspace` passes. `types-extra.d.ts` is hand-maintained (generated bindings type serde results as `any`) and must ship in the npm tarball.
- `crates/sundial-cli` — `sundial solve | transport | bench | report`.
- `crates/sundial-live`: CPU-only native version of Live's assignment and bounded-cover subset (`matching.rs`, `cover.rs`). It has no wgpu dependency and does not use `sundial-core`. Keep both true.

`sdk/` is the `sundial-live` npm package (TypeScript, no runtime dependencies) and the behavioral reference for Live. `src/assignment.ts`, `src/allocation.ts` and `src/schedule.ts` are the three engines, `src/verify.ts` is the standalone certificate checker and `cli.mjs` is the JSON Lines command. `docs/GUIDE.md` documents the request format, and a test runs its examples.

`web/` is a separate Vite+TS app (not a crate) with three entry pages, all for the LP solver; it consumes the local wasm-pack output at `crates/sundial-web/pkg/sundial_lp`.

### Invariants — do not weaken these

For Sundial Live:

- **Check every answer before returning it.** Plans, costs and shortages are checked against the caller's model and locks. `src/verify.ts` must stay independent of the engines: never import solver code or cached state into it.
- **Claim only what was proved.** A certificate covers one assignment, not the completeness of a list of alternatives. Failing to find a plan within a budget never justifies rejecting a choice.
- **Fail closed.** Unknown fields and unsupported operations are errors. A failed lock or cost edit aborts its line and leaves the plan unchanged.
- **Costs are safe integers in the caller's units.** `null` is the only way to forbid a pairing.
- **Node and Rust must agree** on the native subset. Tie order matters, because tied optima can give different repairs.
- **Reuse has to beat rebuilding** once invalidation and checking are counted. A stale answer blocks the optimization.

For Sundial LP:

- **Certificate honesty.** `Optimal` is only ever set after an independent CPU-f64 KKT recheck at the exact returned point (dual sign-projected first). `Infeasible`/`Unbounded` are only ever set after a CPU-f64 Farkas certificate (dual ray / primal recession ray) verifies the GPU streak-detector's nomination; a failed verification resets the streak to 0. The GPU never grades its own homework. A missed detection (honest `IterationLimit`) is acceptable; a false status claim is not — don't "fix" low recall by relaxing verification.
- **GPU infinity convention:** ±1e30 sentinels in every GPU buffer; shaders never do inf arithmetic (browser fast-math portability).
- **Grid-stride kernels everywhere** — dispatch is capped at 4,096 workgroups; correctness beyond that comes from stride loops, not bigger dispatches.
- **Metal forces fast-math** (wgpu 30 hardcodes `fastMathEnabled=YES`, no control surface). Error-free transforms (df64, Neumaier compensation) silently collapse to plain f32 on Metal — don't build precision features on them; see `docs/notes/df64-experiment.md` before touching accumulation code.
- **Primal-weight ω applies only to the matrix-free/unscaled path.** The explicit Ruiz+PC-equilibrated path runs at τ=σ (ω limit-cycles there — M1 Task 6a adjudication).
- **Timing convention:** `solve_ms` measures the solve loop only, excluding host preprocessing (Ruiz scaling + power iteration), on both engines.

### Reporting culture

Results in `docs/STATUS.md`, `README.md`, and `docs/writeup.md` are deliberately honest about limits (12 `IterationLimit` rows in the Netlib sweep, 2/6 infeasibility recall, e226 sign-convention footnote). When updating numbers, keep the caveats attached; never report a headline without its verification basis. Note the "f32 wall" attribution for those `IterationLimit` rows was disproved on 2026-08-08 — don't reintroduce it; see `docs/STATUS.md`.

The same rule covers Live. The timings in `docs/BENCH.md` come from synthetic workloads on one machine, and the 3× reuse target for M5 counts as unmet. No outside user or agent has integrated Live yet. Don't describe the synthetic results as adoption, or as proof that reuse makes something newly possible. Freeze workloads and thresholds before measuring, and publish the misses.
