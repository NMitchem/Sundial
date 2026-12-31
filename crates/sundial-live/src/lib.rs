//! CPU-only, local assignment subset of Sundial Live JSON Lines v1.
//! Each request owns one checked matching and its locks. No state crosses lines.

mod cover;
mod matching;

use matching::{Anchor, NONE};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;

const MAX_SAFE: u64 = (1 << 53) - 1;
type Checked<T> = Result<T, &'static str>;
fn check(ok: bool) -> Checked<()> {
    if ok {
        Ok(())
    } else {
        Err("Assignment certificate failed")
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    version: u8,
    model: Model,
    queries: Vec<Query>,
    #[serde(default)]
    detail: Detail,
}

#[derive(Clone, Copy, Default, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Detail {
    #[default]
    Full,
    Summary,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Model {
    kind: String,
    tasks: Vec<String>,
    slots: Vec<String>,
    costs: Vec<Vec<Option<i64>>>,
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "lowercase", deny_unknown_fields)]
enum Query {
    Solve {},
    Certificate {},
    Locks {},
    Clear {},
    Lock {
        task: String,
        slot: String,
    },
    Preview {
        task: String,
        slot: String,
    },
    Unlock {
        task: String,
    },
    Cover {
        task: String,
        #[serde(rename = "maxMoves")]
        max_moves: u64,
    },
}

#[derive(Serialize)]
struct Pair<'a> {
    task: &'a str,
    slot: &'a str,
    cost: i64,
}

#[derive(Serialize)]
struct Solution<'a> {
    status: &'static str,
    cost: i64,
    verified: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pairs: Option<Vec<Pair<'a>>>,
}

#[derive(Serialize)]
#[serde(untagged)]
enum Output<'a> {
    Solution(Solution<'a>),
    Certificate {
        #[serde(flatten)]
        solution: Solution<'a>,
        #[serde(rename = "rowPrices")]
        row_prices: Vec<i64>,
        #[serde(rename = "slotPrices")]
        slot_prices: Vec<i64>,
    },
    Conflict(Value),
    Cover(Vec<cover::Cover<'a>>),
    Locks(Vec<(&'a str, &'a str)>),
}

impl Model {
    fn validate(&self) -> Checked<i64> {
        for names in [&self.tasks, &self.slots] {
            let mut seen = HashSet::new();
            if names.iter().any(|name| !seen.insert(name)) {
                return Err("Duplicate assignment ID");
            }
        }
        if self.costs.len() != self.tasks.len()
            || self.costs.iter().any(|r| r.len() != self.slots.len())
        {
            return Err("Expected one cost row per task and one entry per slot");
        }
        // Same budget as Live. Consecutive locks normalize price gaps to
        // at most 2C. Only n occupied slots can carry nonzero prices.
        // Hence even sums of n prices fit the safe range. Never add INF
        // as a finite edge, and take absolute values without i64::MIN overflow.
        let size = self.tasks.len() as u64 + 1;
        let limit = MAX_SAFE / 64 / size / size;
        let magnitude = self
            .costs
            .iter()
            .flatten()
            .flatten()
            .map(|c| c.unsigned_abs())
            .max()
            .unwrap_or(0);
        if magnitude > limit {
            return Err("Assignment cost exceeds safe integer limit");
        }
        Ok(magnitude as i64)
    }

    fn pairs<'a>(&'a self, chosen: &[usize]) -> Vec<Pair<'a>> {
        chosen
            .iter()
            .enumerate()
            .map(|(i, &j)| Pair {
                task: &self.tasks[i],
                slot: &self.slots[j],
                cost: self.costs[i][j].unwrap(),
            })
            .collect()
    }

    fn describe<'a>(&'a self, anchor: &Anchor, fixed: &[usize], full: bool) -> Checked<Output<'a>> {
        match anchor {
            Anchor::Solution(a) => Ok(Output::Solution(Solution {
                status: "optimal",
                verified: true,
                cost: self.certify(fixed, a)?,
                pairs: full.then(|| self.pairs(&a.chosen)),
            })),
            Anchor::Shortage(group) => {
                // Recompute the neighbors of the deficient set against the
                // original model, independently of the failed augmentation.
                let mut seen = vec![false; self.slots.len()];
                let mut slots = Vec::new();
                let mut tasks = Vec::new();
                for &i in group {
                    tasks.push(self.tasks[i].as_str());
                    for (j, used) in seen.iter_mut().enumerate() {
                        if !*used && self.eligible(fixed, i, j) {
                            *used = true;
                            slots.push(self.slots[j].as_str());
                        }
                    }
                }
                check(
                    tasks.len() > slots.len()
                        && tasks.iter().collect::<HashSet<_>>().len() == tasks.len(),
                )?;
                let reason = if tasks.len() == 1 {
                    format!("{} has no eligible slot.", tasks[0])
                } else {
                    format!(
                        "{} need {} slots but can only use {}.",
                        tasks.join(", "),
                        tasks.len(),
                        slots.join(", ")
                    )
                };
                Ok(Output::Conflict(
                    json!({"status":"infeasible","reason":reason,"conflict":{"tasks":tasks,"slots":slots}}),
                ))
            }
        }
    }
}

