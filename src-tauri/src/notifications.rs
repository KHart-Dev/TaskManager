use rusqlite::OptionalExtension;
use serde::{Deserialize, Serialize};
use std::{collections::VecDeque, sync::Mutex};
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;
use windows::{
    Data::Xml::Dom::XmlDocument,
    Foundation::TypedEventHandler,
    UI::Notifications::{
        NotificationSetting, ToastFailedEventArgs, ToastNotification, ToastNotificationManager,
        ToastNotifier,
    },
    core::{HSTRING, Ref},
};

#[derive(Default)]
pub struct NotificationState {
    pending: Mutex<Vec<(&'static str, Option<Uuid>)>>,
    toasts: Mutex<VecDeque<ToastNotification>>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct ReminderTarget {
    id: String,
    task_id: String,
    remind_at: String,
    snooze_count: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotificationRequest {
    title: String,
    body: String,
    acknowledge_label: String,
    snooze_label: String,
    target: Option<ReminderTarget>,
}

#[derive(Clone, Serialize)]
pub struct Activation {
    action: &'static str,
    target: Option<ReminderTarget>,
}

fn notifier(app: &AppHandle) -> windows::core::Result<ToastNotifier> {
    ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(&app.config().identifier))
}

#[tauri::command]
pub fn notification_permission(app: AppHandle) -> Result<&'static str, String> {
    let notifier = notifier(&app).map_err(|error| error.to_string())?;
    match notifier.Setting() {
        Ok(NotificationSetting::Enabled) => Ok("enabled"),
        Ok(_) => Ok("denied"),
        // Windows may have no per-app notification settings before the first toast.
        Err(error) if error.code().0 as u32 == 0x80070490 => Ok("unconfigured"),
        Err(error) => Err(error.to_string()),
    }
}

fn xml(value: &str) -> String {
    value
        .chars()
        .filter(|c| {
            (!c.is_control() || matches!(c, '\t' | '\r' | '\n'))
                && !matches!(c, '\u{fffe}' | '\u{ffff}')
        })
        .take(500)
        .collect::<String>()
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn create_toast(
    request: &NotificationRequest,
    token: &str,
) -> windows::core::Result<ToastNotification> {
    let actions = if request.target.is_some() {
        format!(
            r#"<actions><action content="{}" arguments="lattice-reminder://acknowledge/{token}" activationType="protocol"/><action content="{}" arguments="lattice-reminder://snooze/{token}" activationType="protocol"/></actions>"#,
            xml(&request.acknowledge_label),
            xml(&request.snooze_label),
        )
    } else {
        String::new()
    };
    let markup = format!(
        r#"<toast launch="lattice-reminder://open/{token}" activationType="protocol"><visual><binding template="ToastGeneric"><text>{}</text><text>{}</text></binding></visual>{}</toast>"#,
        xml(&request.title),
        xml(&request.body),
        actions,
    );
    let document = XmlDocument::new()?;
    document.LoadXml(&HSTRING::from(markup))?;
    ToastNotification::CreateToastNotification(&document)
}

fn parse_activation(
    args: impl IntoIterator<Item = String>,
) -> Option<(&'static str, Option<Uuid>)> {
    let uri = args
        .into_iter()
        .skip(1)
        .find_map(|arg| arg.strip_prefix("lattice-reminder://").map(str::to_owned))?;
    let (action, token) = uri.split_once('/').unwrap_or_default();
    let action = match action {
        "acknowledge" => "acknowledge",
        "snooze" => "snooze",
        _ => "open",
    };
    Some((action, Uuid::parse_str(token).ok()))
}

fn queue_activation(app: &AppHandle, activation: (&'static str, Option<Uuid>)) {
    let state = app.state::<NotificationState>();
    let Ok(mut pending) = state.pending.lock() else {
        eprintln!("Could not queue Windows reminder action");
        return;
    };
    pending.push(activation);
}

pub fn queue_startup_activation(app: &AppHandle) {
    if let Some(activation) =
        parse_activation(std::env::args_os().map(|arg| arg.to_string_lossy().into_owned()))
    {
        queue_activation(app, activation);
    }
}

pub fn activate_from_arguments(app: &AppHandle, args: Vec<String>, _cwd: String) {
    focus_window(app);
    if let Some(activation) = parse_activation(args) {
        queue_activation(app, activation);
        if let Err(error) = app.emit_to("main", "reminder-activation-pending", ()) {
            eprintln!("Could not signal Windows reminder action: {error}");
        }
    }
}

#[tauri::command]
pub fn take_reminder_activations(
    app: AppHandle,
    state: State<NotificationState>,
) -> Result<Vec<Activation>, String> {
    let pending = std::mem::take(&mut *state.pending.lock().map_err(|error| error.to_string())?);
    if !pending.is_empty() {
        focus_window(&app);
    }
    Ok(pending
        .iter()
        .map(|&(action, token)| Activation {
            action,
            target: token.and_then(|token| match resolve_target(&app, token) {
                Ok(target) => target,
                Err(error) => {
                    eprintln!("Could not resolve Windows reminder action: {error}");
                    None
                }
            }),
        })
        .collect())
}

fn resolve_target(app: &AppHandle, token: Uuid) -> Result<Option<ReminderTarget>, String> {
    let data: Option<String> = super::database(app)?
        .query_row(
            "SELECT target FROM reminder_toasts WHERE token = ?1",
            [token.to_string()],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    data.map(|target| serde_json::from_str(&target).map_err(|error| error.to_string()))
        .transpose()
}

fn focus_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[tauri::command]
pub fn show_reminder_notification(
    app: AppHandle,
    state: State<NotificationState>,
    request: NotificationRequest,
) -> Result<(), String> {
    let token = if let Some(target) = &request.target {
        let token = Uuid::new_v4().to_string();
        let target = serde_json::to_string(target).map_err(|error| error.to_string())?;
        super::database(&app)?
            .execute(
                "INSERT INTO reminder_toasts (token, target, issued_at) VALUES (?1, ?2, unixepoch())",
                [&token, &target],
            )
            .map_err(|error| error.to_string())?;
        token
    } else {
        "summary".into()
    };
    let send = || -> windows::core::Result<ToastNotification> {
        let toast = create_toast(&request, &token)?;
        let recipient = app.clone();
        toast.Failed(&TypedEventHandler::new(
            move |_, args: Ref<'_, ToastFailedEventArgs>| {
                let error = args.ok()?.ErrorCode()?;
                if let Err(emit_error) =
                    recipient.emit_to("main", "reminder-notification-failed", format!("{error:?}"))
                {
                    eprintln!("Could not report Windows notification failure: {emit_error}");
                }
                Ok(())
            },
        ))?;
        notifier(&app)?.Show(&toast)?;
        Ok(toast)
    };
    let toast = send().map_err(|error| error.to_string())?;
    let mut toasts = state.toasts.lock().map_err(|error| error.to_string())?;
    if toasts.len() >= 128 {
        toasts.pop_front();
    }
    toasts.push_back(toast);
    Ok(())
}
