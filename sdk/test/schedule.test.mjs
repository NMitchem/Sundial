import test from "node:test";
import assert from "node:assert/strict";
import { schedule } from "sundial-live";

const activities = [
  { id: "am", start: 9, end: 10, value: 4 },
  { id: "pm", start: 10, end: 12, value: 6 },
  { id: "long", start: 9, end: 12, value: 9 },
  { id: "prep", start: 7, end: 9, value: -1 },
];

test("opportunity cost, touching endpoints and mandatory negative value", () => {
  const p = schedule(activities);
  assert.deepEqual(p.solve().ids, ["am", "pm"]);
  assert.equal(p.options().find((x) => x.id === "long").loss, 1);
  assert.equal(p.preview("long").value, 9);
  assert.equal(p.lock("prep").value, 9);
  assert.deepEqual(p.preview("long").ids, ["prep", "long"]);
  assert.equal(p.options().length, 3);
  assert.equal(p.unlock("prep").value, 10);
  assert.ok(Object.isFrozen(p.options()) && Object.isFrozen(p.solve().ids));
});

test("conflict repair names precisely the necessary unlocks and preserves unrelated locks", () => {
  const p = schedule(activities);
  for (const id of ["am", "pm", "prep"]) p.lock(id);
  const before = p.solve();
  assert.deepEqual(p.lock("long").conflict, ["am", "pm"]);
  assert.equal(p.options().length, 0);
  const repair = p.repair("long");
  assert.deepEqual(repair.release, ["am", "pm"]);
  assert.deepEqual(repair.result.ids, ["prep", "long"]);
  assert.equal(p.solve(), before);
  assert.deepEqual(p.clear().ids, ["am", "pm"]);
});

test("bad inputs fail closed and later mutation cannot change the compiled graph", () => {
  const copy = structuredClone(activities);
  const p = schedule(copy);
  copy[0].value = 500;
  assert.equal(p.preview("am").value, 10);
  assert.throws(() => p.lock("absent"), RangeError);
  assert.throws(() => schedule([...activities, activities[0]]), RangeError);
  for (const extra of [
    { end: 9 },
    { value: Infinity },
    { value: Number.MAX_SAFE_INTEGER },
    { start: 7.3 },
  ]) {
    assert.throws(() => schedule([{ ...activities[0], ...extra }, activities[1]]), RangeError);
  }
  assert.equal(schedule([]).solve().value, 0);
});

test("a tied preview and its commit show the same actual screenings", () => {
  const p = schedule([
    { id: "lead", start: 0, end: 1, value: 1 },
    { id: "early", start: 1, end: 3, value: 5 },
    { id: "late", start: 2, end: 5, value: 5 },
  ]);
  const preview = p.preview("lead");
  assert.deepEqual(preview.ids, ["lead", "early"]);
  assert.deepEqual(p.lock("lead"), preview);
});