#[derive(Serialize)]
struct Success<'a> {
    version: u8,
    ok: bool,
    detail: Detail,
    results: Vec<Output<'a>>,
}

fn invalid(phase: &str, message: &str) -> Value {
    json!({"phase":phase,"code":"INVALID_REQUEST","message":message})
}

impl Request {
    fn run(&self) -> Result<Success<'_>, Value> {
        let model = &self.model;
        if self.version != 1 || model.kind != "assignment" || self.queries.is_empty() {
            return Err(invalid(
                "validate",
                "Expected v1 assignment with nonempty queries",
            ));
        }
        if self
            .queries
            .iter()
            .any(|q| matches!(q,Query::Cover{max_moves,..} if *max_moves>MAX_SAFE))
            || model
                .costs
                .iter()
                .flatten()
                .flatten()
                .any(|v| v.unsigned_abs() > MAX_SAFE)
        {
            return Err(invalid("validate", "Expected a safe integer"));
        }
        let magnitude = model.validate().map_err(|msg| invalid("compile", msg))?;
        let full = matches!(self.detail, Detail::Full);
        let base = model.initial();
        let mut state = base.clone();
        let mut locks = vec![NONE; model.tasks.len()];
        let mut results = Vec::new();
        let task_id = |task: &str| {
            model
                .tasks
                .iter()
                .position(|s| s == task)
                .ok_or("Unknown task")
        };
        let slot_id = |slot: &str| {
            model
                .slots
                .iter()
                .position(|s| s == slot)
                .ok_or("Unknown slot")
        };

