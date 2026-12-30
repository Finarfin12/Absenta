use serde::{Deserialize, Serialize};
use tauri::{
    plugin::{Builder, PluginHandle, TauriPlugin},
    Manager, Runtime, State,
};

pub struct AndroidPush<R: Runtime>(PluginHandle<R>);

#[derive(Deserialize, Serialize)]
pub struct AndroidTarget {
    request_id: String,
    #[serde(rename = "type")]
    kind: String,
}

#[derive(Deserialize)]
struct TokenResponse {
    token: Option<String>,
}

#[derive(Deserialize)]
struct NotificationResponse {
    target: Option<AndroidTarget>,
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("absenta-android-push")
        .setup(|app, api| {
            let bridge = api.register_android_plugin("id.absenta.app", "AndroidPushPlugin")?;
            app.manage(AndroidPush(bridge));
            Ok(())
        })
        .build()
}

#[tauri::command]
pub async fn android_push_token<R: Runtime>(
    bridge: State<'_, AndroidPush<R>>,
) -> Result<Option<String>, String> {
    bridge
        .0
        .run_mobile_plugin_async::<TokenResponse>("token", ())
        .await
        .map(|response| response.token)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn take_android_notification<R: Runtime>(
    bridge: State<'_, AndroidPush<R>>,
) -> Result<Option<AndroidTarget>, String> {
    bridge
        .0
        .run_mobile_plugin_async::<NotificationResponse>("takeNotification", ())
        .await
        .map(|response| response.target)
        .map_err(|error| error.to_string())
}
