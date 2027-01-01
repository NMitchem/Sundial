//! Is a proposed roster legal, what does it cost, and could a cheaper one
//! exist? A port of `checkPlan` and `checkProof` in `sdk/bench/roster/check.mjs`.
//! It trusts nothing about where the plan or the proof came from and never looks
//! for one. `tests/parity.rs` holds the two together.

use charpente::Wire;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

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
    /// Pairs `[nurse, day]` someone has said no to changing.
    pub keep: Vec<Vec<u32>>,
    /// The first day that can still change. The host knows what day it is.
    pub from: u32,
    pub price: Option<Vec<Vec<u32>>>,
}

/// Rules added up to show how little a repair could cost: each rule's name and
/// how many times to count it. This is Sundial's `answer.proof`, unchanged.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Proof {
    unit: i64,
    rules: Vec<(Vec<Value>, i64)>,
}

/// One rule as "at least" (`sense` 1) or "at most" (-1) `limit` of these are worked.
struct Rule {
    cells: Vec<(usize, usize, usize)>,
    limit: i128,
    sense: i128,
}

/// 2^53 - 1. JavaScript can't add past this exactly, so its checker refuses to.
/// This one could, but then the two would disagree.
const EXACT: i128 = (1 << 53) - 1;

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
        if !self
            .keep
            .iter()
            .all(|k| away(k) && !self.absent.contains(k))
        {
            return Err("keep");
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
        for k in &self.keep {
            let (n, d) = (k[0] as usize, k[1] as usize);
            if plan[n][d] != self.roster[n][d] {
                return Err(format!("kept {n},{d}"));
            }
        }
        Ok(total)
    }

    /// The shift worked on any day already past, including the one before day 0.
    fn past_shift(&self, nurse: usize, day: i64) -> Day {
        match usize::try_from(day) {
            Ok(d) => self.roster[nurse][d],
            Err(_) if day == -1 => self.nurses[nurse].last,
            Err(_) => None,
        }
    }

    fn past_work(&self, nurse: usize, day: i64) -> bool {
        match usize::try_from(day) {
            Ok(d) => self.roster[nurse][d].is_some(),
            Err(_) => day >= -i64::from(self.nurses[nurse].run),
        }
    }

    /// Look a cited rule up. The numbers come from the case, never from the proof.
    fn rule(&self, name: &[Value]) -> Option<Rule> {
        let (from, days, kinds) = (self.from as usize, self.days as usize, self.shifts.len());
        let at = |i: usize, size: usize| {
            let v = usize::try_from(name.get(i)?.as_u64()?).ok()?;
            (v < size).then_some(v)
        };
        let open = |i: usize| at(i, days).filter(|d| *d >= from);
        let kind = name.first()?.as_str()?;
        if kind == "need" {
            let (d, s) = (open(1)?, at(2, kinds)?);
            return Some(Rule {
                cells: (0..self.nurses.len()).map(|n| (n, d, s)).collect(),
                limit: i128::from(self.need[d][s]),
                sense: 1,
            });
        }
        let n = at(1, self.nurses.len())?;
        let nurse = &self.nurses[n];
        let worked = |days: std::ops::Range<i64>| days.filter(|d| self.past_work(n, *d)).count();
        let all = |days: std::ops::Range<usize>| -> Vec<_> {
            days.flat_map(|d| (0..kinds).map(move |s| (n, d, s)))
                .collect()
        };
        let (cells, limit) = match kind {
            "cap" => {
                let before = i128::from(nurse.worked) + worked(0..from as i64) as i128;
                (all(from..days), i128::from(nurse.max_shifts) - before)
            }
            "run" => {
                let end = open(2)?;
                let start = end as i64 - i64::from(nurse.max_run);
                let before = worked(start..from as i64) as i128;
                let first = usize::try_from(start).unwrap_or(0).max(from);
                (all(first..end + 1), i128::from(nurse.max_run) - before)
            }
            "after" => {
                let day = open(2)?;
                let list = |i: usize| -> Option<Vec<usize>> {
                    let shifts: Vec<usize> = name
                        .get(i)?
                        .as_array()?
                        .iter()
                        .map(|v| v.as_u64().and_then(|v| usize::try_from(v).ok()))
                        .collect::<Option<_>>()?;
                    // A shift listed twice would count twice.
                    let twice = (1..shifts.len()).any(|i| shifts[..i].contains(&shifts[i]));
                    (!twice).then_some(shifts)
                };
                let (first, then) = (list(3)?, list(4)?);
                let clash = |a: usize, b: usize| {
                    self.forbidden
                        .iter()
                        .any(|p| usize::from(p[0]) == a && usize::from(p[1]) == b)
                };
                if !first.iter().all(|a| then.iter().all(|b| clash(*a, *b))) {
                    return None;
                }
                let mut cells: Vec<_> = then.iter().map(|s| (n, day, *s)).collect();
                let mut limit = 1;
                if day > from {
                    cells.extend(first.iter().map(|s| (n, day - 1, *s)));
                } else if self
                    .past_shift(n, day as i64 - 1)
                    .is_some_and(|s| first.contains(&usize::from(s)))
                {
                    limit = 0;
                }
                (cells, limit)
            }
            _ => return None,
        };
        Some(Rule {
            cells,
            limit,
            sense: -1,
        })
    }

    /// A price no legal repair can beat, as long as nobody takes back a no. A
    /// weak proof gives a low floor. No proof, however wrong, gives one that's
    /// too high.
    pub fn floor(&self, proof: &Proof) -> Result<i64, &'static str> {
        let (from, days) = (self.from as usize, self.days as usize);
        let unit = i128::from(proof.unit);
        if !(1..=EXACT).contains(&unit) {
            return Err("unit");
        }
        // While the sizes of all the parts add up exactly, so does any sum of them.
        let mut size = 0;
        let mut add = |x: i128| {
            size += x.abs();
            if size > EXACT { Err("range") } else { Ok(x) }
        };
        let (mut sum, mut credit) = (0, BTreeMap::<(usize, usize, usize), i128>::new());
        for (name, times) in &proof.rules {
            let rule = self.rule(name).ok_or("rule")?;
            let times = i128::from(*times);
            if times.signum() != rule.sense || times.abs() > EXACT {
                return Err("sign");
            }
            sum += add(times * rule.limit)?;
            for cell in rule.cells {
                *credit.entry(cell).or_default() += add(times)?;
            }
        }
        // Everyone then picks whatever is cheapest for them, one day at a time.
        for n in 0..self.nurses.len() {
            for d in (from..days).filter(|d| !self.is_away(n, *d)) {
                let was = self.roster[n][d];
                let stay = self.keep.contains(&vec![n as u32, d as u32]);
                let mut best = i128::MAX;
                for today in std::iter::once(None).chain((0..self.shifts.len() as u8).map(Some)) {
                    if stay && today != was {
                        continue;
                    }
                    let cost = if today == was { 0 } else { self.price(n, d) };
                    let paid = today.and_then(|s| credit.get(&(n, d, usize::from(s))));
                    best =
                        best.min(add(i128::from(cost) * unit)? - paid.copied().unwrap_or_default());
                }
                sum += best;
            }
        }
        // Rounded up, because prices are whole.
        Ok(-(-sum).div_euclid(unit) as i64)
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
