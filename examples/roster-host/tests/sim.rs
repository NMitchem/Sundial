//! Plans come from four kinds of author: careful, slow, careless and dishonest.
//! Requests are lost, re-sent and reordered by crashes. Afterward every repair
//! the ward accepted must be legal, built on the roster it replaced, and
//! announced exactly once to exactly the people it changed. Where the host says
//! no repair could cost less than some price, a full search must not find one.

mod model;

use charpente::View;
use charpente::core::job::{JobRow, JobStatus};
use charpente::core::table::Codec as _;
use charpente::http::{Method, Request};
use charpente_sim::Sim;
use charpente_sim::drive::Drive;
use model::{Notifier, cheaper, legal};
use roster_host::roster::{Case, Day, Nurse, Proof};
use roster_host::{Absence, Accepted, Decline, Notify, Proposal, Revision, build_app};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

charpente_sim::sim_tests! {
    accepted_repairs_are_legal_current_and_announced_once require [
        "repair:accepted", "repair:outdated", "repair:illegal", "repair:price", "repair:proof",
        "floor:cheapest", "floor:lower", "floor:none",
        "notified:checked", "notified:repeat_ignored",
    ],
}

const DAYS: usize = 10;

/// Five or six people, one of each shift a day, and some slack.
fn ward(sim: &mut Sim) -> Case {
    let staff = sim.input().between("staff", 5, 6) as usize;
    let mut roster = vec![vec![None; DAYS]; staff];
    for d in 0..DAYS {
        roster[(d / 2) % staff][d] = Some(0);
        roster[(d / 2 + 2) % staff][d] = Some(1);
    }
    Case {
        days: DAYS as u32,
        shifts: vec!["Early".into(), "Late".into()],
        forbidden: vec![vec![1, 0]],
        need: vec![vec![1, 1]; DAYS],
        nurses: vec![
            Nurse {
                max_run: 4,
                max_shifts: 7,
                worked: 0,
                run: 0,
                last: None
            };
            staff
        ],
        roster,
        absent: Vec::new(),
        keep: Vec::new(),
        from: 1,
        price: None,
    }
}

/// Fill each empty shift with someone who's off, one day at a time.
fn fill(case: &Case) -> Option<Vec<Vec<Day>>> {
    let mut plan = case.roster.clone();
    for a in &case.absent {
        plan[a[0] as usize][a[1] as usize] = None;
    }
    for d in case.from as usize..DAYS {
        for s in 0..2u8 {
            if plan.iter().any(|row| row[d] == Some(s)) {
                continue;
            }
            let n = (0..plan.len()).find(|&n| {
                let mut row = plan[n].clone();
                row[d] = Some(s);
                let mut alone = case.clone();
                alone.need = vec![vec![0, 0]; DAYS];
                let mut trial = plan.clone();
                trial[n] = row;
                plan[n][d].is_none() && legal(&alone, &trial).is_ok()
            })?;
            plan[n][d] = Some(s);
        }
    }
    Some(plan)
}

/// One mistake, of a kind people make, in an otherwise good plan.
fn slip(sim: &mut Sim, case: &Case, roster: &mut [Vec<Day>], nurse: usize) {
    let row = &mut roster[nurse];
    match *sim
        .input()
        .pick("slip", &["cell", "past", "run", "overtime", "away"])
    {
        "past" => row[0] = if row[0].is_none() { Some(0) } else { None },
        // Keep going until it's one day too many.
        "run" => {
            let start = sim.input().between("run_from", 1, 5) as usize;
            for day in &mut row[start..=start + case.nurses[nurse].max_run as usize] {
                *day = day.or(Some(1));
            }
        }
        "overtime" => {
            let most = case.nurses[nurse].max_shifts as usize;
            for d in (1..DAYS).filter(|d| d % 5 != 4) {
                if row.iter().flatten().count() <= most && row[d].is_none() {
                    row[d] = Some(1);
                }
            }
        }
        "away" => {
            if let Some(a) = case.absent.last() {
                roster[a[0] as usize][a[1] as usize] = Some(1);
            }
        }
        _ => {
            let day = sim.input().between("slip_day", 0, DAYS as u64 - 1) as usize;
            row[day] = *sim.input().pick("slip_to", &[None, Some(0), Some(1)]);
        }
    }
}

