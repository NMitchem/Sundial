use crate::{check, Checked, Model};

pub(crate) const NONE: usize = usize::MAX;
pub(crate) const INF: i64 = i64::MAX / 4;

#[derive(Clone)]
pub(crate) enum Anchor {
    Solution(Matching),
    Shortage(Vec<usize>),
}

#[derive(Clone)]
pub(crate) struct Matching {
    pub(crate) chosen: Vec<usize>,
    pub(crate) owner: Vec<usize>,
    pub(crate) row: Vec<i64>,
    pub(crate) col: Vec<i64>,
}

impl Model {
    pub(crate) fn eligible(&self, fixed: &[usize], i: usize, j: usize) -> bool {
        (fixed[i] == NONE || fixed[i] == j) && self.costs[i][j].is_some()
    }

    // Check the original eligible edges and the dual independently of the search.
    pub(crate) fn certify(&self, fixed: &[usize], a: &Matching) -> Checked<i64> {
        let mut total = 0;
        for (i, &s) in a.chosen.iter().enumerate() {
            check(s < self.slots.len() && a.owner[s] == i && self.eligible(fixed, i, s))?;
            let cost = self.costs[i][s].ok_or("missing assignment cost")?;
            total += cost;
            check(a.row[i] + a.col[s] == cost)?;
            for (j, c) in self.costs[i].iter().enumerate() {
                if let Some(c) = c {
                    if fixed[i] == NONE || fixed[i] == j {
                        check(a.row[i] + a.col[j] <= *c)?;
                    }
                }
            }
        }
        for (j, &i) in a.owner.iter().enumerate() {
            check(a.col[j] <= 0)?;
            check(if i == NONE {
                a.col[j] == 0
            } else {
                a.chosen[i] == j
            })?;
        }
        check(total == a.row.iter().chain(&a.col).sum::<i64>())?;
        Ok(total)
    }

    // Rectangular Hungarian, iterating in input order for deterministic ties.
    pub(crate) fn initial(&self) -> Anchor {
        let (n, m) = (self.tasks.len(), self.slots.len());
        let mut row = vec![0; n];
        let mut col = vec![0; m + 1];
        let mut owner = vec![NONE; m + 1];
        let mut prev = vec![NONE; m];
        let mut seen = vec![false; m + 1];
        let mut slack = vec![INF; m];
        for root in 0..n {
            owner[m] = root;
            seen.fill(false);
            slack.fill(INF);
            let mut a = m;
            loop {
                seen[a] = true;
                let i = owner[a];
                let (mut best, mut delta) = (NONE, INF);
                for j in 0..m {
                    if seen[j] {
                        continue;
                    }
                    if let Some(cost) = self.costs[i][j] {
                        let reduced = cost - row[i] - col[j];
                        if reduced < slack[j] {
                            slack[j] = reduced;
                            prev[j] = a;
                        }
                    }
                    if slack[j] < delta {
                        delta = slack[j];
                        best = j;
                    }
                }
                if best == NONE {
                    return Anchor::Shortage(
                        (0..=m).filter(|&j| seen[j]).map(|j| owner[j]).collect(),
                    );
                }
                for j in 0..=m {
                    if seen[j] {
                        row[owner[j]] += delta;
                        col[j] -= delta;
                    } else if slack[j] != INF {
                        slack[j] -= delta;
                    }
                }
                a = best;
                if owner[a] == NONE {
                    break;
                }
            }
            while a != m {
                owner[a] = owner[prev[a]];
                a = prev[a];
            }
        }
        col.pop();
        owner.pop();
        let mut chosen = vec![NONE; n];
        for (j, &i) in owner.iter().enumerate() {
            if i != NONE {
                chosen[i] = j;
            }
        }
        Anchor::Solution(Matching {
            row,
            col,
            chosen,
            owner,
        })
    }

