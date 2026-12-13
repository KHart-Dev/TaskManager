use notify::{Config, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs, io,
    io::Write,
    path::{Component, Path, PathBuf},
    sync::{Mutex, mpsc},
    time::{Duration, Instant, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager, State};

const NOTES: &str = "アイデアハブ";
const INBOX: &str = "inbox";
const TASKS: &str = "タスク一覧.md";

#[derive(Default)]
pub struct Vault(Mutex<Option<Session>>);

struct Session {
    root: PathBuf,
    _watcher: RecommendedWatcher,
}

#[derive(Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Fingerprint {
    hash: String,
    modified_at: u64,
}

#[derive(Serialize)]
pub struct VaultFile {
    path: String,
    text: Option<String>,
    fingerprint: Option<Fingerprint>,
    error: Option<String>,
}

fn ordinary(metadata: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if metadata.file_attributes() & 0x400 != 0 {
            return false;
        }
    }
    !metadata.file_type().is_symlink()
}

fn ordinary_directory(path: &Path) -> io::Result<()> {
    let metadata = fs::symlink_metadata(path)?;
    if metadata.is_dir() && ordinary(&metadata) {
        Ok(())
    } else {
        Err(io::Error::other("Vault path is not an ordinary directory"))
    }
}

fn ensure_directory(path: &Path) -> io::Result<()> {
    match fs::create_dir(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => ordinary_directory(path),
        Err(error) => Err(error),
    }
}

fn markdown(path: &Path) -> bool {
    path.extension()
        .and_then(|value| value.to_str())
        .is_some_and(|value| value.eq_ignore_ascii_case("md"))
}

fn allowed(path: &Path) -> bool {
    let parts: Vec<_> = path.components().collect();
    if !parts.iter().all(
        |part| matches!(part, Component::Normal(name) if !name.to_string_lossy().contains(':')),
    ) {
        return false;
    }
    markdown(path)
        && match parts.as_slice() {
            [Component::Normal(name)] => *name == TASKS,
            [Component::Normal(dir), _] if *dir == INBOX => true,
            [Component::Normal(dir), _, ..] => *dir == NOTES,
            _ => false,
        }
}

fn content_hash(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn read_file(path: &Path) -> io::Result<Option<(Vec<u8>, Fingerprint)>> {
    let metadata = match fs::symlink_metadata(path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error),
    };
    if !metadata.is_file() || !ordinary(&metadata) {
        return Err(io::Error::other("Vault path is not an ordinary file"));
    }
    let contents = fs::read(path)?;
    let modified_at = metadata
        .modified()?
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64;
    let hash = content_hash(&contents);
    Ok(Some((contents, Fingerprint { hash, modified_at })))
}

fn scan_dir(
    root: &Path,
    dir: &Path,
    recursive: bool,
    files: &mut Vec<VaultFile>,
) -> io::Result<()> {
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        let metadata = fs::symlink_metadata(&path)?;
        if !ordinary(&metadata) {
            continue;
        }
        if recursive && metadata.is_dir() {
            scan_dir(root, &path, true, files)?;
        } else if metadata.is_file() && markdown(&path) {
            files.extend(scan_file(root, &path));
        }
    }
    Ok(())
}

fn scan_file(root: &Path, path: &Path) -> Option<VaultFile> {
    let relative = path.strip_prefix(root).ok()?.to_str()?.replace('\\', "/");
    let mut file = VaultFile {
        path: relative,
        text: None,
        fingerprint: None,
        error: None,
    };
    match read_file(path) {
        Ok(Some((bytes, fingerprint))) => {
            file.fingerprint = Some(fingerprint);
            match String::from_utf8(bytes) {
                Ok(text) => file.text = Some(text),
                Err(error) => file.error = Some(error.to_string()),
            }
        }
        Ok(None) => return None,
        Err(error) => file.error = Some(error.to_string()),
    }
    Some(file)
}

fn debounce(app: AppHandle, events: mpsc::Receiver<notify::Result<notify::Event>>) {
    while let Ok(first) = events.recv() {
        let mut errors = first.err().into_iter().collect::<Vec<_>>();
        let started = Instant::now();
        while started.elapsed() < Duration::from_secs(2) {
            match events.recv_timeout(Duration::from_millis(350)) {
                Ok(Err(error)) => errors.push(error),
                Ok(Ok(_)) => {}
                Err(mpsc::RecvTimeoutError::Timeout) => break,
                Err(mpsc::RecvTimeoutError::Disconnected) => return,
            }
        }
        for error in errors {
            let _ = app.emit("vault-watch-error", error.to_string());
        }
        let _ = app.emit("vault-changed", ());
    }
}

#[tauri::command]
pub async fn vault_pick(window: tauri::WebviewWindow) -> Result<Option<String>, String> {
    let Some(folder) = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .pick_folder()
        .await
    else {
        return Ok(None);
    };
    ordinary_directory(&folder.path().join("Lattice"))
        .map_err(|error| format!("Lattice: {error}"))?;
    Ok(Some(folder.path().display().to_string()))
}

