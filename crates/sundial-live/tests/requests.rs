use serde_json::{json, Value};
use std::io::Write;
use std::process::{Command, Stdio};
use sundial_live::answer;

fn execute(request: &Value) -> Value {
    let reply = answer(&request.to_string());
    let value: Value = serde_json::from_str(&reply.json).unwrap();
    assert_eq!(value["ok"], reply.ok);
    value
}

fn example() -> Value {
    serde_json::from_str(include_str!("../example.json")).unwrap()
}

#[test]
fn exact_cover_and_noncommitting_preview() {
    let mut req = example();
    req["queries"].as_array_mut().unwrap().extend([
        json!({"op":"preview","task":"Door","slot":"Bea"}),
        json!({"op":"solve"}),
        json!({"op":"lock","task":"Desk","slot":"Alex"}),
        json!({"op":"cover","task":"Door","maxMoves":1}),
        json!({"op":"unlock","task":"Desk"}),
        json!({"op":"locks"}),
    ]);
    let response = execute(&req);
    let r = &response["results"];
    assert_eq!(r[0]["cost"], 190);
    assert_eq!(r[1], json!([]));
    assert_eq!(r[2][0]["cost"], 215);
    assert_eq!(r[2][0]["extraCost"], 25);
    assert_eq!(
        r[2][0]["moves"],
        json!([{"task":"Desk","from":"Alex","to":"Bea"}])
    );
    assert_eq!(r[3]["status"], "infeasible");
    assert_eq!(r[4], r[0]);
    assert_eq!(r[6], json!([]));
    assert_eq!(r[7], r[0]);
    assert_eq!(r[8], json!([]));
    req["detail"] = json!("summary");
    let response = execute(&req);
    let short = &response["results"];
    assert!(short[0].get("pairs").is_none() && short[2][0].get("pairs").is_none());
    assert_eq!(short[2][0]["moves"], r[2][0]["moves"]);
}

#[test]
fn strict_wire_format_and_safe_arithmetic() {
    let limit = ((1_i64 << 53) - 1) / (64 * 9);
    for (path, value) in [
        ("/version", json!(2)),
        ("/model/kind", json!("schedule")),
        ("/model", json!(["assignment", [], [], []])),
        ("/queries", json!([])),
        ("/queries/0", json!({"op":"solve","extra":true})),
        ("/queries/0", json!({"op":"options","task":"Door"})),
        ("/queries/0", json!(["solve"])),
        ("/queries/0", json!(["lock", "Door", "Jo"])),
        ("/queries/2/maxMoves", json!(-1)),
        ("/queries/2/maxMoves", json!(1_u64 << 53)),
        ("/model/tasks/0", json!("Desk")),
        ("/model/slots/0", json!("Alex")),
        ("/model/costs/1", json!([0])),
        ("/model/costs/0/0", json!(1.5)),
        ("/model/costs/0/0", json!(i64::MIN)),
        ("/model/costs/0/0", json!(limit + 1)),
    ] {
        let mut req = example();
        *req.pointer_mut(path).unwrap() = value;
        let reply = execute(&req);
        assert_eq!(reply["error"]["code"], "INVALID_REQUEST", "{path} {reply}");
        assert!(reply.get("results").is_none());
    }
    let mut req = example();
    req["detail"] = json!({"full":null});
    assert_eq!(execute(&req)["error"]["code"], "INVALID_REQUEST");
    req["detail"] = json!("full");
    req["model"]["costs"] = json!([[-limit, limit, null], [null, -limit, limit]]);
    req["queries"][2]["maxMoves"] = json!((1_u64 << 53) - 1);
    assert_eq!(execute(&req)["results"][2][0]["extraCost"], 4 * limit);
}

#[test]
fn negative_zero_is_an_integer() {
    let line = r#"{"version":1,"model":{"kind":"assignment","tasks":["A"],"slots":["C","D"],"costs":[[-0,2]]},"queries":[{"op":"solve"},{"op":"cover","task":"A","maxMoves":-0}]}"#;
    let reply: Value = serde_json::from_str(&answer(line).json).unwrap();
    assert_eq!(reply["results"][0]["cost"], 0, "{reply}");
    assert_eq!(reply["results"][1][0]["maxMoves"], 0);
    assert!(!answer(&line.replace("-0,2", "1.0,2")).ok);
}

