//! A roster that accepts a repair only if it's legal and up to date, whoever
//! made it. The solver runs somewhere else: a browser, a script or an agent.
//! Accepting the plan, recording it and telling people is one transaction. If
//! the plan comes with a proof, the host also says how cheap a repair could be.

pub mod roster;

use charpente::core::io::{Disk, Entropy};
use charpente::http::{ApiError, App, AppConfig, Conflict};
use charpente::kernel::JobError;
use charpente::outbound::{Call, Host, IdempotencyKey, Reply};
use charpente::{Dead, Id, Schema, Tx, View, Wire, job, jobs, route, routes, table};
use roster::{Case, Day, Proof};
use serde::{Deserialize, Serialize};
use std::io;
use std::time::Duration;

/// Where messages to staff go.
pub const NOTIFIER: &str = "notify.example";

#[table(global)]
pub struct Ward {
    pub id: Id<Ward>,
    /// Goes up by one with every change to `case`.
    pub revision: u32,
    /// The current `Case`, as JSON.
    pub case: String,
}

/// Every revision a ward has had. Never rewritten.
#[table(global)]
pub struct Revision {
    pub id: Id<Revision>,
    #[index]
    pub ward: Id<Ward>,
    pub number: u32,
    /// "published", "absence", "declined" or "repair".
    pub kind: String,
    pub case: String,
    /// What a repair cost.
    pub cost: Option<u32>,
    /// No legal repair of the revision before this one costs less.
    pub floor: Option<u32>,
    /// What shows it, as its author sent it.
    pub proof: Option<String>,
}

/// What the host worked out about a repair.
#[derive(Default)]
struct Evidence {
    cost: Option<u32>,
    floor: Option<u32>,
    proof: Option<String>,
}

/// One row that hands out `Revision` ids.
#[table(global)]
pub struct Counter {
    pub id: Id<Counter>,
    pub next: u64,
}

fn open(text: &str) -> Result<Case, ApiError> {
    serde_json::from_str(text).map_err(|e| ApiError::Internal(format!("stored case: {e}")))
}

fn save(
    tx: &mut Tx,
    ward: Id<Ward>,
    number: u32,
    kind: &str,
    case: &Case,
    evidence: Evidence,
) -> Result<(), ApiError> {
    let case = serde_json::to_string(case).map_err(|e| ApiError::Internal(e.to_string()))?;
    let counter = Id::from_raw(0);
    let next = tx.get::<Counter>(counter)?.map_or(1, |c| c.next);
    tx.put(&Counter {
        id: counter,
        next: next + 1,
    });
    let id = Id::from_raw(next);
    tx.put(&Revision {
        id,
        ward,
        number,
        kind: kind.into(),
        case: case.clone(),
        cost: evidence.cost,
        floor: evidence.floor,
        proof: evidence.proof,
    });
    tx.put(&Ward {
        id: ward,
        revision: number,
        case,
    });
    Ok(())
}

#[derive(Debug, Wire, Serialize, Deserialize)]
pub struct Current {
    pub revision: u32,
    pub case: Case,
}

/// Why a plan or a change was turned down.
#[derive(Debug, Wire, Serialize, Deserialize)]
pub struct Refusal {
    /// "exists", "outdated", "illegal", "price" or "proof".
    pub reason: String,
    pub detail: String,
    /// The ward's revision now. Read it again before proposing another plan.
    pub revision: u32,
}

fn refuse<T>(
    reason: &str,
    detail: impl Into<String>,
    revision: u32,
) -> Result<T, Conflict<Refusal>> {
    Err(Conflict::Refused(Refusal {
        reason: reason.into(),
        detail: detail.into(),
        revision,
    }))
}

