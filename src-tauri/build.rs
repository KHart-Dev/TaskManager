fn main() {
    let manifest = tauri_build::AppManifest::new().commands(&[
        "load_snapshot",
        "save_snapshot",
        "notification_permission",
        "show_reminder_notification",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
        .expect("failed to generate TaskManager capabilities");
}