#[test]
fn line_failures_do_not_emit_partial_results_or_poison_next_request() {
    let mut req = example();
    req["queries"][1] = json!({"op":"lock","task":"Door","slot":"Bea"});
    let mut child = Command::new(env!("CARGO_BIN_EXE_sundial-live"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    writeln!(child.stdin.take().unwrap(), "{{\n{}\n{}", req, example()).unwrap();
    let out = child.wait_with_output().unwrap();
    assert_eq!(out.status.code(), Some(1));
    let results: Vec<Value> = std::str::from_utf8(&out.stdout)
        .unwrap()
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    assert_eq!(results.len(), 3);
    assert_eq!(results[0]["error"]["code"], "INVALID_JSON");
    assert_eq!(results[1]["error"]["code"], "INFEASIBLE_LOCK");
    assert_eq!(results[1]["error"]["queryIndex"], 1);
    assert!(results[1].get("results").is_none());
    assert_eq!(results[2], execute(&example()));
}

// Enumerate all injective assignments, including unrelated changes. This
// oracle never uses augmenting paths, spare chains or price labels.
#[test]
fn all_three_by_four_graphs_against_exhaustive_repair() {
    let mut req = json!({"version":1,"model":{
        "kind":"assignment","tasks":["0","1","2"],"slots":["0","1","2","3"]},
        "queries":[{"op":"solve"}]});
    let mut permutations = Vec::new();
    for i in 0..4 {
        for j in 0..4 {
            for k in 0..4 {
                if i != j && i != k && j != k {
                    permutations.push([i, j, k]);
                }
            }
        }
    }
    for mask in 0..4096 {
        let costs: Vec<Vec<_>> = (0..3)
            .map(|i| {
                (0..4)
                    .map(|j| {
                        (mask & (1 << (4 * i + j)) != 0)
                            .then_some(((i + 1) * (j + 2) % 5) as i64 - 2)
                    })
                    .collect()
            })
            .collect();
        req["model"]["costs"] = json!(costs);
        let feasible: Vec<_> = permutations
            .iter()
            .filter_map(|plan| {
                let sum = plan
                    .iter()
                    .enumerate()
                    .map(|(i, &j)| costs[i][j])
                    .sum::<Option<i64>>()?;
                Some((*plan, sum))
            })
            .collect();
        let mut queries = vec![json!({"op":"solve"})];
        if !feasible.is_empty() {
            queries.extend((0..3).map(|cap| json!({"op":"cover","task":"0","maxMoves":cap})));
        }
        req["queries"] = json!(queries);
        let output = execute(&req);
        assert_eq!(output["ok"], true, "mask {mask}");
        let results = &output["results"];
        let base = &results[0];
        if feasible.is_empty() {
            let group = base["conflict"]["tasks"].as_array().unwrap();
            let neighbors = (0..4)
                .filter(|&j| group.iter().any(|t| costs[id(t)][j].is_some()))
                .count();
            assert!(neighbors < group.len());
            continue;
        }
        let parse_plan = |r: &Value| [0, 1, 2].map(|i| id(&r["pairs"][i]["slot"]));
        let chosen = parse_plan(base);
        let price = feasible.iter().map(|p| p.1).min().unwrap();
        assert!(feasible.contains(&(chosen, price)));
        assert_eq!(base["cost"], price);
        for cap in 0..3 {
            let mut expected = [None; 4];
            for &(plan, total) in &feasible {
                let moves = usize::from(plan[1] != chosen[1]) + usize::from(plan[2] != chosen[2]);
                if plan.contains(&chosen[0]) || moves > cap {
                    continue;
                }
                let best = &mut expected[plan[0]];
                if best.is_none_or(|old| (total, moves) < old) {
                    *best = Some((total, moves));
                }
            }
            let offered = results[cap + 1].as_array().unwrap();
            for r in offered {
                let first = id(&r["slot"]);
                let plan = parse_plan(r);
                let total = r["cost"].as_i64().unwrap();
                let moves = r["moves"].as_array().unwrap().len();
                assert_eq!(expected[first].take(), Some((total, moves)), "mask {mask}");
                assert!(feasible.contains(&(plan, total)));
                assert_eq!(plan[0], first);
                assert!(!plan.contains(&chosen[0]));
                assert_eq!(r["extraCost"], total - price);
                assert_eq!(
                    moves,
                    usize::from(plan[1] != chosen[1]) + usize::from(plan[2] != chosen[2])
                );
            }
            assert_eq!(expected, [None; 4], "mask {mask}, cap {cap}");
        }
    }
}

fn id(v: &Value) -> usize {
    v.as_str().unwrap().parse().unwrap()
}

#[test]
fn certificates_require_full_detail_and_preserve_shortages() {
    let mut req = example();
    req["queries"] = json!([{"op":"certificate"}]);
    let proof = &execute(&req)["results"][0];
    assert_eq!(proof["cost"], 190);
    assert_eq!(proof["rowPrices"].as_array().unwrap().len(), 2);
    assert_eq!(proof["slotPrices"].as_array().unwrap().len(), 3);
    req["model"]["costs"][0] = json!([null, null, null]);
    assert_eq!(execute(&req)["results"][0]["status"], "infeasible");
    req["detail"] = json!("summary");
    assert_eq!(execute(&req)["error"]["code"], "INVALID_REQUEST");
}
