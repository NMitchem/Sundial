use crate::matching::{Matching, INF, NONE};
use crate::{check, Checked, Model, Pair};
use serde::Serialize;

#[derive(Serialize)]
pub(crate) struct Movement<'a> {
    task: &'a str,
    from: &'a str,
    to: &'a str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Cover<'a> {
    status: &'static str,
    verified: bool,
    slot: &'a str,
    cost: i64,
    extra_cost: i64,
    max_moves: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pairs: Option<Vec<Pair<'a>>>,
    moves: Vec<Movement<'a>>,
}

impl Model {
    pub(crate) fn cover(
        &self,
        a: &Matching,
        fixed: &[usize],
        q: usize,
        max_moves: u64,
        full: bool,
    ) -> Checked<Vec<Cover<'_>>> {
        let base = self.certify(fixed, a)?;
        let (n, m) = (self.tasks.len(), self.slots.len());
        let absent = a.chosen[q];
        if m == n {
            return Ok(Vec::new());
        }
        let cap = max_moves.min((n - 1) as u64) as usize;

        // D[k,s] is the least premium for freeing worker s in at most k
        // secondary moves. A disjoint improvement would contradict optimality
        // of the anchor. Every useful repair therefore ends at a spare worker.
        let zero: Vec<_> = a
            .owner
            .iter()
            .map(|&i| if i == NONE { 0 } else { INF })
            .collect();
        let mut layers = vec![zero];
        let mut via = Vec::new();
        for _ in 0..cap {
            let prev = layers.last().unwrap();
            let mut best = prev.clone();
            let mut next = vec![NONE; m];
            for (i, &s) in a.chosen.iter().enumerate() {
                if i == q || fixed[i] != NONE {
                    continue;
                }
                let old = self.costs[i][s].unwrap();
                for (t, &price) in prev.iter().enumerate() {
                    if t == absent || t == s || price == INF {
                        continue;
                    }
                    if let Some(cost) = self.costs[i][t] {
                        let v = cost - old + price;
                        if v < best[s] {
                            best[s] = v;
                            next[s] = t;
                        }
                    }
                }
            }
            let done = best == *prev;
            layers.push(best);
            via.push(next);
            if done {
                break;
            }
        }

        // Check every edge inequality directly, independently of successors.
        // Strictly better with k moves than k-1 also certifies the tie break.
        // A fixed point is required before stopping with unspent moves.
        let depth = layers.len() - 1;
        if depth < cap {
            check(depth > 0 && layers[depth] == layers[depth - 1])?;
        }
        for (s, &i) in a.owner.iter().enumerate() {
            check(layers[0][s] == if i == NONE { 0 } else { INF })?;
            for window in layers.windows(2) {
                let bound = window[1][s];
                check(bound <= window[0][s])?;
                if i == NONE {
                    check(bound == 0)?;
                } else if i == q || fixed[i] != NONE {
                    check(bound == INF)?;
                } else {
                    for (t, &cost) in self.costs[i].iter().enumerate() {
                        if t != absent && window[0][t] != INF {
                            if let Some(cost) = cost {
                                check(bound + self.costs[i][s].unwrap() <= cost + window[0][t])?;
                            }
                        }
                    }
                }
            }
        }

        let mut answers = Vec::new();
        for (first, &bound) in layers[depth].iter().enumerate() {
            let Some(first_cost) = self.costs[q][first] else {
                continue;
            };
            if first == absent || bound == INF {
                continue;
            }
            let mut chosen = a.chosen.clone();
            chosen[q] = first;
            let mut moves = Vec::new();
            let (mut s, mut k) = (first, depth);
            while a.owner[s] != NONE {
                let i = a.owner[s];
                check(i != q && fixed[i] == NONE && chosen[i] == s)?;
                while k > 0 && via[k - 1][s] == NONE {
                    k -= 1;
                }
                check(k > 0)?;
                k -= 1;
                let t = via[k][s];
                moves.push(Movement {
                    task: &self.tasks[i],
                    from: &self.slots[s],
                    to: &self.slots[t],
                });
                chosen[i] = t;
                s = t;
            }

            // Verify the complete repaired plan and attainment of the lower
            // bound even in summary mode, where pairs are not transmitted.
            let mut used = vec![false; m];
            let (mut cost, mut changed) = (0, 0);
            for (i, &j) in chosen.iter().enumerate() {
                check(j != absent && !used[j])?;
                used[j] = true;
                check(if i == q {
                    j == first
                } else {
                    self.eligible(fixed, i, j)
                })?;
                cost += self.costs[i][j].ok_or("ineligible repair")?;
                if i != q && j != a.chosen[i] {
                    changed += 1;
                }
            }
            check(changed == moves.len() && changed <= cap)?;
            check(cost - base == first_cost - self.costs[q][absent].unwrap() + bound)?;
            check(changed == 0 || layers[changed - 1][first] > bound)?;
            answers.push(Cover {
                status: "optimal",
                verified: true,
                slot: &self.slots[first],
                cost,
                extra_cost: cost - base,
                max_moves,
                moves,
                pairs: full.then(|| self.pairs(&chosen)),
            });
        }
        answers.sort_by_key(|ans| (ans.cost, ans.moves.len()));
        Ok(answers)
    }
}
