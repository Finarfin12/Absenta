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
        Some((_, "png")) => "image/png",
        Some((_, "jpg")) => "image/jpeg",
        _ => return Err("Unsupported file type".into()),
    };
    if filename.contains(['/', '\\']) {
        return Err("Invalid file name".into());
    }

    let fs = app.android_fs_async();
    if let Some(file) = fs
        .file_picker()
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
        .plugin(tauri_plugin_dialog::init());
    #[cfg(target_os = "android")]
    let builder = builder
        .plugin(tauri_plugin_android_fs::init())
        .invoke_handler(tauri::generate_handler![save_android_download]);
    builder
        .run(tauri::generate_context!())
        .expect("failed to run Absenta");
}
