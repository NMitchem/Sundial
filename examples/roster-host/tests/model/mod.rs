//! The world outside the app, and the rules written out a second time.

use charpente::core::io::{OutboundCall, OutboundReply};
use charpente_sim::outbound::Remote;
use charpente_sim::rng::Rng;
use roster_host::roster::{Case, Day};
use std::collections::BTreeMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

/// Sends each message once per idempotency key. It's sometimes busy, and it
/// sometimes sends the message and then reports an error anyway.
pub struct Notifier {
    pub calm: Arc<AtomicBool>,
    by_key: BTreeMap<String, String>,
    /// The body of every message sent.
    pub sent: Vec<String>,
    /// How many repeats it ignored.
    pub repeats: u32,
}

impl Notifier {
    pub fn new(calm: Arc<AtomicBool>) -> Notifier {
        Notifier {
            calm,
            by_key: BTreeMap::new(),
            sent: Vec::new(),
            repeats: 0,
        }
    }
}

impl Remote for Notifier {
    fn handle(&mut self, call: &OutboundCall, rng: &mut Rng) -> OutboundReply {
        let reply = |status| OutboundReply {
            status,
            headers: Vec::new(),
            body: Vec::new(),
        };
        if !self.calm.load(Ordering::Relaxed) && rng.chance(0.2) {
            return reply(503);
        }
        let body = String::from_utf8(call.body.clone()).expect("a form");
        let key = call
            .headers
            .iter()
            .find(|(name, _)| name.eq_ignore_ascii_case("idempotency-key"));
        if let Some((_, key)) = key
            && self.by_key.insert(key.clone(), body.clone()).is_some()
        {
            self.repeats += 1;
            return reply(200);
        }
        self.sent.push(body);
        if !self.calm.load(Ordering::Relaxed) && rng.chance(0.2) {
            reply(500)
        } else {
            reply(200)
        }
    }
}

/// Whether `plan` is legal for `case`, rule by rule over whole rows. It shares
/// no code with `src/roster.rs`, so a fault there can't excuse itself.
pub fn legal(case: &Case, plan: &[Vec<Day>]) -> Result<(), String> {
    let (days, from) = (case.days as usize, case.from as usize);
    for (n, nurse) in case.nurses.iter().enumerate() {
        let row = &plan[n];
        if row[..from] != case.roster[n][..from] {
            return Err(format!("nurse {n}'s past was rewritten"));
        }
        for pair in &case.keep {
            let d = pair[1] as usize;
            if pair[0] as usize == n && row[d] != case.roster[n][d] {
                return Err(format!("nurse {n} said no to changing day {d}"));
            }
        }
        for pair in &case.absent {
            if pair[0] as usize == n && row[pair[1] as usize].is_some() {
                return Err(format!("nurse {n} works day {} while away", pair[1]));
            }
        }
        // The days before the roster, then the roster, as one line of work.
        let mut line: Vec<Day> = vec![Some(0); nurse.run as usize];
        if let Some(d) = line.last_mut() {
            *d = nurse.last;
        }
        line.extend(row);
        if line
            .windows(2)
            .any(|w| matches!(w, [Some(a), Some(b)] if case.forbidden.contains(&vec![*a, *b])))
        {
            return Err(format!("nurse {n} has too little rest"));
        }
        if line
            .split(|d| d.is_none())
            .any(|run| run.len() > nurse.max_run as usize)
        {
            return Err(format!("nurse {n} works too many days in a row"));
        }
        if row.iter().flatten().count() + nurse.worked as usize > nurse.max_shifts as usize {
            return Err(format!("nurse {n} works too many shifts"));
        }
    }
    for d in from..days {
        for (s, need) in case.need[d].iter().enumerate() {
            let have = plan.iter().filter(|row| row[d] == Some(s as u8)).count();
            if have < *need as usize {
                return Err(format!(
                    "shift {s} on day {d} has {have} people and needs {need}"
                ));
            }
        }
    }
    Ok(())
}

/// The study's prices: 1 to change a worked day, 2 a day off, 1 more at weekends.
pub fn price(case: &Case, nurse: usize, day: usize) -> u32 {
    1 + u32::from(case.roster[nurse][day].is_none()) + u32::from(day % 7 > 4)
}

/// A legal repair that costs less than `limit`, if there is one. At the first
/// broken rule, try every change that could mend it. Any legal repair makes one
/// of them, so this can't miss one. It knows nothing about proofs.
pub fn cheaper(case: &Case, limit: u32) -> Option<Vec<Vec<Day>>> {
    let mut plan = case.roster.clone();
    let mut fixed = vec![vec![false; case.days as usize]; plan.len()];
    for a in &case.absent {
        plan[a[0] as usize][a[1] as usize] = None;
    }
    for cell in case.absent.iter().chain(&case.keep) {
        fixed[cell[0] as usize][cell[1] as usize] = true;
    }
    for row in &mut fixed {
        row[..case.from as usize].fill(true);
    }
    mend(case, &mut plan, &mut fixed, limit).then_some(plan)
}

fn mend(case: &Case, plan: &mut [Vec<Day>], fixed: &mut [Vec<bool>], left: u32) -> bool {
    if left == 0 {
        return false;
    }
    let Some(changes) = first_fault(case, plan) else {
        return true;
    };
    for (n, d, to) in changes {
        let (was, cost) = (plan[n][d], price(case, n, d));
        if fixed[n][d] || was == to || cost >= left {
            continue;
        }
        (plan[n][d], fixed[n][d]) = (to, true);
        if mend(case, plan, fixed, left - cost) {
            return true;
        }
        (plan[n][d], fixed[n][d]) = (was, false);
    }
    false
}

/// Every single change that could mend the first broken rule, or `None` if none is broken.
fn first_fault(case: &Case, plan: &[Vec<Day>]) -> Option<Vec<(usize, usize, Day)>> {
    let days = case.days as usize;
    for d in case.from as usize..days {
        for (s, need) in case.need[d].iter().enumerate() {
            let to = Some(s as u8);
            if plan.iter().filter(|row| row[d] == to).count() < *need as usize {
                return Some((0..plan.len()).map(|n| (n, d, to)).collect());
            }
        }
    }
    for (n, nurse) in case.nurses.iter().enumerate() {
        let row = &plan[n];
        for d in 1..days {
            if let (Some(a), Some(b)) = (row[d - 1], row[d])
                && case.forbidden.contains(&vec![a, b])
            {
                let any = [None, Some(0), Some(1)];
                let of = |d| any.iter().map(move |to| (n, d, *to));
                return Some(of(d - 1).chain(of(d)).collect());
            }
        }
        let off = |days: std::ops::Range<usize>| days.map(|d| (n, d, None)).collect();
        let long = nurse.max_run as usize + 1;
        if let Some(d) = (0..days + 1 - long).find(|d| row[*d..d + long].iter().all(Day::is_some)) {
            return Some(off(d..d + long));
        }
        if row.iter().flatten().count() > nurse.max_shifts as usize {
            return Some(off(0..days));
        }
    }
    None
}
