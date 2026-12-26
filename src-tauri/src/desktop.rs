//! The window: starting with the computer, closing properly, and one window at a time.
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::{App, AppHandle, Builder, Emitter, Manager, Runtime, State, WindowEvent, Wry};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_window_state::StateFlags;

/// Started together with the computer: wait in the taskbar.
const QUIET: &str = "--quiet";

pub fn show<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") { let _ = window.unminimize(); let _ = window.show(); let _ = window.set_focus(); }
}

/// The page has heard that it should finish, and is saving.
#[derive(Default)]
pub struct Leaving(AtomicBool);

#[tauri::command]
pub fn leaving(state: State<'_, Leaving>) { state.0.store(true, Ordering::Relaxed) }

/// The page saves what is still on its way and then quits by itself. One that doesn't answer gets 3 seconds; one that is
/// saving gets 12, more than the page itself allows, because another program may be holding the file.
fn leave(app: &AppHandle) {
    let _ = app.emit("leave", ());
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(3)).await;
        let saving = app.state::<Leaving>().0.load(Ordering::Relaxed);
        if saving { tokio::time::sleep(Duration::from_secs(9)).await }
        crate::files::note(&app, if saving { "Closed before saving was finished" } else { "Closed without an answer from the page; the last change may be missing" });
        app.exit(0)
    });
}

pub fn plugins(builder: Builder<Wry>) -> Builder<Wry> {
    // not the frame: a window remembered from before the app had its own title bar would get the old one back
    let remembered = StateFlags::all() & !StateFlags::VISIBLE & !StateFlags::DECORATIONS;
    builder
        .manage(Leaving::default())
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .plugin(tauri_plugin_autostart::Builder::new().app_name("Bulbhouse app").args([QUIET]).build())
        .plugin(tauri_plugin_window_state::Builder::new().with_state_flags(remembered).build())
        // the window goes at once; what is still on its way to the lights or the file is finished first
        .on_window_event(|window, event| if let WindowEvent::CloseRequested { api, .. } = event { api.prevent_close(); let _ = window.hide(); leave(window.app_handle()) })
}

pub fn set_up(app: &mut App) -> tauri::Result<()> {
    if !std::env::args().any(|a| a == QUIET) { show(app.handle()) }
    // Minimised last: showing a window that was maximised before opens it wide again. Never shown, it would be missing from the taskbar.
    else if let Some(window) = app.get_webview_window("main") { window.show()?; window.minimize()? }
    Ok(())
}

#[tauri::command]
pub fn autostart(app: AppHandle, on: Option<bool>) -> Result<bool, String> {
    let start = app.autolaunch();
    match on { Some(true) => start.enable(), Some(false) => start.disable(), None => Ok(()) }.map_err(|e| e.to_string())?;
    start.is_enabled().map_err(|e| e.to_string())
}