    // Reverse shortest paths in reduced costs. All spare slots have the same
    // successors, so settle them together using one virtual vertex at m.
    // The strict comparisons and iteration order match the SDK. Which optimum
    // wins a tie can affect the people available to a later cover request.
    pub(crate) fn edit(
        &self,
        old: &Matching,
        fixed: &[usize],
        q: usize,
        magnitude: i64,
    ) -> Checked<Anchor> {
        let m = self.slots.len();
        let mut d = vec![INF; m + 1];
        let mut next = vec![NONE; m + 1];
        let mut done = vec![false; m + 1];
        let spare: Vec<_> = (0..m).filter(|&j| old.owner[j] == NONE).collect();
        d[old.chosen[q]] = 0;
        while let Some(t) = old
            .chosen
            .iter()
            .copied()
            .chain([m])
            .filter(|&j| !done[j] && d[j] != INF)
            .min_by_key(|&j| d[j])
        {
            done[t] = true;
            if t == m {
                for &j in &spare {
                    d[j] = d[m];
                    next[j] = next[m];
                }
            } else if !spare.is_empty() && !done[m] && d[t] - old.col[t] < d[m] {
                d[m] = d[t] - old.col[t];
                next[m] = t;
            }
            let targets = if t == m {
                spare.as_slice()
            } else {
                std::slice::from_ref(&t)
            };
            for (i, &s) in old.chosen.iter().enumerate() {
                if done[s] || fixed[i] != NONE {
                    continue;
                }
                for &j in targets {
                    if let Some(cost) = self.costs[i][j] {
                        let value = d[j] + cost - old.row[i] - old.col[j];
                        if value < d[s] {
                            d[s] = value;
                            next[s] = j;
                        }
                    }
                }
            }
        }
        let mut j = fixed[q];
        if j != NONE && (d[j] == INF || self.costs[q][j].is_none()) {
            // Expand the alternating tree to produce a Hall witness.
            let mut group = vec![q];
            let mut seen = vec![false; self.tasks.len()];
            seen[q] = true;
            let mut head = 0;
            while head < group.len() {
                let i = group[head];
                head += 1;
                for s in 0..m {
                    if self.eligible(fixed, i, s) {
                        let k = old.owner[s];
                        check(k != NONE)?;
                        if !seen[k] {
                            seen[k] = true;
                            group.push(k);
                        }
                    }
                }
            }
            return Ok(Anchor::Shortage(group));
        }

        // Shift potentials to make all shortest paths tight. Compress gaps
        // over 2C to bound the price range across arbitrarily many edits.
        let mut a = old.clone();
        let (mut top, mut bottom) = (-INF, INF);
        for (s, p) in a.col.iter_mut().enumerate() {
            if d[s] != INF {
                *p -= d[s];
                top = top.max(*p);
                bottom = bottom.min(*p);
            }
        }
        for (s, p) in a.col.iter_mut().enumerate() {
            if d[s] == INF {
                *p += bottom - 2 * magnitude;
            }
            *p -= top;
        }
        let mut order: Vec<_> = (0..m).collect();
        order.sort_unstable_by_key(|&s| -a.col[s]);
        let (mut prev, mut value) = (0, 0);
        for s in order {
            value -= (prev - a.col[s]).min(2 * magnitude);
            prev = a.col[s];
            a.col[s] = value;
        }
        if j == NONE {
            j = old.chosen[q];
            let score = |s: usize| self.costs[q][s].map_or(INF, |c| c - a.col[s]);
            for (k, &dist) in d[..m].iter().enumerate() {
                if dist != INF && score(k) < score(j) {
                    j = k;
                }
            }
        }
        let mut i = q;
        let mut remaining = self.tasks.len() + 1;
        loop {
            check(j < m && remaining > 0)?;
            remaining -= 1;
            a.owner[j] = i;
            if i != NONE {
                a.chosen[i] = j;
            }
            i = old.owner[j];
            if i == q {
                break;
            }
            j = next[j];
        }
        for (i, &s) in a.chosen.iter().enumerate() {
            a.row[i] = self.costs[i][s].ok_or("missing path cost")? - a.col[s];
        }
        Ok(Anchor::Solution(a))
    }
}
