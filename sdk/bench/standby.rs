// Native microbenchmark only. The driver supplies a diagonal optimal roster,
// positive off-diagonal cost deltas, and -1 for an unavailable move.
// Rows 0..n are staffed. Remaining people are spares. Each backwards sweep
// prices one more allowed move for *all* initial absences at once.
use std::hint::black_box;
use std::io::{self, Read};
use std::time::Instant;

fn price(edges: &[i32], n: usize, width: usize, moves: usize) -> Vec<i32> {
    let mut prev = vec![0; width];
    prev[..n].fill(-1);
    let mut next = prev.clone();
    for _ in 0..=moves {
        for (i, row) in edges.chunks_exact(width).enumerate() {
            let mut best = -1;
            for (&step, &rest) in row.iter().zip(&prev) {
                if step >= 0 && rest >= 0 {
                    let cost = step + rest;
                    if best < 0 || cost < best {
                        best = cost;
                    }
                }
            }
            next[i] = best;
        }
        std::mem::swap(&mut next, &mut prev);
    }
    prev
}

fn main() {
    let mut input = String::new();
    io::stdin().read_to_string(&mut input).unwrap();
    let mut words = input.split_whitespace();
    let mut integer = || words.next().unwrap().parse::<usize>().unwrap();
    let (n, width, moves, rounds) = (integer(), integer(), integer(), integer());
    let edges: Vec<i32> = words.map(|x| x.parse().unwrap()).collect();
    assert!(width >= n && n > 0 && edges.len() == n * width && moves < n);
    assert!(edges.iter().all(|&x| x >= -1 && x <= i32::MAX / n as i32));
    if rounds == 0 {
        println!("{:?}", price(&edges, n, width, moves));
        return;
    }
    let mut elapsed = Vec::new();
    for _ in 0..rounds + 25 {
        let start = Instant::now();
        black_box(price(black_box(&edges), n, width, moves));
        elapsed.push(start.elapsed().as_nanos());
    }
    println!("{:?}", &elapsed[25..]);
    println!("{:?}", price(&edges, n, width, moves));
}
