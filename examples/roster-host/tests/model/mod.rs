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
