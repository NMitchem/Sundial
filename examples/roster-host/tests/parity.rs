//! The Rust checker and the JavaScript one say the same about every plan and
//! every proof in `parity.jsonl`, down to the first thing wrong. `parity.mjs`
//! writes the file.

use roster_host::roster::{Case, Day, Proof};
use serde::Deserialize;

#[derive(Deserialize)]
struct Line {
    case: Case,
    #[serde(flatten)]
    claim: Claim,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Claim {
    Plan {
        plan: Vec<Vec<Day>>,
        verdict: serde_json::Value,
    },
    Proof {
        proof: Proof,
        floor: serde_json::Value,
    },
}

#[test]
fn both_checkers_agree() {
    let (mut legal, mut floors) = (0, 0);
    let lines: Vec<Line> = include_str!("parity.jsonl")
        .lines()
        .map(|l| serde_json::from_str(l).expect("a line"))
        .collect();
    for (i, line) in lines.iter().enumerate() {
        assert_eq!(line.case.validate(), Ok(()), "line {}", i + 1);
        match &line.claim {
            Claim::Plan { plan, verdict } => {
                let ours = match line.case.check(plan) {
                    Ok(cost) => serde_json::Value::from(cost),
                    Err(rule) => serde_json::Value::from(rule),
                };
                assert_eq!(ours, *verdict, "line {}", i + 1);
                legal += usize::from(ours.is_number());
            }
            Claim::Proof { proof, floor } => {
                let ours = match line.case.floor(proof) {
                    Ok(floor) => serde_json::Value::from(floor),
                    Err(what) => serde_json::Value::from(what),
                };
                assert_eq!(ours, *floor, "line {}", i + 1);
                floors += usize::from(ours.is_number());
            }
        }
    }
    assert!(
        lines.len() > 1500 && legal >= 90 && floors >= 300,
        "{} lines, {legal} legal plans and {floors} floors",
        lines.len()
    );
}