#[route(POST "/wards/:id", public, status = 201)]
pub fn publish(tx: &mut Tx, id: Id<Ward>, body: Case) -> Result<u32, Conflict<Refusal>> {
    body.validate()
        .map_err(|what| ApiError::BadRequest(format!("invalid case: {what}")))?;
    if let Some(ward) = tx.get(id)? {
        return refuse("exists", "this ward is already published", ward.revision);
    }
    save(tx, id, 1, "published", &body, Evidence::default())?;
    Ok(1)
}

#[route(GET "/wards/:id", public)]
pub fn current(tx: &mut Tx, id: Id<Ward>) -> Result<Current, ApiError> {
    let ward = tx.get(id)?.ok_or(ApiError::NotFound)?;
    Ok(Current {
        revision: ward.revision,
        case: open(&ward.case)?,
    })
}

#[derive(Debug, Wire, Serialize, Deserialize)]
pub struct Absence {
    pub nurse: u32,
    pub day: u32,
}

/// Someone can't work a day. Always accepted, since it's a fact and not a plan.
#[route(POST "/wards/:id/absences", public)]
pub fn absent(tx: &mut Tx, id: Id<Ward>, body: Absence) -> Result<u32, ApiError> {
    let ward = tx.get(id)?.ok_or(ApiError::NotFound)?;
    let mut case = open(&ward.case)?;
    let pair = vec![body.nurse, body.day];
    if case.absent.contains(&pair) {
        return Ok(ward.revision);
    }
    // Someone who's away has nothing left to say no to.
    case.keep.retain(|k| *k != pair);
    case.absent.push(pair);
    case.validate()
        .map_err(|what| ApiError::BadRequest(format!("invalid absence: {what}")))?;
    let next = ward.revision + 1;
    save(tx, id, next, "absence", &case, Evidence::default())?;
    Ok(next)
}

#[derive(Debug, Wire, Serialize, Deserialize)]
pub struct Decline {
    pub nurse: u32,
    pub day: u32,
}

/// Someone won't change a day. The host keeps the list, because a floor depends
/// on it. An author who could add to it could make a dear plan look cheapest.
#[route(POST "/wards/:id/declined", public)]
pub fn decline(tx: &mut Tx, id: Id<Ward>, body: Decline) -> Result<u32, ApiError> {
    let ward = tx.get(id)?.ok_or(ApiError::NotFound)?;
    let mut case = open(&ward.case)?;
    let pair = vec![body.nurse, body.day];
    if case.keep.contains(&pair) {
        return Ok(ward.revision);
    }
    case.keep.push(pair);
    case.validate()
        .map_err(|what| ApiError::BadRequest(format!("invalid answer: {what}")))?;
    let next = ward.revision + 1;
    save(tx, id, next, "declined", &case, Evidence::default())?;
    Ok(next)
}

#[derive(Clone, Debug, Wire, Serialize, Deserialize)]
pub struct Proposal {
    /// The revision the plan was worked out from.
    pub revision: u32,
    /// What its author says it costs.
    pub cost: u32,
    pub roster: Vec<Vec<Day>>,
    /// The JSON text of Sundial's `answer.proof`, if its author has one.
    pub proof: Option<String>,
}

#[derive(Debug, Wire, Serialize, Deserialize)]
pub struct Accepted {
    pub revision: u32,
    /// Who will be told.
    pub changed: Vec<u32>,
    /// No legal repair costs less than this, given everyone's answers so far.
    /// The plan is a cheapest one if this equals its cost. `None` without a proof.
    pub floor: Option<u32>,
}

