#[cfg(target_os = "android")]
mod android_push;
#[cfg(target_os = "windows")]
mod windows_notifications;

#[cfg(target_os = "android")]
#[tauri::command]
async fn save_android_download(
    app: tauri::AppHandle,
    filename: String,
    bytes: Vec<u8>,
) -> Result<(), String> {
    use tauri_plugin_android_fs::AndroidFsExt;

    let mime = match filename.rsplit_once('.') {
        Some((_, "xlsx")) => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        Some((_, "csv")) => "text/csv",
        Some((_, "pdf")) => "application/pdf",
        Some((_, "ics")) => "text/calendar",
        Some((_, "png")) => "image/png",
        Some((_, "jpg")) => "image/jpeg",
        _ => return Err("Unsupported file type".into()),
    };
    if filename.contains(['/', '\\']) {
        return Err("Invalid file name".into());
    }

    let fs = app.android_fs_async();
    if let Some(file) = fs
        .picker()
        .save_file(None, &filename, Some(mime), false)
        .await
        .map_err(|error| error.to_string())?
    {
        fs.write(&file, bytes)
            .await
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init());
    #[cfg(target_os = "android")]
    let builder = builder
        .plugin(tauri_plugin_android_fs::init())
        .plugin(android_push::init())
        .invoke_handler(tauri::generate_handler![
            save_android_download,
            android_push::android_push_token,
            android_push::take_android_notification
        ]);
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init());
    #[cfg(target_os = "windows")]
    let builder = builder
        .setup(|app| windows_notifications::setup(app).map_err(Into::into))
        .on_window_event(windows_notifications::on_window_event)
        .invoke_handler(tauri::generate_handler![
            windows_notifications::show_windows_notification,
            windows_notifications::set_allow_close
        ]);
    builder
        .run(tauri::generate_context!())
        .expect("failed to run Absenta");
}
