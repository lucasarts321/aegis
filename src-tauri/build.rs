fn main() {
    // With Microsoft's linker Tauri gives its manifest to the app only. The tests
    // need it too, or Windows refuses to start them.
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
        let file = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("windows.manifest");
        println!("cargo:rerun-if-changed={}", file.display());
        println!("cargo:rustc-link-arg=/MANIFEST:EMBED");
        println!("cargo:rustc-link-arg=/MANIFESTINPUT:{}", file.display());
        let windows = tauri_build::WindowsAttributes::new_without_app_manifest();
        let attributes = tauri_build::Attributes::new().windows_attributes(windows);
        tauri_build::try_build(attributes).unwrap();
    } else {
        tauri_build::build();
    }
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