#[route(POST "/wards/:id/repairs", public)]
pub fn repair(tx: &mut Tx, id: Id<Ward>, body: Proposal) -> Result<Accepted, Conflict<Refusal>> {
    let ward = tx.get(id)?.ok_or(ApiError::NotFound)?;
    let mut case = open(&ward.case)?;
    if body.revision != ward.revision {
        return refuse(
            "outdated",
            format!("built on revision {}", body.revision),
            ward.revision,
        );
    }
    let cost = match case.check(&body.roster) {
        Ok(cost) => cost,
        Err(rule) => return refuse("illegal", rule, ward.revision),
    };
    if cost != u64::from(body.cost) {
        return refuse("price", format!("it costs {cost}"), ward.revision);
    }
    let floor = match &body.proof {
        None => None,
        Some(text) => {
            let floor = serde_json::from_str::<Proof>(text)
                .map_err(|_| "unreadable")
                .and_then(|proof| case.floor(&proof));
            match floor {
                Ok(floor) => Some(u32::try_from(floor.max(0)).unwrap_or(u32::MAX)),
                Err(what) => return refuse("proof", what, ward.revision),
            }
        }
    };
    // This plan is a legal repair, so a floor above it means the checker is wrong.
    if floor.is_some_and(|floor| floor > body.cost) {
        return Err(ApiError::Internal("a floor above a legal plan".into()).into());
    }
    let changed = case.changed(&body.roster);
    case.roster = body.roster;
    let revision = ward.revision + 1;
    let evidence = Evidence {
        cost: Some(body.cost),
        floor,
        proof: body.proof,
    };
    save(tx, id, revision, "repair", &case, evidence)?;
    for &nurse in &changed {
        tx.enqueue(Notify {
            ward: id,
            revision,
            nurse,
        });
    }
    Ok(Accepted {
        revision,
        changed,
        floor,
    })
}

#[derive(Debug, Wire, Serialize, Deserialize)]
pub struct Past {
    pub number: u32,
    pub kind: String,
    pub case: Case,
    pub cost: Option<u32>,
    pub floor: Option<u32>,
    pub proof: Option<String>,
}

/// Every revision with its evidence, so anyone can check a repair again later.
#[route(GET "/wards/:id/history", public)]
pub fn history(tx: &mut Tx, id: Id<Ward>) -> Result<Vec<Past>, ApiError> {
    let mut rows = Revision::by_ward(tx, &id)?;
    rows.sort_by_key(|r| r.number);
    rows.into_iter()
        .map(|r| {
            Ok(Past {
                number: r.number,
                kind: r.kind,
                case: open(&r.case)?,
                cost: r.cost,
                floor: r.floor,
                proof: r.proof,
            })
        })
        .collect()
}

/// Tells one person their days changed. An accepted repair nobody hears about
/// is worse than a refused one, so this never gives up.
#[job(
    global,
    on_dead,
    outbound = "notify.example",
    retry(max = 8, backoff = "500ms"),
    timeout = "2s"
)]
pub struct Notify {
    pub ward: Id<Ward>,
    pub revision: u32,
    pub nurse: u32,
}

impl Notify {
    fn call(&self, _tx: &Tx, key: &IdempotencyKey) -> Result<Option<Call>, JobError> {
        Ok(Some(
            Call::post("/messages")
                .header("idempotency-key", key.as_str())
                .form(&[
                    ("ward", self.ward.raw().to_string()),
                    ("revision", self.revision.to_string()),
                    ("nurse", self.nurse.to_string()),
                ]),
        ))
    }

    fn settle(self, _tx: &mut Tx, reply: Reply) -> Result<(), JobError> {
        match reply.status() {
            200 => Ok(()),
            s => Err(JobError::app(format!("{NOTIFIER} answered {s}"))),
        }
    }

    /// The same message under the same key, so it can't arrive twice.
    fn on_dead(self, tx: &mut Tx, dead: Dead<Self>) -> Result<(), JobError> {
        tx.reissue_after(Duration::from_secs(600), dead);
        Ok(())
    }
}

pub fn build_app(disk: Box<dyn Disk>, entropy: Box<dyn Entropy>) -> io::Result<App> {
    Ok(App::open(
        disk,
        Schema::new()
            .table::<Ward>()
            .table::<Revision>()
            .table::<Counter>(),
        entropy,
        AppConfig::default(),
    )?
    .mount(routes![publish, current, history, absent, decline, repair])
    .mount_jobs(jobs![Notify])
    .outbound(Host::new(NOTIFIER)))
}
