use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use serde_json::Value;
use std::{error::Error, fs, path::PathBuf, time::Duration};
use tauri::{AppHandle, Manager};

#[cfg(windows)]
mod notifications;

#[derive(Serialize)]
struct Snapshot {
    revision: i64,
    payload: Value,
}

fn database_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_local_data_dir()
        .map(|dir| dir.join("taskmanager.sqlite3"))
        .map_err(|error| error.to_string())
}

fn open_database(path: PathBuf) -> Result<Connection, Box<dyn Error>> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let db = Connection::open(path)?;
    db.busy_timeout(Duration::from_secs(5))?;
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS app_snapshot (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            revision INTEGER NOT NULL CHECK (revision >= 1),
            payload TEXT NOT NULL CHECK (json_valid(payload))
        ) STRICT;",
    )?;
    Ok(db)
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
        return Err("Unsupported TaskManager snapshot".into());
    }
    Ok(())
}

#[tauri::command]
async fn load_snapshot(app: AppHandle) -> Result<Option<Snapshot>, String> {
    let path = database_path(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let db = open_database(path).map_err(|error| error.to_string())?;
        let row: Option<(i64, String)> = db
            .query_row(
                "SELECT revision, payload FROM app_snapshot WHERE id = 1",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(|error| error.to_string())?;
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
        return Err("The database was updated by another TaskManager window".into());
    }
    Ok(revision + 1)
}

#[tauri::command]
async fn save_snapshot(app: AppHandle, revision: i64, payload: Value) -> Result<i64, String> {
    let path = database_path(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let db = open_database(path).map_err(|error| error.to_string())?;
        write_snapshot(&db, revision, &payload)
    })
    .await
    .map_err(|error| error.to_string())?
}

pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(
            notifications::activate_from_arguments,
        ))
        .manage(notifications::ActiveToasts::default())
        .invoke_handler(tauri::generate_handler![
            load_snapshot,
            save_snapshot,
            notifications::notification_permission,
            notifications::show_reminder_notification,
        ]);
    #[cfg(not(windows))]
    let builder = builder.invoke_handler(tauri::generate_handler![load_snapshot, save_snapshot]);
    builder
        .run(tauri::generate_context!())
        .expect("error while running TaskManager");
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn rejects_invalid_and_stale_saves_without_overwriting_the_latest_data() {
        let path = std::env::temp_dir().join(format!(
            "taskmanager-test-{}-{}.sqlite3",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let payload = json!({
            "version": 1, "projects": [], "tasks": [], "statuses": [],
            "dependencies": [], "tags": [], "milestones": [], "reminders": [],
            "folders": [], "documents": [], "docTaskLinks": [],
            "settings": { "theme": "light", "language": "ja" }
        });
        {
            let writer = open_database(path.clone()).unwrap();
            assert!(write_snapshot(&writer, 0, &json!({"version": 2})).is_err());
            assert_eq!(write_snapshot(&writer, 0, &payload).unwrap(), 1);
            let other = open_database(path.clone()).unwrap();
            assert!(write_snapshot(&other, 0, &payload).is_err());
            let mut updated = payload.clone();
            updated["settings"]["theme"] = json!("dark");
            assert_eq!(write_snapshot(&writer, 1, &updated).unwrap(), 2);
            assert!(write_snapshot(&other, 1, &payload).is_err());
        }
        {
            let reopened = open_database(path.clone()).unwrap();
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
        fs::remove_file(path).unwrap();
    }
}
