# Ask Sundial what changes

Jo calls out. Alex can take the door for 20 more, but someone still has to cover Alex's desk. **Is there a complete plan, and what does it actually cost?**

Run this from the repository root with Node 22+ and npm. This builds the local Live preview. It needs no account, GPU or service.

```sh
cd sdk
npm ci
npm run build
node dist/cli.js --example | node dist/cli.js
```

The original cost is **190**. Nobody can cover the door directly. With one other move, Alex takes the door and Bea takes the desk. The total is **215**, an increase of **25**. The answer includes the entire revised assignment.

## Pick the boundary

- **For an agent**, inspect `node dist/cli.js --schema`. Send one JSON object per line to `node dist/cli.js`. Keep a process open for repeated requests. Group related queries in one request to reuse the model and locks.
- **For a browser or Node application**, import from `sundial-live`. See the [TypeScript API and local installation](../sdk/README.md). Run `npm run demo` in `sdk/` and open `sdk/demo/index.html` for five offline applications.
- **For continuous linear programming**, use the separate [Rust or WebGPU library](../README.md#quick-start). Its accuracy and termination rules differ from these discrete examples.

The examples below are complete input lines. From `sdk/`, start `node dist/cli.js`, paste one line and press Enter. Read one reply. End input with Ctrl-D on macOS or Linux. The [guide test](../sdk/test/guide.test.mjs) runs the same cases.

## 1. Price every replacement

The rows are posts, the columns are workers. `null` forbids a pairing. Values use one integer unit throughout. The questions ask for the original plan, direct cover, then cover with one other move.

```json
{"version":1,"model":{"kind":"assignment","tasks":["Door","Desk"],"slots":["Jo","Alex","Bea"],"costs":[[100,120,null],[null,90,95]]},"queries":[{"op":"solve"},{"op":"cover","task":"Door","maxMoves":0},{"op":"cover","task":"Door","maxMoves":1}]}
```

Read `results[0].cost`, the empty `results[1]` and `results[2][0].moves`. The last list shows the change at the desk. The full `pairs` show both assignments. Try changing Bea's desk cost from 95 to 105. The extra cost becomes 35.

**Apply carefully.** Cover removes the current worker everywhere for the preview. Locking Alex to the door alone would leave Jo available elsewhere. Check that the inputs are still current, then apply the absence and all returned pairs together in your application. This model covers one simultaneous wave starting from Sundial's chosen optimum. See the [model limits](coverage.md).

## 2. Autocomplete without dead ends

Jobs A and B both need Ana or Bo. Job C can use any of three people. Ask for all valid choices for C and then inspect why Ana fails.

```json
{"version":1,"model":{"kind":"assignment","tasks":["A","B","C"],"slots":["Ana","Bo","Cy"],"costs":[[1,1,null],[1,1,null],[1,1,2]]},"queries":[{"op":"options","task":"C"},{"op":"preview","task":"C","slot":"Ana"}]}
```

Only Cy appears in `results[0]`. Its `pairs` are a complete plan. The preview returns `status` equal to `infeasible` with three tasks competing for two people. The request itself succeeded. An interface can use the list for suggestions and the conflict to explain a disabled choice.

## 3. Allocate the next unit

Use one exact budget when successive units have nonincreasing value for each item. The first minute on the title is worth 12, the second 9 and the third 4.

```json
{"version":1,"model":{"kind":"allocation","items":[{"id":"title","gains":[12,9,4]},{"id":"pan","gains":[14,6,5]}]},"queries":[{"op":"range"},{"op":"solve","budget":3},{"op":"impact","from":3,"to":4}]}
```

The feasible budget runs from 0 to 6. At 3 minutes the amounts in input order are `[2,1]` and the value is 35. A fourth minute goes to the pan and adds 6. The increment can be negative on other inputs because spending the exact budget is required.

## 4. Repair a booking

One room, three screenings. Endpoints can touch. Keep Moon mandatory, ask which locks Tide would require releasing and inspect the locks afterwards.

```json
{"version":1,"model":{"kind":"schedule","activities":[{"id":"Dusk","start":16,"end":18,"value":8},{"id":"Moon","start":18,"end":20,"value":7},{"id":"Tide","start":17,"end":19,"value":10}]},"queries":[{"op":"lock","id":"Moon"},{"op":"repair","id":"Tide"},{"op":"locks"}]}
```

Dusk and Moon together earn 15. Tide earns 10 and overlaps both. Only Moon is locked, so `release` contains Moon alone. The preview leaves Moon locked. The application decides whether the change is worth 5.

## 5. Reject an impossible commitment

Bea cannot work the door. Try to commit that assignment, then solve.

```json
{"version":1,"model":{"kind":"assignment","tasks":["Door","Desk"],"slots":["Jo","Alex","Bea"],"costs":[[100,120,null],[null,90,95]]},"queries":[{"op":"lock","task":"Door","slot":"Bea"},{"op":"solve"}]}
```

Expect `ok` equal to `false`, `error.code` equal to `INFEASIBLE_LOCK` and `error.queryIndex` equal to 0. The solve never runs. A later input line still works. The process exits with code 1 after any failed request, 2 for invalid arguments and 0 after successful requests.

## Branch without changing the original

In the Node CLI, a line starts on `main`. Use these queries with the Door and Desk model from section 1.

```jsonc
[
  {"op":"fork","name":"trial"},
  {"op":"setCost","task":"Door","slot":"Jo","cost":null},
  {"op":"prices","task":"Door"},
  {"op":"preview","task":"Door","slot":"Alex"},
  {"op":"use","name":"main"},
  {"op":"solve"}
]
```

The trial gives one price of 215 and the preview shows Bea at the desk. The original stays at 190. A forbidden pairing removes that edge only. Here Jo was already ineligible for Desk. An impossible cost edit aborts the entire line with `INFEASIBLE_EDIT`. For interactive applications, the TypeScript `fork()` returns another plan and `setCost` rolls back failed edits.

Allocation branches support `valueAt(budget)` for the best value without the amounts and `minBudget(target)` for the least spend that reaches a value. Negative marginal gains can make spending more counterproductive. Check for `null` when the target is unreachable.

## Verify an answer

Keep your own trusted model and commitments. Both the Node and [native Rust commands](../crates/sundial-live/README.md) accept `{"op":"certificate"}` for the current assignment in full detail. To check the reply independently, run this example as an ES module in `sdk/` after building.

```js
import { execFileSync } from "node:child_process";
import { verifyAssignment } from "sundial-live/verify";

const model = {
  kind: "assignment", tasks: ["Door", "Desk"], slots: ["Jo", "Alex", "Bea"],
  costs: [[100,120,null],[null,90,95]],
};
const queries = [{ op: "lock", task: "Door", slot: "Alex" }, { op: "certificate" }];
const input = JSON.stringify({ version: 1, model, queries }) + "\n";
const reply = JSON.parse(execFileSync(process.execPath, ["dist/cli.js"], { input }));
if (!reply.ok || !verifyAssignment(model, [["Door", "Alex"]], reply.results[1])) {
  throw new Error("Unverified assignment");
}
console.log(reply.results[1].status, reply.results[1].cost); // optimal 215
```

A valid certificate can also establish infeasibility. Inspect the status and the structured conflict. A verifier checks the claim against the supplied inputs. The host must separately establish freshness, authenticity and whether those inputs capture the actual rules. A certificate for the current assignment leaves completeness of a replacement list unproved.

Run `node bench/dialogue.mjs` to replay five successive refusals and check 15 alternative commitments. The [repair experiment](repair.md) handles a different starting point, an explicitly supplied roster that can be suboptimal.

## Before using an answer

1. Confirm the model captures every hard rule and the units match. Costs, gains and times must fit the [documented bounds](../sdk/README.md). A valid computation cannot detect a rule you omitted.
2. Check `ok` before reading `results`. Read each operation's result shape. An empty list, an infeasible preview and an invalid request require different responses.
3. Request full detail before applying a change. `"detail":"summary"` omits large witness fields. `verified` describes checks inside the library. Keep the request and answer for independent review.
4. Treat plans as local calculations. Bound inputs in the host, protect sensitive logs and confirm the original state has not changed. Each new line starts with a fresh model.

[Design and guarantees](../DESIGN.md) · [Performance and limitations](BENCH.md) · [Next experiments](../PLAN.md)
