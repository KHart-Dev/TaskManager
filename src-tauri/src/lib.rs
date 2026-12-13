use rusqlite::{Connection, OpenFlags, OptionalExtension, TransactionBehavior, params};
use serde::Serialize;
use serde_json::Value;
use std::{error::Error, fs, path::Path, time::Duration};
use tauri::{AppHandle, Manager};

mod vault;

#[cfg(windows)]
mod notifications;

#[cfg(windows)]
mod ai;

#[derive(Serialize)]
struct Snapshot {
    revision: i64,
    payload: Value,
}

fn database(app: &AppHandle) -> Result<Connection, String> {
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|error| error.to_string())?;
    open_database(&dir).map_err(|error| error.to_string())
}

fn open_database(dir: &Path) -> Result<Connection, Box<dyn Error>> {
    fs::create_dir_all(dir)?;
    let mut db = Connection::open(dir.join("lattice.sqlite3"))?;
    db.busy_timeout(Duration::from_secs(5))?;
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS app_snapshot (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            revision INTEGER NOT NULL CHECK (revision >= 1),
            payload TEXT NOT NULL CHECK (json_valid(payload))
        ) STRICT;
        CREATE TABLE IF NOT EXISTS reminder_toasts (
            token TEXT PRIMARY KEY,
            target TEXT NOT NULL CHECK (json_valid(target)),
            issued_at INTEGER NOT NULL DEFAULT (unixepoch())
        ) STRICT;",
    )?;
    let has_issued_at = |db: &Connection| {
        db.query_row(
            "SELECT EXISTS (SELECT 1 FROM pragma_table_info('reminder_toasts') WHERE name = 'issued_at')",
            [],
            |row| row.get::<_, bool>(0),
        )
    };
    if !has_issued_at(&db)? {
        let migration = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        if !has_issued_at(&migration)? {
            migration.execute_batch(
                "ALTER TABLE reminder_toasts ADD COLUMN issued_at INTEGER NOT NULL DEFAULT 0;
                 UPDATE reminder_toasts SET issued_at = unixepoch();",
            )?;
        }
        migration.commit()?;
    }
    db.execute_batch(
        "CREATE INDEX IF NOT EXISTS reminder_toasts_issued_at ON reminder_toasts (issued_at);",
    )?;
    let legacy = dir.join("taskmanager.sqlite3");
    if legacy.try_exists()? && !has_snapshot(&db)? {
        let migration = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        if read_snapshot(&migration)?.is_none() {
            let old = Connection::open_with_flags(legacy, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
            old.busy_timeout(Duration::from_secs(5))?;
            if let Some((revision, payload)) = read_snapshot(&old)? {
                validate(&serde_json::from_str(&payload)?)?;
                migration.execute(
                    "INSERT INTO app_snapshot (id, revision, payload) VALUES (1, ?1, ?2)",
                    params![revision, payload],
                )?;
            }
        }
        migration.commit()?;
    }
    Ok(db)
}

fn prune_reminder_toasts(db: &Connection) -> rusqlite::Result<usize> {
    db.execute(
        "DELETE FROM reminder_toasts WHERE issued_at <= unixepoch('now', '-90 days')",
        [],
    )
}

fn has_snapshot(db: &Connection) -> rusqlite::Result<bool> {
    db.query_row(
        "SELECT EXISTS (SELECT 1 FROM app_snapshot WHERE id = 1)",
        [],
        |row| row.get(0),
    )
}

fn read_snapshot(db: &Connection) -> rusqlite::Result<Option<(i64, String)>> {
    db.query_row(
        "SELECT revision, payload FROM app_snapshot WHERE id = 1",
        [],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )
    .optional()
}

fn validate(payload: &Value) -> Result<(), String> {
    let collections = [
        "projects",
        "tasks",
        "statuses",
        "dependencies",
        "tags",
        "milestones",
        "reminders",
        "folders",
        "documents",
        "docTaskLinks",
    ];
    if !matches!(payload["version"].as_u64(), Some(1 | 2))
        || !collections.iter().all(|key| payload[*key].is_array())
        || !matches!(
            payload["settings"]["theme"].as_str(),
            Some("light" | "dark")
        )
        || !matches!(payload["settings"]["language"].as_str(), Some("ja" | "en"))
    {
        return Err("Unsupported Lattice snapshot".into());
    }
    Ok(())
}

#[tauri::command]
async fn load_snapshot(app: AppHandle) -> Result<Option<Snapshot>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let db = database(&app)?;
        let row = read_snapshot(&db).map_err(|error| error.to_string())?;
        row.map(|(revision, raw)| {
            let payload = serde_json::from_str(&raw).map_err(|error| error.to_string())?;
            validate(&payload)?;
            Ok(Snapshot { revision, payload })
        })
        .transpose()
    })
    .await
    .map_err(|error| error.to_string())?
}

fn write_snapshot(db: &Connection, revision: i64, payload: &Value) -> Result<i64, String> {
    validate(payload)?;
    let raw = payload.to_string();
    let changed = if revision == 0 {
        db.execute(
            "INSERT INTO app_snapshot VALUES (1, 1, ?1) ON CONFLICT(id) DO NOTHING",
            [raw],
        )
    } else {
        db.execute(
            "UPDATE app_snapshot SET revision = revision + 1, payload = ?1
             WHERE id = 1 AND revision = ?2",
            params![raw, revision],
        )
    }
    .map_err(|error| error.to_string())?;
    if changed != 1 {
        return Err("The database was updated by another Lattice window".into());
    }
    Ok(revision + 1)
}

