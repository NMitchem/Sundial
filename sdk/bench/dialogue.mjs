// Original single-wave example inspired by the refusal and proposal
// experiments at https://github.com/MadBezoui/Exp_NR_Repair.
import assert from "node:assert/strict";
import { assignment, verifyAssignment } from "sundial-live";

const tasks = ["Door", "Desk", "Stage"];
const slots = ["Jo", "Alex", "Bea", "Cy", "Dev", "Eli"];
const costs = [
  [100, 102, 112, 114, 116, 121],
  [null, 90, 96, 97, 101, 110],
  [null, null, null, 87, 88, 95],
];
const model = { tasks, slots, costs };
const original = costs[0].slice();
const published = assignment({
  tasks, slots, cost: (t, s) => costs[tasks.indexOf(t)][slots.indexOf(s)],
});
const initial = published.solve();
const plan = published.fork();

// The application maintains the trusted model separately. Proofs cross
// a JSON boundary before checking. No optimizer state goes to the verifier.
function verify(branch, locks, expected) {
  const proof = JSON.parse(JSON.stringify(branch.certificate()));
  assert(verifyAssignment(model, locks, proof));
  assert.equal(proof.status, "optimal");
  assert.equal(proof.cost, expected);
}

function refuse(slot) {
  const reply = plan.setCost("Door", slot, null);
  costs[0][slots.indexOf(slot)] = null;
  if (reply.status === "infeasible") {
    // The edit rolled back. Check its shortage against the proposed matrix.
    // Never present the last accepted plan as a valid answer to this request.
    assert(verifyAssignment(model, [], reply));
  } else verify(plan, [], reply.cost);
  return reply;
}

verify(published, [], initial.cost);
assert.equal(refuse("Jo").status, "optimal"); // Jo only qualified for Door.
const refusals = [];
for (let turn = 1; turn <= 5; turn++) {
  const offers = plan.prices("Door");
  assert.equal(offers.length, 6 - turn);
  for (const offer of offers) {
    // Each proposal has a full plan and bound under that proposed commitment.
    const proposal = plan.fork();
    assert.equal(proposal.lock("Door", offer.slot).status, "optimal");
    verify(proposal, [["Door", offer.slot]], offer.cost);
  }
  const before = plan.solve();
  const worker = before.pairs[0].slot;
  const after = refuse(worker);
  refusals.push(worker);
  console.log(JSON.stringify({ turn, proposals: offers, refused: worker,
    before: before.cost, after: after.status === "optimal" ? after.cost : after.conflict }));
  assert.equal(after.status, turn === 5 ? "infeasible" : "optimal");
}

// Hold Jo's absence fixed. Remove each refusal in turn while keeping all
// others. A feasible completion proves that refusal was needed in this set.
for (const worker of refusals) {
  const j = slots.indexOf(worker);
  costs[0][j] = original[j];
  const reconsider = published.fork();
  for (const other of ["Jo", ...refusals]) {
    if (other === worker) continue;
    assert.equal(reconsider.setCost("Door", other, null).status, "optimal");
  }
  verify(reconsider, [], reconsider.solve().cost);
  costs[0][j] = null;
}
assert.equal(published.solve(), initial);
console.log("All 15 proposals verified. Removing any one refusal restores coverage.");