        for (idx, query) in self.queries.iter().enumerate() {
            let response = (|| -> Checked<Output<'_>> {
                match query {
                    Query::Solve {} => model.describe(&state, &locks, full),
                    Query::Certificate {} => {
                        if !full {
                            return Err("Certificates require full detail");
                        }
                        let checked = model.describe(&state, &locks, true)?;
                        match (&state, checked) {
                            (Anchor::Solution(a), Output::Solution(solution)) => {
                                Ok(Output::Certificate {
                                    solution,
                                    row_prices: a.row.clone(),
                                    slot_prices: a.col.clone(),
                                })
                            }
                            (Anchor::Shortage(_), conflict @ Output::Conflict(_)) => Ok(conflict),
                            _ => Err("Certificate and assignment disagree"),
                        }
                    }
                    Query::Clear {} => {
                        state = base.clone();
                        locks.fill(NONE);
                        model.describe(&state, &locks, full)
                    }
                    Query::Locks {} => Ok(Output::Locks(
                        locks
                            .iter()
                            .enumerate()
                            .filter(|(_, j)| **j != NONE)
                            .map(|(i, &j)| (model.tasks[i].as_str(), model.slots[j].as_str()))
                            .collect(),
                    )),
                    Query::Cover { task, max_moves } => {
                        let q = task_id(task)?;
                        let Anchor::Solution(a) = &state else {
                            return Err("Cover requires a feasible assignment");
                        };
                        Ok(Output::Cover(model.cover(a, &locks, q, *max_moves, full)?))
                    }
                    Query::Lock { task, .. }
                    | Query::Preview { task, .. }
                    | Query::Unlock { task } => {
                        let q = task_id(task)?;
                        let j = match query {
                            Query::Lock { slot, .. } | Query::Preview { slot, .. } => {
                                slot_id(slot)?
                            }
                            _ => NONE,
                        };
                        if locks[q] == j {
                            return model.describe(&state, &locks, full);
                        }
                        let mut fixed = locks.clone();
                        fixed[q] = j;
                        let candidate = match &state {
                            Anchor::Solution(a) => model.edit(a, &fixed, q, magnitude)?,
                            Anchor::Shortage(group) => Anchor::Shortage(group.clone()),
                        };
                        let result = model.describe(&candidate, &fixed, full)?;
                        if !matches!(query, Query::Preview { .. })
                            && matches!(candidate, Anchor::Solution(_))
                        {
                            state = candidate;
                            locks = fixed;
                        }
                        Ok(result)
                    }
                }
            })()
            .map_err(|message| {
                let code = if matches!(
                    message,
                    "Unknown task" | "Unknown slot" | "Certificates require full detail"
                ) {
                    "INVALID_REQUEST"
                } else {
                    "SOLVE_FAILED"
                };
                json!({"phase":"query","code":code,"queryIndex":idx,"message":message})
            })?;
            if matches!(query, Query::Lock { .. }) {
                if let Output::Conflict(mut error) = response {
                    error["code"] = json!("INFEASIBLE_LOCK");
                    error["phase"] = json!("query");
                    error["queryIndex"] = json!(idx);
                    return Err(error);
                }
            }
            results.push(response);
        }
        Ok(Success {
            version: 1,
            ok: true,
            detail: self.detail,
            results,
        })
    }
}

/// A complete JSON Lines reply. The caller appends the newline.
#[derive(Debug)]
pub struct Reply {
    pub ok: bool,
    pub json: String,
}

// serde_json reads the integer literal -0 as a float.
fn normalize_zero(value: &mut Value) {
    match value {
        Value::Number(n) if n.as_f64().is_some_and(|x| x == 0.0 && x.is_sign_negative()) => {
            *value = 0.into();
        }
        Value::Array(items) => items.iter_mut().for_each(normalize_zero),
        Value::Object(fields) => fields.values_mut().for_each(normalize_zero),
        _ => {}
    }
}

fn parse(line: &str) -> Result<Request, Value> {
    let mut input: Value = serde_json::from_str(line)
        .map_err(|e| json!({"phase":"parse","code":"INVALID_JSON","message":e.to_string()}))?;
    normalize_zero(&mut input);
    // Serde also accepts positional arrays as structs and maps as unit enums.
    // The wire format accepts only named fields and a scalar detail string.
    if !input.is_object()
        || !input["model"].is_object()
        || input.get("detail").is_some_and(|d| !d.is_string())
        || input["queries"]
            .as_array()
            .is_some_and(|queries| queries.iter().any(|q| !q.is_object()))
    {
        return Err(invalid(
            "validate",
            "Expected request, model and query objects and an optional detail string",
        ));
    }
    serde_json::from_value(input).map_err(|e| invalid("validate", &e.to_string()))
}

/// Run one assignment request. Failure discards earlier query outputs.
pub fn answer(line: &str) -> Reply {
    let parsed = parse(line);
    let result = match &parsed {
        Ok(req) => req.run(),
        Err(error) => Err(error.clone()),
    };
    match result {
        Ok(success) => Reply {
            ok: true,
            json: serde_json::to_string(&success).expect("plain JSON output"),
        },
        Err(error) => Reply {
            ok: false,
            json: json!({"version":1,"ok":false,"error":error}).to_string(),
        },
    }
}