#[tauri::command]
async fn save_snapshot(app: AppHandle, revision: i64, payload: Value) -> Result<i64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let db = database(&app)?;
        write_snapshot(&db, revision, &payload)
    })
    .await
    .map_err(|error| error.to_string())?
}

pub fn run() {
    let builder = tauri::Builder::default().manage(vault::Vault::default());
    #[cfg(windows)]
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(
            notifications::activate_from_arguments,
        ))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(notifications::NotificationState::default())
        .setup(|app| {
            notifications::queue_startup_activation(app.handle());
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                loop {
                    if let Err(error) = database(&handle).and_then(|db| {
                        prune_reminder_toasts(&db).map_err(|error| error.to_string())
                    }) {
                        eprintln!("Could not prune old Lattice notifications: {error}");
                    }
                    std::thread::sleep(Duration::from_secs(86_400));
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_snapshot,
            save_snapshot,
            vault::vault_pick,
            vault::vault_watch,
            vault::vault_scan,
            vault::vault_write,
            notifications::notification_permission,
            notifications::show_reminder_notification,
            notifications::take_reminder_activations,
            ai::ai_settings,
            ai::save_ai_settings,
            ai::clear_ai_settings,
            ai::ai_request,
        ]);
    #[cfg(not(windows))]
    let builder = builder.invoke_handler(tauri::generate_handler![
        load_snapshot, save_snapshot, vault::vault_pick, vault::vault_watch,
        vault::vault_scan, vault::vault_write,
    ]);
    builder
        .run(tauri::generate_context!())
        .expect("error while running Lattice");
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn test_dir() -> std::path::PathBuf {
        std::env::temp_dir().join(format!(
            "lattice-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ))
    }

    fn payload() -> Value {
        json!({
            "version": 1, "projects": [], "tasks": [], "statuses": [],
            "dependencies": [], "tags": [], "milestones": [], "reminders": [],
            "folders": [], "documents": [], "docTaskLinks": [],
            "settings": { "theme": "light", "language": "ja" }
        })
    }

    #[test]
    fn prunes_expired_toasts_and_preserves_legacy_entries() {
        let dir = test_dir();
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("lattice.sqlite3");
        let old = Connection::open(&path).unwrap();
        old.execute_batch(
            "CREATE TABLE reminder_toasts (token TEXT PRIMARY KEY, target TEXT NOT NULL);
             INSERT INTO reminder_toasts VALUES ('legacy', '{}');",
        )
        .unwrap();
        drop(old);
        let db = open_database(&dir).unwrap();
        db.execute_batch(
            "INSERT INTO reminder_toasts VALUES ('expired', '{}', unixepoch('now', '-90 days'));
             INSERT INTO reminder_toasts VALUES ('recent', '{}', unixepoch('now', '-89 days'));",
        )
        .unwrap();
        assert_eq!(prune_reminder_toasts(&db).unwrap(), 1);
        assert_eq!(
            db.query_row("SELECT count(*) FROM reminder_toasts", [], |row| row
                .get::<_, i64>(0))
                .unwrap(),
            2
        );
        drop(db);
        fs::remove_file(path).unwrap();
        fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn rejects_invalid_and_stale_saves_without_overwriting_the_latest_data() {
        let dir = test_dir();
        let payload = payload();
        {
            let writer = open_database(&dir).unwrap();
            assert!(write_snapshot(&writer, 0, &json!({"version": 2})).is_err());
            assert_eq!(write_snapshot(&writer, 0, &payload).unwrap(), 1);
            let other = open_database(&dir).unwrap();
            assert!(write_snapshot(&other, 0, &payload).is_err());
            let mut updated = payload.clone();
            updated["settings"]["theme"] = json!("dark");
            assert_eq!(write_snapshot(&writer, 1, &updated).unwrap(), 2);
            assert!(write_snapshot(&other, 1, &payload).is_err());
        }
        {
            let reopened = open_database(&dir).unwrap();
            let (revision, raw): (i64, String) = reopened
                .query_row(
                    "SELECT revision, payload FROM app_snapshot WHERE id = 1",
                    [],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .unwrap();
            assert_eq!(revision, 2);
            let restored: Value = serde_json::from_str(&raw).unwrap();
            assert_eq!(restored["settings"]["theme"], "dark");
        }
        fs::remove_file(dir.join("lattice.sqlite3")).unwrap();
        fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn migrates_legacy_snapshot_with_revision_and_keeps_the_original() {
        let dir = test_dir();
        let mut expected = payload();
        expected["projects"] = json!([{"id": "legacy", "name": "Legacy project"}]);
        {
            let legacy = open_database(&dir).unwrap();
            assert_eq!(write_snapshot(&legacy, 0, &expected).unwrap(), 1);
            assert_eq!(write_snapshot(&legacy, 1, &expected).unwrap(), 2);
        }
        let old = dir.join("taskmanager.sqlite3");
        fs::rename(dir.join("lattice.sqlite3"), &old).unwrap();
        {
            let migrated = open_database(&dir).unwrap();
            assert_eq!(
                read_snapshot(&migrated).unwrap(),
                Some((2, expected.to_string()))
            );
            expected["settings"]["theme"] = json!("dark");
            assert_eq!(write_snapshot(&migrated, 2, &expected).unwrap(), 3);
        }
        assert_eq!(
            read_snapshot(&open_database(&dir).unwrap()).unwrap(),
            Some((3, expected.to_string()))
        );
        assert_eq!(
            read_snapshot(&Connection::open(&old).unwrap())
                .unwrap()
                .unwrap()
                .0,
            2
        );
        fs::remove_file(dir.join("lattice.sqlite3")).unwrap();
        fs::remove_file(old).unwrap();
        fs::remove_dir(dir).unwrap();
    }
}
