use std::path::Path;
use std::process::Command;

/// Builds the on-device AI helper (helpers/coach.swift) that the app ships
/// next to its own binary. Where the macOS SDK has no FoundationModels (older
/// Xcode), a stand-in is written that tells the app the coach is unavailable.
fn build_coach() {
    println!("cargo:rerun-if-changed=helpers/coach.swift");
    let target = std::env::var("TARGET").unwrap_or_else(|_| "aarch64-apple-darwin".into());
    let out = format!("binaries/pl-coach-{target}");
    std::fs::create_dir_all("binaries").expect("create binaries/");

    let built = target.contains("apple")
        && Command::new("xcrun")
            .args(["swiftc", "-O", "helpers/coach.swift", "-o", &out])
            .status()
            .map(|s| s.success())
            .unwrap_or(false);

    if !built {
        println!("cargo:warning=On-device coach not built (no FoundationModels SDK); using a stand-in");
        std::fs::write(
            &out,
            "#!/bin/sh\necho '{\"ok\":false,\"error\":\"This build has no on-device coach.\"}'\n",
        )
        .expect("write coach stand-in");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&out, std::fs::Permissions::from_mode(0o755)).ok();
        }
    }
    assert!(Path::new(&out).exists());
}

fn main() {
    build_coach();
    tauri_build::build()
}
