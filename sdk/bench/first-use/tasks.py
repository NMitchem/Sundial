"""Cases, answers and grading for the first-use test. See README.md.

Every answer here comes from enumerating all plans. Nothing imports Sundial.

  python3 tasks.py make DIR             write DIR/<task>.json, the case an agent sees
  python3 tasks.py grade TASK SCRIPT    run SCRIPT on that case and the held-out ones
"""
import itertools, json, random, subprocess, sys, tempfile
from pathlib import Path

HELD_OUT = 20
PEOPLE = "Ada Ben Cleo Dev Eli Fay Gus Hana Ivo Jun Kit Lou".split()


def plans(rows, cols, cost, room=None):
    """Every way to give each row one allowed column, within each column's room."""
    room = dict(room or {c: 1 for c in cols})
    chosen = {}

    def step(i):
        if i == len(rows):
            yield dict(chosen)
            return
        for c in cols:
            if room[c] and c in cost[rows[i]]:
                room[c] -= 1
                chosen[rows[i]] = c
                yield from step(i + 1)
                room[c] += 1

    yield from step(0)


def total(plan, cost):
    return sum(cost[r][c] for r, c in plan.items())


def table(rng, rows, cols, chance, low, high):
    return {r: {c: rng.randint(low, high) for c in cols if rng.random() < chance} for r in rows}


def is_plan(p, rows, cost, room=None):
    if not isinstance(p, dict) or set(p) != set(rows) or any(p[r] not in cost[r] for r in rows):
        return False
    used = list(p.values())
    return all(used.count(c) <= (room or {}).get(c, 1) for c in used)


class Clinic:
    """A sick call, with a limit on how many other posts may change."""

    model = "assignment"

    def make(rng):
        posts = ["Front desk", "Triage", "Bloods", "Pharmacy", "Recovery", "Ward"][: rng.choice([5, 6])]
        staff = rng.sample(PEOPLE, len(posts) + 2)
        pay = table(rng, posts, staff, 0.45, 60, 140)
        ranked = sorted(plans(posts, staff, pay), key=lambda p: total(p, pay))
        if not ranked or len(ranked) > 1 and total(ranked[0], pay) == total(ranked[1], pay):
            return None  # the starting plan must be unambiguous
        return {"posts": posts, "staff": staff, "pay": pay, "calledOut": rng.choice(list(ranked[0].values())),
                "maxOtherChanges": 1, "request": {"post": rng.choice(posts), "person": rng.choice(staff)}}

    def solve(d):
        every = list(plans(d["posts"], d["staff"], d["pay"]))
        best = min(every, key=lambda p: total(p, d["pay"]))
        post = next(k for k, v in best.items() if v == d["calledOut"])
        cover = {}
        for p in every:
            moved = sum(p[k] != best[k] for k in best if k != post)
            if d["calledOut"] not in p.values() and moved <= d["maxOtherChanges"]:
                cover[p[post]] = min(total(p, d["pay"]), cover.get(p[post], 10**9))
        r = d["request"]
        asked = [total(p, d["pay"]) for p in every if p[r["post"]] == r["person"]]
        return {"best": best, "post": post, "cover": cover, "request": min(asked, default=None)}

    def check(d, out, key):
        rows, pay = d["posts"], d["pay"]
        before = is_plan(out["plan"], rows, pay) and out["cost"] == total(out["plan"], pay) == total(key["best"], pay)
        cover = out["cover"]
        after = {c["person"]: c["cost"] for c in cover} == key["cover"] and len(cover) == len(key["cover"])
        after = after and [c["cost"] for c in cover] == sorted(c["cost"] for c in cover)
        for c in cover:
            p = c["plan"]
            after = after and is_plan(p, rows, pay) and p[key["post"]] == c["person"] and total(p, pay) == c["cost"]
            after = after and d["calledOut"] not in p.values()
            after = after and sum(p[k] != key["best"][k] for k in rows if k != key["post"]) <= d["maxOtherChanges"]
        return before, after, same_request(out, key, "cost")

    def features(d, key):
        return {"needs a second move": len(key["cover"]) > 0 and any(k not in d["pay"][key["post"]] or k in key["best"].values() for k in key["cover"]),
                "nobody can cover": not key["cover"]}

    shown = ["needs a second move"]
    quota = {"needs a second move": 5, "nobody can cover": 2}


