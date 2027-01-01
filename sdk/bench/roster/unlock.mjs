// The cheapest permitted change that makes a request possible.
//
// A proof that a request is impossible names the rules in conflict. Any change
// that leaves the proof standing can't help, so most are ruled out without
// solving anything. The caller lists the permitted changes and their prices.
// Nothing else may change, and change prices are never added to repair prices.
import { applyEdit, checkProof } from "./check.mjs";
import { Desk } from "./desk.mjs";

const stands = (c, question, proof) => {
  try { return checkProof(c, question, proof, true); } catch { return false; }
};

/** `desk` answers for `c` as it stands. `edits` are `{ price, extraShift | extraDayInARow | leaveShort | askAgain }`. */
export function unlock(c, desk, question, edits) {
  const now = desk.answer(question), proofs = [];
  if (now.status === "optimal") return { status: "possible", answer: now };
  if (!now.proof) {
    // Someone away or a day gone by needs no rules to explain it.
    if (now.how !== "search") return { status: "impossible", how: now.how, proofs: [{ unit: 1, rules: [] }], solved: 0 };
  } else proofs.push(now.proof);
  let solved = 0, unresolved = false;
  const prices = [...new Set(edits.map((e) => e.price))].sort((a, b) => a - b);
  for (const price of prices) {
    const works = [];
    for (const edit of edits.filter((e) => e.price === price)) {
      const [changed, asked] = applyEdit(c, question, edit);
      if (proofs.some((p) => stands(changed, asked, p))) continue;
      const d = changed === c ? desk : new Desk(changed), answer = d.answer(asked);
      if (d !== desk) d.dispose();
      solved++;
      if (answer.status === "optimal") works.push({ edit, answer });
      else if (answer.proof) proofs.push(answer.proof);
      else unresolved = true;
    }
    if (!works.length) continue;
    const best = works.reduce((a, b) => (b.answer.cost < a.answer.cost ? b : a));
    return { status: "unlocked", ...best, tied: works.filter((w) => w !== best).map((w) => ({ edit: w.edit, proof: w.answer.proof })), proofs, solved, unresolved };
  }
  return { status: "impossible", proofs, solved, unresolved };
}
