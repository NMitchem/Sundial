//! Is a proposed roster legal, and what does it cost? A port of `checkPlan` in
//! `sdk/bench/roster/check.mjs`. It trusts nothing about where the plan came
//! from and never looks for one. `tests/parity.rs` holds the two together.

use charpente::Wire;
use serde::{Deserialize, Serialize};

/// A shift's number, or `None` for a day off.
pub type Day = Option<u8>;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Wire)]
#[serde(rename_all = "camelCase")]
pub struct Nurse {
    pub max_run: u32,
    pub max_shifts: u32,
    /// Shifts worked before day 0 that count toward `max_shifts`.
    pub worked: u32,
    /// Days worked in a row just before day 0.
    pub run: u32,
    /// The shift worked the day before day 0.
    pub last: Day,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Wire)]
pub struct Case {
    pub days: u32,
    pub shifts: Vec<String>,
    /// Pairs `[a, b]`: nobody works `b` the day after `a`.
    pub forbidden: Vec<Vec<u8>>,
    pub need: Vec<Vec<u32>>,
    pub nurses: Vec<Nurse>,
    pub roster: Vec<Vec<Day>>,
    /// Pairs `[nurse, day]`.
    pub absent: Vec<Vec<u32>>,
    /// The first day that can still change. The host knows what day it is.
    pub from: u32,
    pub price: Option<Vec<Vec<u32>>>,
}

impl Case {
    pub fn is_away(&self, nurse: usize, day: usize) -> bool {
        self.absent
            .iter()
            .any(|a| a[0] as usize == nurse && a[1] as usize == day)
    }

    fn price(&self, nurse: usize, day: usize) -> u64 {
        match &self.price {
            Some(table) => u64::from(table[nurse][day]),
            None => {
                let base = if self.roster[nurse][day].is_none() {
                    2
                } else {
                    1
                };
                base + u64::from(day % 7 >= 5)
            }
        }
    }

    /// Whether the case itself makes sense. Everything below relies on it.
    pub fn validate(&self) -> Result<(), &'static str> {
        let (days, kinds, staff) = (self.days as usize, self.shifts.len(), self.nurses.len());
        let shift = |s: &Day| s.is_none_or(|s| usize::from(s) < kinds);
        if days == 0 || kinds == 0 || staff == 0 {
            return Err("days, shifts and nurses");
        }
        if !self
            .forbidden
            .iter()
            .all(|p| p.len() == 2 && p.iter().all(|s| usize::from(*s) < kinds))
        {
            return Err("forbidden");
        }
        if self.need.len() != days || self.need.iter().any(|r| r.len() != kinds) {
            return Err("need");
        }
        if self.roster.len() != staff
            || self
                .roster
                .iter()
                .any(|r| r.len() != days || !r.iter().all(shift))
        {
            return Err("roster");
        }
        if let Some(p) = &self.price
            && (p.len() != staff
                || p.iter()
                    .any(|r| r.len() != days || r.iter().any(|v| *v >= 1_000_000)))
        {
            return Err("price");
        }
        if !self
            .nurses
            .iter()
            .all(|n| shift(&n.last) && (n.run > 0) == n.last.is_some())
        {
            return Err("nurses");
        }
        if self.from >= self.days {
            return Err("from");
        }
        let away = |a: &Vec<u32>| {
            a.len() == 2 && (a[0] as usize) < staff && a[1] >= self.from && a[1] < self.days
        };
        if !self.absent.iter().all(away) {
            return Err("absent");
        }
        Ok(())
    }

    /// The price of changing to `plan`, or the first rule it breaks.
    pub fn check(&self, plan: &[Vec<Day>]) -> Result<u64, String> {
        let (from, days) = (self.from as usize, self.days as usize);
        let mut staffed = vec![vec![0u32; self.shifts.len()]; days];
        let mut total = 0;
        if plan.len() != self.nurses.len() {
            return Err("nurses".into());
        }
        for (n, row) in plan.iter().enumerate() {
            let nurse = &self.nurses[n];
            if row.len() != days {
                return Err("days".into());
            }
            let (mut run, mut worked, mut last) =
                (u64::from(nurse.run), u64::from(nurse.worked), nurse.last);
            for (d, &today) in row.iter().enumerate() {
                let was = self.roster[n][d];
                if today.is_some_and(|s| usize::from(s) >= self.shifts.len()) {
                    return Err(format!("shift {n},{d}"));
                }
                if d < from && today != was {
                    return Err(format!("past {n},{d}"));
                }
                if let Some(s) = today {
                    staffed[d][usize::from(s)] += 1;
                    if self.is_away(n, d) {
                        return Err(format!("absent {n},{d}"));
                    }
                    if last.is_some_and(|a| self.forbidden.iter().any(|p| p[0] == a && p[1] == s)) {
                        return Err(format!("after {n},{d}"));
                    }
                    run += 1;
                    if run > u64::from(nurse.max_run) {
                        return Err(format!("run {n},{d}"));
                    }
                    worked += 1;
                } else {
                    run = 0;
                }
                last = today;
                if d >= from && today != was && !self.is_away(n, d) {
                    total += self.price(n, d);
                }
            }
            if worked > u64::from(nurse.max_shifts) {
                return Err(format!("cap {n}"));
            }
        }
        for (d, row) in staffed.iter().enumerate().skip(from) {
            for (s, have) in row.iter().enumerate() {
                if *have < self.need[d][s] {
                    return Err(format!("need {d},{s}"));
                }
            }
        }
        Ok(total)
    }

    /// Everyone whose own days differ, apart from days they're away.
    pub fn changed(&self, plan: &[Vec<Day>]) -> Vec<u32> {
        (0..self.nurses.len())
            .filter(|&n| {
                (0..self.days as usize)
                    .any(|d| plan[n][d] != self.roster[n][d] && !self.is_away(n, d))
            })
            .map(|n| n as u32)
            .collect()
    }
}
