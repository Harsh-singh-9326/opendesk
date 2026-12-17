// OpenDesk Cross-Platform Tauri v2 Entry Point (Windows, Linux, macOS, Android, iOS)
use std::fs;
use std::path::PathBuf;

#[tauri::command]
fn opendesk_platform_info() -> serde_json::Value {
    serde_json::json!({
        "app": "OpenDesk",
        "version": env!("CARGO_PKG_VERSION"),
        "os": std::env::consts::OS,
        "arch": std::env::consts::ARCH
    })
}

#[tauri::command]
fn opendesk_atomic_write(path: String, bytes: Vec<u8>) -> Result<usize, String> {
    let target = PathBuf::from(&path);
    let tmp = PathBuf::from(format!("{path}.opendesk.tmp"));
    fs::write(&tmp, &bytes).map_err(|e| format!("Failed writing temp file: {e}"))?;
    fs::rename(&tmp, &target).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("Atomic rename failed: {e}")
    })?;
    Ok(bytes.len())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            opendesk_platform_info,
            opendesk_atomic_write
        ])
        .run(tauri::generate_context!())
        .expect("error while running OpenDesk Tauri application");
}
