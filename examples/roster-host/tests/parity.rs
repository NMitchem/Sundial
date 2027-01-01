//! The Rust checker and the JavaScript one say the same about every plan in
//! `parity.jsonl`, down to the first rule broken. `parity.mjs` writes the file.

use roster_host::roster::{Case, Day};
use serde::Deserialize;

#[derive(Deserialize)]
struct Line {
    case: Case,
    plan: Vec<Vec<Day>>,
    verdict: serde_json::Value,
}

#[test]
fn both_checkers_agree() {
    let mut legal = 0;
    let lines: Vec<Line> = include_str!("parity.jsonl")
        .lines()
        .map(|l| serde_json::from_str(l).expect("a line"))
        .collect();
    for (i, line) in lines.iter().enumerate() {
        assert_eq!(line.case.validate(), Ok(()), "line {}", i + 1);
        let ours = match line.case.check(&line.plan) {
            Ok(cost) => serde_json::Value::from(cost),
            Err(rule) => serde_json::Value::from(rule),
        };
        assert_eq!(ours, line.verdict, "line {}", i + 1);
        legal += usize::from(ours.is_number());
    }
    assert!(
        lines.len() > 500 && legal >= 90,
        "{} lines, {legal} legal",
        lines.len()
    );
}
