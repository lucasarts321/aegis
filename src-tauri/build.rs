fn main() {
    tauri_build::build();
    // Recent MinGW includes a fallback manifest. Tauri supplies its own.
    if cfg!(windows) && std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("gnu") {
        if let Ok(result) = std::process::Command::new("gcc").arg("-dumpspecs").output() {
            let specs = String::from_utf8_lossy(&result.stdout).replace("\r\n", "\n");
            if let Some(end) = specs
                .split("*endfile:\n")
                .nth(1)
                .and_then(|s| s.lines().next())
            {
                let fallback = "%{!shared:%:if-exists(default-manifest.o%s)}";
                if end.contains(fallback) {
                    let path = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap())
                        .join("aegis.specs");
                    std::fs::write(
                        &path,
                        format!("*endfile:\n{}\n\n", end.replace(fallback, "")),
                    )
                    .unwrap();
                    println!("cargo:rustc-link-arg=-specs={}", path.display());
                }
            }
        }
    }
}