#[tauri::command]
pub fn vault_watch(
    app: AppHandle,
    vault: State<'_, Vault>,
    root: Option<String>,
) -> Result<(), String> {
    let mut session = vault.0.lock().map_err(|error| error.to_string())?;
    *session = None;
    let Some(root) = root else { return Ok(()) };
    let root = PathBuf::from(root);
    if !root.is_absolute() {
        return Err("Vault path must be absolute".into());
    }
    let lattice = root.join("Lattice");
    ordinary_directory(&lattice).map_err(|error| format!("Lattice: {error}"))?;
    for dir in [NOTES, INBOX] {
        ensure_directory(&lattice.join(dir)).map_err(|error| format!("{dir}: {error}"))?;
    }
    let (tx, rx) = mpsc::channel();
    let watch_root = lattice.clone();
    let mut watcher = RecommendedWatcher::new(
        move |result: notify::Result<notify::Event>| {
            let relevant = match &result {
                Ok(event) => {
                    !matches!(event.kind, EventKind::Access(_))
                        && (event.need_rescan()
                            || event.paths.iter().any(|path| {
                                if path == &watch_root {
                                    return true;
                                }
                                let Ok(path) = path.strip_prefix(&watch_root) else {
                                    return false;
                                };
                                let mut parts = path.components();
                                match parts.next() {
                                    Some(Component::Normal(dir)) if dir == NOTES => true,
                                    Some(Component::Normal(dir)) if dir == INBOX => {
                                        parts.count() <= 1
                                    }
                                    _ => false,
                                }
                            }))
                }
                Err(_) => true,
            };
            if relevant {
                let _ = tx.send(result);
            }
        },
        Config::default(),
    )
    .map_err(|error| error.to_string())?;
    watcher
        .watch(&lattice, RecursiveMode::Recursive)
        .map_err(|error| error.to_string())?;
    std::thread::spawn(move || debounce(app, rx));
    *session = Some(Session {
        root: lattice,
        _watcher: watcher,
    });
    Ok(())
}

fn with_root<T>(
    app: &AppHandle,
    root: &str,
    action: impl FnOnce(&Path) -> io::Result<T>,
) -> Result<T, String> {
    let vault = app.state::<Vault>();
    let session = vault.0.lock().map_err(|error| error.to_string())?;
    let path = &session.as_ref().ok_or("Vault watch is disabled")?.root;
    if path != &Path::new(root).join("Lattice") {
        return Err("Vault folder changed".into());
    }
    ordinary_directory(path).map_err(|error| error.to_string())?;
    action(path).map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn vault_scan(app: AppHandle, root: String) -> Result<Vec<VaultFile>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        with_root(&app, &root, |root| {
            let mut files = Vec::new();
            for (name, recursive) in [(NOTES, true), (INBOX, false)] {
                let dir = root.join(name);
                ensure_directory(&dir)?;
                scan_dir(root, &dir, recursive, &mut files)?;
            }
            files.extend(scan_file(root, &root.join(TASKS)));
            files.sort_by(|left, right| left.path.cmp(&right.path));
            Ok(files)
        })
    })
    .await
    .map_err(|error| error.to_string())?
}

fn write_checked(
    root: &Path,
    path: &str,
    text: &str,
    expected: Option<Fingerprint>,
) -> io::Result<Fingerprint> {
    let relative = Path::new(path);
    if !allowed(relative) {
        return Err(io::Error::other("Invalid Vault Markdown path"));
    }
    let mut dir = root.to_path_buf();
    for part in relative.parent().into_iter().flat_map(Path::components) {
        dir.push(part);
        ensure_directory(&dir)?;
    }
    let target = root.join(relative);
    let mut temp = tempfile::NamedTempFile::new_in(dir)?;
    temp.write_all(text.as_bytes())?;
    temp.as_file().sync_all()?;
    let modified_at = temp
        .as_file()
        .metadata()?
        .modified()?
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64;
    let current = read_file(&target)?.map(|(_, fingerprint)| fingerprint);
    if current != expected {
        return Err(io::Error::other("Vault file changed during sync"));
    }
    if expected.is_some() {
        temp.persist(&target)?;
    } else {
        temp.persist_noclobber(&target)?;
    }
    Ok(Fingerprint {
        hash: content_hash(text.as_bytes()),
        modified_at,
    })
}

#[tauri::command]
pub async fn vault_write(
    app: AppHandle,
    root: String,
    path: String,
    text: String,
    expected: Option<Fingerprint>,
) -> Result<Fingerprint, String> {
    tauri::async_runtime::spawn_blocking(move || {
        with_root(&app, &root, |root| {
            write_checked(root, &path, &text, expected)
        })
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stale_writes_preserve_the_external_edit_and_new_files_do_not_clobber() {
        let root = tempfile::tempdir().unwrap();
        let path = format!("{NOTES}/note.md");
        let written = write_checked(root.path(), &path, "First version", None).unwrap();
        assert_eq!(
            read_file(&root.path().join(&path)).unwrap().unwrap().1,
            written
        );
        fs::write(root.path().join(&path), "External edit").unwrap();
        assert!(write_checked(root.path(), &path, "Local edit", Some(written)).is_err());
        assert!(write_checked(root.path(), &path, "Local edit", None).is_err());
        assert_eq!(
            fs::read_to_string(root.path().join(&path)).unwrap(),
            "External edit"
        );
        let (_, current) = read_file(&root.path().join(&path)).unwrap().unwrap();
        write_checked(root.path(), &path, "Resolved", Some(current)).unwrap();
        assert_eq!(
            fs::read_to_string(root.path().join(&path)).unwrap(),
            "Resolved"
        );
    }

    #[test]
    fn writes_are_limited_to_supported_markdown_paths() {
        assert!(allowed(Path::new(&format!("{NOTES}/nested/note.md"))));
        assert!(allowed(Path::new("inbox/tasks.md")));
        assert!(!allowed(Path::new("inbox/processed/tasks.md")));
        assert!(!allowed(Path::new("inbox/../../outside.md")));
        assert!(!allowed(Path::new("inbox/file:stream.md")));
    }
}
