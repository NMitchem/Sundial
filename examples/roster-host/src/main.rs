fn main() -> std::io::Result<()> {
    charpente::launch("127.0.0.1:8087", "./data", roster_host::build_app)
}
