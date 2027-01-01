//! A roster that accepts a repair only if it's legal and up to date, whoever
//! made it. The solver runs somewhere else: a browser, a script or an agent.
//! Accepting the plan, recording it and telling people is one transaction.

pub mod roster;

use charpente::core::io::{Disk, Entropy};
use charpente::http::{ApiError, App, AppConfig, Conflict};
use charpente::kernel::JobError;
use charpente::outbound::{Call, Host, IdempotencyKey, Reply};
use charpente::{Dead, Id, Schema, Tx, View, Wire, job, jobs, route, routes, table};
use roster::{Case, Day};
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
    /// "published", "absence" or "repair".
    pub kind: String,
    pub case: String,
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

fn save(tx: &mut Tx, ward: Id<Ward>, number: u32, kind: &str, case: &Case) -> Result<(), ApiError> {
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
    /// "exists", "outdated", "illegal" or "price".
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
    save(tx, id, 1, "published", &body)?;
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
    case.absent.push(pair);
    case.validate()
        .map_err(|what| ApiError::BadRequest(format!("invalid absence: {what}")))?;
    save(tx, id, ward.revision + 1, "absence", &case)?;
    Ok(ward.revision + 1)
}

#[derive(Clone, Debug, Wire, Serialize, Deserialize)]
pub struct Proposal {
    /// The revision the plan was worked out from.
    pub revision: u32,
    /// What its author says it costs.
    pub cost: u32,
    pub roster: Vec<Vec<Day>>,
}

#[derive(Debug, Wire, Serialize, Deserialize)]
pub struct Accepted {
    pub revision: u32,
    /// Who will be told.
    pub changed: Vec<u32>,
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
    let changed = case.changed(&body.roster);
    case.roster = body.roster;
    let revision = ward.revision + 1;
    save(tx, id, revision, "repair", &case)?;
    for &nurse in &changed {
        tx.enqueue(Notify {
            ward: id,
            revision,
            nurse,
        });
    }
    Ok(Accepted { revision, changed })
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
    .mount(routes![publish, current, absent, repair])
    .mount_jobs(jobs![Notify])
    .outbound(Host::new(NOTIFIER)))
}