class Tutors:
    """Live choices for one student after a tutor withdraws."""

    model = "assignment"

    def make(rng):
        students = ["Maths 1", "Maths 2", "Physics", "Latin", "Biology", "History"][: rng.choice([5, 6])]
        tutors = rng.sample(PEOPLE, len(students) + 1)
        fee = table(rng, students, tutors, 0.5, 20, 70)
        every = list(plans(students, tutors, fee))
        if len(every) < 3:
            return None
        base = rng.choice(every)
        agreed = rng.sample(students, rng.choice([1, 2]))
        free = [s for s in students if s not in agreed]
        key = [p for p in every if all(p[s] == base[s] for s in agreed)]
        best = min(key, key=lambda p: total(p, fee))
        lost = rng.choice(free)
        return {"students": students, "tutors": tutors, "fee": fee,
                "agreed": [{"student": s, "tutor": base[s]} for s in agreed],
                "withdrawn": {"student": lost, "tutor": best[lost]}, "asking": rng.choice(free),
                "request": {"student": rng.choice(free), "tutor": rng.choice(tutors)}}

    def solve(d):
        every = [p for p in plans(d["students"], d["tutors"], d["fee"]) if all(p[a["student"]] == a["tutor"] for a in d["agreed"])]
        w, r = d["withdrawn"], d["request"]
        left = [p for p in every if p[w["student"]] != w["tutor"]]
        choices = {}
        for p in left:
            t = p[d["asking"]]
            choices[t] = min(total(p, d["fee"]), choices.get(t, 10**9))
        asked = [total(p, d["fee"]) for p in left if p[r["student"]] == r["tutor"]]
        return {"cost": min(total(p, d["fee"]) for p in every), "choices": choices, "request": min(asked, default=None)}

    def check(d, out, key):
        rows, fee, w = d["students"], d["fee"], d["withdrawn"]

        def good(p, cost):
            return is_plan(p, rows, fee) and total(p, fee) == cost and all(p[a["student"]] == a["tutor"] for a in d["agreed"])

        before = good(out["plan"], out["cost"]) and out["cost"] == key["cost"]
        got = out["choices"]
        after = {c["tutor"]: c["cost"] for c in got} == key["choices"] and len(got) == len(key["choices"])
        after = after and [c["cost"] for c in got] == sorted(c["cost"] for c in got)
        for c in got:
            after = after and good(c["plan"], c["cost"]) and c["plan"][d["asking"]] == c["tutor"] and c["plan"][w["student"]] != w["tutor"]
        return before, after, same_request(out, key, "cost")

    def features(d, key):
        open_now = [t for t in d["fee"][d["asking"]] if t not in [a["tutor"] for a in d["agreed"]]
                    and not (d["asking"] == d["withdrawn"]["student"] and t == d["withdrawn"]["tutor"])]
        return {"has a dead end": 0 < len(key["choices"]) < len(open_now), "withdrawal breaks the plan": not key["choices"]}

    shown = ["has a dead end"]
    quota = {"has a dead end": 5, "withdrawal breaks the plan": 2}


class Render:
    """One exact budget of minutes, then a different budget."""

    model = "allocation"

    def make(rng):
        names = ["Title", "Storm", "Market", "Chase", "Credits"][: rng.choice([4, 5])]
        scenes = []
        for n in names:
            gains = sorted((rng.randint(-4, 20) for _ in range(rng.randint(3, 6))), reverse=True)
            scenes.append({"id": n, "gains": gains, "min": rng.choice([0, 0, 1, 2])})
        low, high = sum(s["min"] for s in scenes), sum(len(s["gains"]) for s in scenes)
        return {"scenes": scenes, "budget": rng.randint(low, high), "newBudget": rng.randint(max(0, low - 2), high + 3),
                "target": rng.randint(20, 190)}

    def solve(d):
        best = {}
        for a in itertools.product(*(range(s["min"], len(s["gains"]) + 1) for s in d["scenes"])):
            v = sum(sum(s["gains"][:n]) for s, n in zip(d["scenes"], a))
            best[sum(a)] = max(v, best.get(sum(a), -(10**9)))
        reach = [b for b, v in best.items() if v >= d["target"]]
        return {"best": best, "request": min(reach, default=None)}

    def check(d, out, key):
        def good(part, budget):
            if budget not in key["best"]:
                return part is None
            m = part["minutes"]
            return (set(m) == {s["id"] for s in d["scenes"]} and sum(m.values()) == budget
                    and all(s["min"] <= m[s["id"]] <= len(s["gains"]) for s in d["scenes"])
                    and sum(sum(s["gains"][: m[s["id"]]]) for s in d["scenes"]) == part["value"] == key["best"][budget])

        return good(out["before"], d["budget"]), good(out["after"], d["newBudget"]), out["request"]["budget"] == key["request"]

    def features(d, key):
        fits = d["newBudget"] in key["best"]
        return {"new budget works": fits and d["newBudget"] != d["budget"], "new budget cannot be spent": not fits}

    shown = ["new budget works"]
    quota = {"new budget works": 5, "new budget cannot be spent": 3}


