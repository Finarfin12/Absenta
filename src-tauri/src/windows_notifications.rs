use std::sync::atomic::{AtomicBool, Ordering};
use serde::Serialize;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WindowEvent,
};
use windows::{
    core::{w, IInspectable, Interface, HSTRING},
    Data::Xml::Dom::IXmlNode,
    Foundation::TypedEventHandler,
    Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID,
    UI::Notifications::{ToastNotification, ToastNotificationManager, ToastTemplateType},
};

static ALLOW_CLOSE: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Serialize)]
struct NotificationTarget {
    request_id: String,
    #[serde(rename = "type")]
    kind: String,
}

fn open_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn setup(app: &mut tauri::App) -> tauri::Result<()> {
    // Use the same identity as the NSIS Start menu shortcut.
    unsafe {
        let _ = SetCurrentProcessExplicitAppUserModelID(w!("id.absenta.app"));
    }
    let open = MenuItem::with_id(app, "open", "Buka Absenta", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Keluar", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    let mut tray = TrayIconBuilder::with_id("absenta")
        .tooltip("Absenta")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => open_window(app),
            "quit" => app.exit(0),
            _ => (),
        })
        .on_tray_icon_event(|tray, event| {
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                open_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

pub fn on_window_event(window: &tauri::Window, event: &WindowEvent) {
    if window.label() != "main" {
        return;
    }
    match event {
        WindowEvent::CloseRequested { api, .. } => {
            if !ALLOW_CLOSE.load(Ordering::SeqCst) && window.hide().is_ok() {
                api.prevent_close();
            }
        }
        WindowEvent::Resized(_) if window.is_minimized().unwrap_or(false) => {
            let _ = window.hide();
        }
        _ => {}
    }
}

fn show_toast(
    app: AppHandle,
    title: &str,
    body: &str,
    target: Option<NotificationTarget>,
) -> windows::core::Result<()> {
    let xml = ToastNotificationManager::GetTemplateContent(ToastTemplateType::ToastText02)?;
    let nodes = xml.GetElementsByTagName(&HSTRING::from("text"))?;
    for (index, value) in [title, body].into_iter().enumerate() {
        let text: IXmlNode = xml.CreateTextNode(&HSTRING::from(value))?.cast()?;
        nodes.Item(index as u32)?.AppendChild(&text)?;
    }
    let toast = ToastNotification::CreateToastNotification(&xml)?;
    toast.Activated(&TypedEventHandler::<ToastNotification, IInspectable>::new(
        move |_, _| {
            let handle = app.clone();
            let target = target.clone();
            let _ = app.run_on_main_thread(move || {
                open_window(&handle);
                if let Some(target) = target {
                    if let Some(window) = handle.get_webview_window("main") {
                        let _ = window.emit("absenta-notification-open", target);
                    }
                }
            });
            Ok(())
        },
    ))?;
    ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from("id.absenta.app"))?
        .Show(&toast)
}

#[tauri::command]
pub fn set_allow_close(allow: bool) {
    ALLOW_CLOSE.store(allow, Ordering::SeqCst);
}

#[tauri::command]
pub fn show_windows_notification(
    app: AppHandle,
    title: String,
    body: String,
    request_id: Option<String>,
    kind: String,
) -> Result<(), String> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };
    if window.is_visible().unwrap_or(true) && !window.is_minimized().unwrap_or(false) {
        return Ok(());
    }
    let target = match request_id {
        Some(id) if !id.is_empty() => Some(NotificationTarget { request_id: id, kind }),
        _ if matches!(kind.as_str(), "app_update" | "holiday_announcement") => {
            Some(NotificationTarget { request_id: String::new(), kind })
        }
        _ => None,
    };
    show_toast(app, &title, &body, target).map_err(|error| error.to_string())
}
