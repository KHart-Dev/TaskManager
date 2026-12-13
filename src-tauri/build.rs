fn main() {
    let manifest = tauri_build::AppManifest::new().commands(&[
        "load_snapshot",
        "save_snapshot",
        "vault_pick",
        "vault_watch",
        "vault_scan",
        "vault_write",
        "notification_permission",
        "show_reminder_notification",
        "take_reminder_activations",
        "ai_settings",
        "save_ai_settings",
        "clear_ai_settings",
        "ai_request",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
        .expect("failed to generate Lattice capabilities");
}
