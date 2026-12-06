use serde::{Deserialize, Serialize};
use std::{collections::VecDeque, sync::Mutex};
use tauri::{AppHandle, Emitter, Manager, State};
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
pub struct ActiveToasts(Mutex<VecDeque<(Uuid, Option<ReminderTarget>, ToastNotification)>>);

use uuid::Uuid;

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct ReminderTarget {
    id: String,
    task_id: String,
    remind_at: String,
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
struct Activation {
    action: String,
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
    token: Uuid,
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

pub fn activate_from_arguments(app: &AppHandle, args: Vec<String>, _cwd: String) {
    let Some(uri) = args
        .iter()
        .skip(1)
        .find_map(|arg| arg.strip_prefix("lattice-reminder://"))
    else {
        focus_window(app);
        return;
    };
    let Some((action, token)) = uri.split_once('/') else {
        return;
    };
    if !matches!(action, "open" | "acknowledge" | "snooze") {
        return;
    }
    let Ok(token) = Uuid::parse_str(token) else {
        return;
    };
    let remembered = app.state::<ActiveToasts>();
    let Ok(mut active) = remembered.0.lock() else {
        return;
    };
    let Some(index) = active.iter().position(|(key, _, _)| *key == token) else {
        return;
    };
    let Some((_, target, _)) = active.remove(index) else {
        return;
    };
    drop(active);
    if action == "open" {
        focus_window(app);
    }
    if let Err(error) = app.emit_to(
        "main",
        "reminder-activated",
        Activation {
            action: action.into(),
            target,
        },
    ) {
        eprintln!("Could not deliver Windows reminder action: {error}");
    }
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
    active: State<ActiveToasts>,
    request: NotificationRequest,
) -> Result<(), String> {
    let token = Uuid::new_v4();
    let send = || -> windows::core::Result<ToastNotification> {
        let toast = create_toast(&request, token)?;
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
    let mut toasts = active.0.lock().map_err(|error| error.to_string())?;
    if toasts.len() >= 128 {
        toasts.pop_front();
    }
    toasts.push_back((token, request.target, toast));
    Ok(())
}
