//! What the app knows about the computer or phone it is on, and a clock that minimised windows don't slow down.
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

use tauri::{AppHandle, Runtime, State, ipc::Channel};

use crate::net::{Sockets, close_all};

#[tauri::command]
pub async fn wifi_name() -> String { wifi().await.unwrap_or_default() }

#[cfg(windows)]
async fn wifi() -> Option<String> {
    use std::os::windows::process::CommandExt;
    const NO_WINDOW: u32 = 0x0800_0000;
    let out = tauri::async_runtime::spawn_blocking(|| std::process::Command::new("netsh").args(["wlan", "show", "interfaces"]).creation_flags(NO_WINDOW).output()).await.ok()?.ok()?;
    ssid(&String::from_utf8_lossy(&out.stdout))
}
/// Android tells only apps that may know where you are, which is too much to ask for a name.
#[cfg(not(windows))]
async fn wifi() -> Option<String> { None }

#[cfg_attr(not(windows), allow(dead_code))]
fn ssid(text: &str) -> Option<String> {
    text.lines().find_map(|line| { let (key, value) = line.split_once(':')?; (key.trim() == "SSID").then(|| value.trim().to_string()) })
}

/// Which page the clock ticks for. After a reload the old one stops.
#[derive(Default)]
pub struct Clock(Arc<AtomicU32>);

/// Called first by every page: closes what a page before it left open.
#[tauri::command]
pub fn begin(clock: State<'_, Clock>, sockets: State<'_, Sockets>) {
    clock.0.fetch_add(1, Ordering::Relaxed);
    close_all(&sockets);
}

/// Ticks once a second for as long as the page lives.
#[tauri::command]
pub fn clock(clock: State<'_, Clock>, tick: Channel<()>) {
    let (now, mine) = (clock.0.clone(), clock.0.load(Ordering::Relaxed));
    tauri::async_runtime::spawn(async move {
        let mut every = tokio::time::interval(Duration::from_secs(1));
        every.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop { every.tick().await; if now.load(Ordering::Relaxed) != mine || tick.send(()).is_err() { break } }
    });
}

#[tauri::command]
pub fn quit<R: Runtime>(app: AppHandle<R>) { app.exit(0) }

#[cfg(test)]
mod tests {
    #[test]
    fn reads_the_wifi_name() {
        assert_eq!(super::ssid("    Name : Wi-Fi\r\n    SSID                   : Hill: Cottage\r\n    BSSID : aa:bb"), Some("Hill: Cottage".into()));
        assert_eq!(super::ssid("There is no wireless interface"), None);
    }
}