class Studio:
    """Bookings in one room, with cleaning time between them."""

    model = "schedule"

    def make(rng):
        names = rng.sample("Amber Birch Cedar Delta Ember Flint Grove Haven Iris Jade".split(), rng.choice([8, 9]))
        bookings = []
        for n in names:
            start = 15 * rng.randint(36, 72)
            bookings.append({"id": n, "start": start, "end": start + 15 * rng.randint(3, 11), "fee": 10 * rng.randint(5, 40)})
        confirmed = rng.sample(names, rng.choice([1, 2]))
        d = {"bookings": bookings, "cleaningMinutes": 15, "confirmed": confirmed}
        if not Studio.fits(d, confirmed):
            return None
        rest = [n for n in names if n not in confirmed]
        return {**d, "mustHave": rng.choice(rest), "request": {"bookings": rng.sample(rest, 2)}}

    def fits(d, ids):
        b = sorted((x for x in d["bookings"] if x["id"] in ids), key=lambda x: x["start"])
        return all(x["end"] + d["cleaningMinutes"] <= y["start"] for x, y in zip(b, b[1:]))

    def fee(d, ids):
        return sum(b["fee"] for b in d["bookings"] if b["id"] in ids)

    def best(d, needed):
        names = [b["id"] for b in d["bookings"]]
        sets = (c for n in range(len(names) + 1) for c in itertools.combinations(names, n))
        return max((Studio.fee(d, c) for c in sets if set(needed) <= set(c) and Studio.fits(d, c)), default=None)

    def solve(d):
        out = [c for c in d["confirmed"] if not Studio.fits(d, [c, d["mustHave"]])]
        keep = [c for c in d["confirmed"] if c not in out] + [d["mustHave"]]
        return {"before": Studio.best(d, d["confirmed"]), "released": out, "keep": keep, "after": Studio.best(d, keep),
                "request": Studio.best(d, d["confirmed"] + d["request"]["bookings"])}

    def check(d, out, key):
        def good(part, needed, value):
            ids = part["bookings"]
            return (len(set(ids)) == len(ids) and set(needed) <= set(ids) <= {b["id"] for b in d["bookings"]}
                    and Studio.fits(d, ids) and Studio.fee(d, ids) == part["fee"] == value)

        a = out["after"]
        return (good(out["before"], d["confirmed"], key["before"]),
                good(a, key["keep"], key["after"]) and sorted(a["released"]) == sorted(key["released"]),
                same_request(out, key, "fee"))

    def features(d, key):
        tight = Studio.best({**d, "cleaningMinutes": 0}, d["confirmed"])
        return {"releases a booking": bool(key["released"]), "cleaning time matters": tight != key["before"]}

    shown = ["releases a booking", "cleaning time matters"]
    quota = {"releases a booking": 5, "cleaning time matters": 5}


