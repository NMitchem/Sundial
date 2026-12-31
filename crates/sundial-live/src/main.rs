use std::io::{self, BufRead, Write};
use std::process::ExitCode;

fn main() -> io::Result<ExitCode> {
    let mut args = std::env::args_os().skip(1);
    if let Some(first) = args.next() {
        if first == "--example" && args.next().is_none() {
            print!("{}", include_str!("../example.json"));
            return Ok(ExitCode::SUCCESS);
        }
        eprintln!("Usage: sundial-live [--example]  (default: assignment JSON Lines on stdin)");
        return Ok(ExitCode::from(2));
    }
    let mut out = io::BufWriter::new(io::stdout().lock());
    let mut status = ExitCode::SUCCESS;
    for line in io::stdin().lock().lines() {
        let reply = sundial_live::answer(&line?);
        if !reply.ok {
            status = ExitCode::FAILURE;
        }
        writeln!(out, "{}", reply.json)?;
        out.flush()?;
    }
    Ok(status)
}