/// A proof worked out by hand. An empty shift is worth what it costs to call in
/// someone who's off, and the other shift that day is worth enough to keep its
/// own person there.
fn proof(case: &Case) -> String {
    let mut rules = Vec::new();
    for d in case.from as usize..DAYS {
        let empty = |s: u8| {
            !(0..case.nurses.len()).any(|n| {
                case.roster[n][d] == Some(s) && !case.absent.contains(&vec![n as u32, d as u32])
            })
        };
        if empty(0) || empty(1) {
            for s in 0..2 {
                let worth = if empty(s) {
                    2 + u32::from(d % 7 > 4)
                } else {
                    1
                };
                rules.push(format!(r#"[["need",{d},{s}],{worth}]"#));
            }
        }
    }
    format!(r#"{{"unit":1,"rules":[{}]}}"#, rules.join(","))
}

/// A proof that leans on something it shouldn't, or on rounding.
fn forge(sim: &mut Sim, case: &Case) -> String {
    let day = case.absent.last().map_or(5, |a| a[1]);
    let rule = match *sim.input().pick(
        "forgery",
        &["past", "sign", "limit", "twice", "huge", "unit"],
    ) {
        "past" => r#"[["need",0,0],9]"#.to_string(),
        "sign" => r#"[["cap",0],9]"#.to_string(),
        // A rest rule the ward doesn't have.
        "limit" => format!(r#"[["after",0,{day},[0],[1]],-9]"#),
        "twice" => format!(r#"[["after",0,{day},[1,1],[0]],-9]"#),
        "huge" => format!(r#"[["need",{day},0],{}]"#, (1u64 << 53) - 6),
        _ => return r#"{"unit":0,"rules":[]}"#.to_string(),
    };
    format!(r#"{{"unit":1,"rules":[{rule}]}}"#)
}

/// What changing to `plan` costs.
fn price(case: &Case, plan: &[Vec<Day>]) -> u32 {
    let mut total = 0;
    for (n, row) in plan.iter().enumerate() {
        for (d, now) in row.iter().enumerate().skip(case.from as usize) {
            let away = case.absent.contains(&vec![n as u32, d as u32]);
            if *now != case.roster[n][d] && !away {
                total += model::price(case, n, d);
            }
        }
    }
    total
}

fn accepted_repairs_are_legal_current_and_announced_once(sim: &mut Sim) -> Result<(), String> {
    let calm = Arc::new(AtomicBool::new(false));
    sim.remote(roster_host::NOTIFIER, Notifier::new(Arc::clone(&calm)));

    // The script, written by someone who assumes each request lands in order.
    let mut case = ward(sim);
    let (mut revision, mut before) = (1, None::<(u32, Case)>);
    let mut script = vec![Request::new(Method::Post, "/wards/1").json(&case)];
    let mut plans: BTreeMap<usize, Proposal> = BTreeMap::new();
    // What each of these requests says, and the plans that came with a forged proof.
    let (mut noes, mut absences, mut forgeries) =
        (BTreeMap::new(), BTreeMap::new(), BTreeSet::new());
    for _ in 0..sim.input().between("steps", 10, 24) {
        let kind = *sim.input().pick(
            "step",
            &[
                "careful",
                "absence",
                "declined",
                "slow",
                "careless",
                "dishonest",
            ],
        );
        if kind == "absence" || kind == "declined" {
            let nurse = sim
                .input()
                .between("nurse", 0, case.nurses.len() as u64 - 1) as u32;
            let day = sim.input().between("day", 1, DAYS as u64 - 1) as u32;
            let pair = vec![nurse, day];
            if kind == "declined" {
                if !case.absent.contains(&pair) && !case.keep.contains(&pair) && case.keep.len() < 3
                {
                    script.push(
                        Request::new(Method::Post, "/wards/1/declined")
                            .json(&Decline { nurse, day }),
                    );
                    before = Some((revision, case.clone()));
                    noes.insert(script.len() - 1, pair.clone());
                    case.keep.push(pair);
                    revision += 1;
                }
                continue;
            }
            if !case.absent.contains(&pair) && case.absent.len() < 4 {
                script.push(
                    Request::new(Method::Post, "/wards/1/absences").json(&Absence { nurse, day }),
                );
                before = Some((revision, case.clone()));
                absences.insert(script.len() - 1, pair.clone());
                case.keep.retain(|k| *k != pair);
                case.absent.push(pair);
                revision += 1;
            }
            continue;
        }
        // A slow author worked from the roster as it was before the last change.
        let (seen, from) = match (&before, kind) {
            (Some((r, c)), "slow") => (*r, c.clone()),
            _ => (revision, case.clone()),
        };
        let Some(mut roster) = fill(&from) else {
            continue;
        };
        let mut cost = price(&from, &roster);
        if kind == "careless" {
            let nurse = sim
                .input()
                .between("slip_nurse", 0, roster.len() as u64 - 1) as usize;
            slip(sim, &from, &mut roster, nurse);
            cost = price(&from, &roster);
        }
        let mut evidence = sim
            .input()
            .pick("proof", &[true, false])
            .then(|| proof(&from));
        let mut forged = false;
        if kind == "dishonest" {
            forged = *sim.input().pick("forged", &[true, false]);
            if forged {
                evidence = Some(forge(sim, &from));
            } else {
                cost = cost.saturating_sub(1);
            }
        }
        let plan = Proposal {
            revision: seen,
            cost,
            roster,
            proof: evidence,
        };
        if seen == revision
            && !forged
            && cost == price(&case, &plan.roster)
            && legal(&case, &plan.roster).is_ok()
        {
            before = Some((revision, case.clone()));
            case.roster = plan.roster.clone();
            revision += 1;
        }
        if forged {
            forgeries.insert(script.len());
        }
        plans.insert(script.len(), plan.clone());
        script.push(Request::new(Method::Post, "/wards/1/repairs").json(&plan));
    }

    let timed: Vec<(Duration, Request)> = script
        .into_iter()
        .enumerate()
        .map(|(i, r)| (Duration::from_millis(20 + 40 * i as u64), r))
        .collect();
    let drive = Drive::new(sim, |sim| {
        build_app(Box::new(sim.disk()), Box::new(sim.entropy()))
    });
    let phase = drive.faulted_phase(&timed, Duration::from_secs(3))?;
    calm.store(true, Ordering::Relaxed);
    let Some(recovered) = drive.recover(&phase, Duration::from_secs(600))? else {
        return Ok(());
    };
    for answer in phase.answers.iter().flatten() {
        let body = String::from_utf8_lossy(&answer.1);
        for (reason, key) in [
            ("outdated", "repair:outdated"),
            ("illegal", "repair:illegal"),
            ("price", "repair:price"),
            ("proof", "repair:proof"),
        ] {
            if answer.0 == 409 && body.contains(&format!("\"reason\":\"{reason}\"")) {
                sim.cover(key);
            }
        }
    }

    let snap = recovered
        .kernel
        .app()
        .db()
        .snapshot()
        .map_err(|e| e.to_string())?;
    let mut history = Vec::new();
    for row in snap.scan::<Revision>().map_err(|e| e.to_string())? {
        let case: Case = serde_json::from_str(&row.case).map_err(|e| e.to_string())?;
        history.push((row.number, row.kind, case, (row.cost, row.floor, row.proof)));
    }
    history.sort_by_key(|(number, ..)| *number);
    if history.is_empty() {
        sim.give_up("the ward was never published, so no repair was judged", "");
        return Ok(());
    }

    // Each accepted repair against the revision it replaced.
    let mut expected = Vec::new();
    for pair in history.windows(2) {
        let [(was, _, old, _), (now, kind, new, (stated, floor, shown))] = pair else {
            unreachable!()
        };
        if *now != was + 1 {
            return Err(format!("revision {was} is followed by {now}"));
        }
        // Each kind of change touches one thing and leaves the rest alone.
        let mut wanted = old.clone();
        match kind.as_str() {
            "absence" => {
                let pair = new.absent.last().cloned().unwrap_or_default();
                wanted.keep.retain(|k| *k != pair);
                wanted.absent.push(pair);
            }
            "declined" => wanted
                .keep
                .push(new.keep.last().cloned().unwrap_or_default()),
            _ => wanted.roster = new.roster.clone(),
        }
        if *new != wanted {
            return Err(format!("revision {now}, {kind}, changed something else"));
        }
        if kind != "repair" {
            continue;
        }
        legal(old, &new.roster)
            .map_err(|why| format!("revision {now} accepted an illegal repair: {why}"))?;
        let cost = price(old, &new.roster);
        let wanted = |p: &&Proposal| p.roster == new.roster;
        if !plans.values().filter(wanted).any(|p| p.revision == *was) {
            return Err(format!(
                "revision {now} accepted a plan that wasn't built on revision {was}"
            ));
        }
        if !plans
            .values()
            .filter(wanted)
            .any(|p| p.revision == *was && p.cost == cost)
        {
            return Err(format!(
                "revision {now} accepted a plan that misstated its cost of {cost}"
            ));
        }
        if *stated != Some(cost) || floor.is_some() != shown.is_some() {
            return Err(format!(
                "revision {now} cost {cost} and is on record as {stated:?} with floor {floor:?}"
            ));
        }
        if let (Some(floor), Some(shown)) = (*floor, shown) {
            // Worked out for the roster it replaced, not for the new one.
            let proof: Proof = serde_json::from_str(shown).map_err(|e| e.to_string())?;
            if old.floor(&proof) != Ok(i64::from(floor)) {
                return Err(format!(
                    "revision {now}'s floor of {floor} isn't its proof's"
                ));
            }
            if let Some(plan) = cheaper(old, floor) {
                let found = price(old, &plan);
                return Err(format!(
                    "revision {now} claims nothing costs less than {floor}, but this costs {found}: {plan:?}"
                ));
            }
            sim.cover(if floor == cost {
                "floor:cheapest"
            } else {
                "floor:lower"
            });
        } else {
            sim.cover("floor:none");
        }
        for n in 0..new.nurses.len() {
            let own = |d: &usize| {
                old.roster[n][*d] != new.roster[n][*d]
                    && !old.absent.contains(&vec![n as u32, *d as u32])
            };
            if (0..DAYS).any(|d| own(&d)) {
                expected.push(format!("ward=1&revision={now}&nurse={n}"));
            }
        }
        sim.cover("repair:accepted");
    }

    // A no and an absence are facts. Neither can be lost, and an absence can't be refused.
    for (i, pair) in &noes {
        let kept = history
            .iter()
            .any(|(_, kind, c, _)| kind == "declined" && c.keep.contains(pair));
        if phase.succeeded(*i) && !kept && !recovered.excuse_absence(*i, "the no") {
            return Err(format!("the no to {pair:?} was accepted and then lost"));
        }
    }
    for (i, pair) in &absences {
        if phase.answers[*i].as_ref().is_some_and(|a| a.0 == 400) {
            return Err(format!("the absence {pair:?} was refused"));
        }
    }
    if let Some(i) = forgeries.iter().find(|i| phase.succeeded(**i)) {
        return Err(format!("a forged proof was accepted: {:?}", plans[i].proof));
    }

    // A repair the host said yes to must still be there.
    for (i, plan) in &plans {
        let on_record = history.iter().find(|(number, kind, c, _)| {
            kind == "repair" && *number == plan.revision + 1 && c.roster == plan.roster
        });
        let kept = on_record.is_some();
        // The answer its author got has to match the record.
        if phase.succeeded(*i)
            && let (Some((_, _, _, (_, floor, _))), Some(answer)) = (on_record, &phase.answers[*i])
        {
            let said: Accepted = serde_json::from_slice(&answer.1).map_err(|e| e.to_string())?;
            if said.floor != *floor {
                return Err(format!("told {:?}, recorded {floor:?}", said.floor));
            }
        }
        if phase.succeeded(*i) && !kept && !recovered.excuse_absence(*i, "the accepted repair") {
            return Err(format!(
                "the repair built on revision {} was accepted and then lost",
                plan.revision
            ));
        }
    }

    // One message per person changed, and none to anyone else.
    // A message that ran out of tries is sent again under the same key, so its
    // dead row is fine as long as a later one got through.
    let mut told: BTreeMap<(u32, u32), bool> = BTreeMap::new();
    for row in snap.scan::<JobRow>().map_err(|e| e.to_string())? {
        if row.outbound_key.is_some() {
            let job = Notify::decode(&mut &row.payload[..]).map_err(|e| e.to_string())?;
            *told.entry((job.revision, job.nurse)).or_default() |= row.status == JobStatus::Done;
        }
    }
    if let Some(((revision, nurse), _)) = told.iter().find(|(_, done)| !**done) {
        return Err(format!(
            "nurse {nurse} was never told about revision {revision}"
        ));
    }
    let (mut sent, repeats) = sim.with_remote(roster_host::NOTIFIER, |n: &Notifier| {
        (n.sent.clone(), n.repeats)
    });
    sent.sort();
    expected.sort();
    if sent != expected {
        return Err(format!(
            "messages sent {sent:?}, but the repairs call for {expected:?}"
        ));
    }
    if !sent.is_empty() {
        sim.cover("notified:checked");
    }
    if repeats > 0 {
        sim.cover("notified:repeat_ignored");
    }
    Ok(())
}