class Cases:
    """Maximize fit when a caseworker can hold several cases, then one leaves."""

    model = "assignment"

    def make(rng):
        cases = [f"Case {c}" for c in "ABCDEF"[: rng.choice([5, 6])]]
        workers = rng.sample(PEOPLE, rng.choice([3, 4]))
        d = {"cases": cases, "workers": [{"name": w, "maxCases": rng.randint(1, 3)} for w in workers],
             "fit": table(rng, cases, workers, 0.7, 1, 10), "leaving": rng.choice(workers),
             "request": {"case": rng.choice(cases), "worker": rng.choice(workers)}}
        return d if Cases.solve(d)["before"] is not None else None

    def solve(d):
        room = {w["name"]: w["maxCases"] for w in d["workers"]}
        every = list(plans(d["cases"], list(room), d["fit"], room))
        r = d["request"]

        def top(keep):
            return max((total(p, d["fit"]) for p in every if keep(p)), default=None)

        return {"before": top(lambda p: True), "after": top(lambda p: d["leaving"] not in p.values()),
                "request": top(lambda p: p[r["case"]] == r["worker"])}

    def check(d, out, key):
        room = {w["name"]: w["maxCases"] for w in d["workers"]}

        def good(part, value):
            return is_plan(part["plan"], d["cases"], d["fit"], room) and total(part["plan"], d["fit"]) == part["fit"] == value

        a = out["after"]
        after = a is None if key["after"] is None else good(a, key["after"]) and d["leaving"] not in a["plan"].values()
        return good(out["before"], key["before"]), after, same_request(out, key, "fit")

    def features(d, key):
        room = {w["name"]: 1 for w in d["workers"]}
        single = next(plans(d["cases"], list(room), d["fit"], room), None)
        return {"someone holds two": single is None, "can lose them": key["after"] is not None, "cannot lose them": key["after"] is None}

    shown = ["someone holds two", "can lose them"]
    quota = {"can lose them": 5, "cannot lose them": 3}


TASKS = {"clinic": Clinic, "tutors": Tutors, "render": Render, "studio": Studio, "cases": Cases}


def same_request(out, key, unit):
    r = out["request"]
    return r["possible"] is (key["request"] is not None) and r[unit] == key["request"]


def draw(name):
    """The shown case, then held-out cases that meet the task's quotas."""
    task, rng = TASKS[name], random.Random(f"first-use-1:{name}")

    def fresh():
        while True:
            d = task.make(rng)
            if d is not None:
                key = task.solve(d)
                return d, key, {**task.features(d, key), "request works": key["request"] is not None,
                                "request fails": key["request"] is None}

    while True:
        d, key, f = fresh()
        if f["request fails"] and all(f[k] for k in task.shown):
            cases = [(d, key)]
            break
    owed = {**task.quota, "request works": 5, "request fails": 5}
    while len(cases) <= HELD_OUT:
        d, key, f = fresh()
        room = HELD_OUT + 1 - len(cases)
        if room > max(owed.values()) + 3 or any(f[k] and owed[k] > 0 for k in owed) or max(owed.values()) <= 0:
            cases.append((d, key))
            for k in owed:
                owed[k] -= bool(f[k])
    assert max(owed.values()) <= 0, (name, owed)
    return cases


def run(script, case, folder):
    path = Path(folder) / "case.json"
    path.write_text(json.dumps(case))
    try:
        p = subprocess.run(["node", str(script), str(path)], capture_output=True, text=True, timeout=20, cwd=Path(script).parent)
        return json.loads(p.stdout), p.stderr
    except (subprocess.TimeoutExpired, json.JSONDecodeError) as e:
        return None, str(e)


def grade(name, script):
    task, rows = TASKS[name], []
    with tempfile.TemporaryDirectory() as folder:
        for d, key in draw(name):
            out, note = run(Path(script).resolve(), d, folder)
            try:
                before, after, request = task.check(d, out, key)
            except (TypeError, KeyError, AttributeError) as e:
                before = after = request = False
                note = f"{type(e).__name__}: {e}. {note}"
            rows.append({"before": bool(before), "after": bool(after), "request": bool(request), "note": note.strip()[-300:]})
    right = [r["before"] and r["after"] and r["request"] for r in rows]
    return {"task": name, "shown": {k: rows[0][k] for k in ("before", "after", "request")}, "heldOutCorrect": sum(right[1:]),
            "heldOut": HELD_OUT, "misses": [{"case": i, **r} for i, r in enumerate(rows) if not right[i]]}


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "make":
        for name in TASKS:
            (Path(sys.argv[2]) / f"{name}.json").write_text(json.dumps(draw(name)[0][0], indent=2) + "\n")
    elif len(sys.argv) == 4 and sys.argv[1] == "grade":
        print(json.dumps(grade(sys.argv[2], sys.argv[3])))
    else:
        sys.exit(__doc__)
