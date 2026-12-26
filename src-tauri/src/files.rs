//! The one file with your lights and settings.
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Manager, Runtime};

fn plain(e: impl std::fmt::Display) -> String { e.to_string() }

/// BULBHOUSE_DATA is for trying things out without touching the real file.
fn data_file<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    if let Some(file) = std::env::var_os("BULBHOUSE_DATA") { return Ok(file.into()) }
    Ok(app.path().app_data_dir().map_err(plain)?.join("bulbs.json"))
}

#[derive(Serialize)]
pub struct Saved { name: String, text: Option<String>, previous: Option<String>, earlier: Option<String> }

/// The saved data. On the very first start also what WiZ Control kept, which is only read.
#[tauri::command]
pub async fn data_read<R: Runtime>(app: AppHandle<R>) -> Result<Saved, String> {
    let file = data_file(&app)?;
    let text = read(&file).await?;
    let previous = fs::read(previous(&file)).ok().map(|b| String::from_utf8_lossy(&b).into_owned());
    let earlier = if text.is_some() || std::env::var_os("BULBHOUSE_DATA").is_some() { None } else {
        app.path().data_dir().ok().and_then(|dir| fs::read_to_string(dir.join("wiz-control").join("bulbs.json")).ok())
    };
    Ok(Saved { name: file.display().to_string(), text, previous, earlier })
}

/// The file as it is, however damaged: what to make of it is decided elsewhere. Right after signing in, other
/// programs may still hold it for a moment.
async fn read(file: &Path) -> Result<Option<String>, String> {
    let mut tries = 0;
    loop {
        match fs::read(file) {
            Ok(bytes) => return Ok(Some(String::from_utf8_lossy(&bytes).into_owned())),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(_) if tries < 30 => { tries += 1; tokio::time::sleep(Duration::from_millis(100)).await }
            Err(e) => return Err(plain(e)),
        }
    }
}
/// The last file that could be read, kept in case the newest one ever can't.
fn previous(file: &Path) -> PathBuf { file.with_extension("previous.json") }

/// Called once the file has proved to be fine.
#[tauri::command]
pub fn data_good<R: Runtime>(app: AppHandle<R>) -> Result<(), String> { let file = data_file(&app)?; fs::copy(&file, previous(&file)).map(|_| ()).map_err(plain) }

/// Replaces the file in one step, so it is never half-written.
#[tauri::command]
pub async fn data_write<R: Runtime>(app: AppHandle<R>, text: String) -> Result<(), String> {
    let done = replace(&data_file(&app)?, &text).await;
    if let Err(e) = &done { note(&app, &format!("Could not save: {e}")) }
    done
}

const NOTES: u64 = 64 * 1024;
/// Writes down, beside the data file, that saving went wrong and when, to find out why later. Never what was being saved.
pub fn note<R: Runtime>(app: &AppHandle<R>, what: &str) { if let Ok(file) = data_file(app) { let _ = note_in(&file.with_extension("problems.log"), what); } }
fn note_in(log: &Path, what: &str) -> std::io::Result<()> {
    if fs::metadata(log).is_ok_and(|m| m.len() > NOTES) { fs::remove_file(log)? }
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |t| t.as_secs());
    writeln!(fs::OpenOptions::new().create(true).append(true).open(log)?, "{} {what}", moment(now))
}
/// Seconds since 1970 as "2026-12-26 09:30:00 UTC" (the days by Howard Hinnant's civil_from_days).
fn moment(seconds: u64) -> String {
    let (days, s) = (seconds / 86_400 + 719_468, seconds % 86_400);
    let (era, doe) = (days / 146_097, days % 146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let (day, month) = (doy - (153 * mp + 2) / 5 + 1, if mp < 10 { mp + 3 } else { mp - 9 });
    format!("{}-{month:02}-{day:02} {:02}:{:02}:{:02} UTC", yoe + era * 400 + u64::from(month <= 2), s / 3600, s / 60 % 60, s % 60)
}

/// Access denied, sharing violation and lock violation: all of them mean "in a moment".
fn busy(e: &std::io::Error) -> bool { e.kind() == std::io::ErrorKind::PermissionDenied || (cfg!(windows) && matches!(e.raw_os_error(), Some(5 | 32 | 33))) }

async fn replace(file: &Path, text: &str) -> Result<(), String> {
    if let Some(folder) = file.parent() { fs::create_dir_all(folder).map_err(plain)? }
    let draft = file.with_extension("json.tmp");
    // onto the disk before it takes the old one's place: a power cut must not leave an empty file
    { let mut out = fs::File::create(&draft).map_err(plain)?; out.write_all(text.as_bytes()).map_err(plain)?; out.sync_all().map_err(plain)?; }
    let mut tries = 0;
    loop {
        match fs::rename(&draft, file) {
            Ok(()) => return Ok(()),
            // Windows refuses while another program is reading the file (a virus scanner, a backup)
            Err(e) if tries < 20 && busy(&e) => { tries += 1; tokio::time::sleep(Duration::from_millis(10 + tries * 10)).await }
            Err(e) => { let _ = fs::remove_file(&draft); return Err(plain(e)) }
        }
    }
}

/// Moves an unreadable file out of the way rather than losing it.
#[tauri::command]
pub fn data_set_aside<R: Runtime>(app: AppHandle<R>) -> Result<String, String> {
    let file = data_file(&app)?;
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |t| t.as_secs());
    let aside = file.with_extension(format!("damaged-{now}.json"));
    fs::rename(&file, &aside).map_err(plain)?;
    Ok(aside.display().to_string())
}

/// Returns the data file path even if reading failed.
#[tauri::command]
pub fn data_path<R: Runtime>(app: AppHandle<R>) -> Result<String, String> {
    Ok(data_file(&app)?.display().to_string())
}

#[cfg(desktop)]
fn folder_of(file: &Path) -> Result<&Path, String> {
    let raw = file.parent().ok_or_else(|| "No data folder".to_string())?;
    Ok(if raw.as_os_str().is_empty() { Path::new(".") } else { raw })
}

/// Opens the folder containing Bulbhouse's data file in the system file manager. On a phone nobody else can see it.
#[cfg(desktop)]
#[tauri::command]
pub fn open_data_folder<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    let file = data_file(&app)?;
    let folder = folder_of(&file)?;
    if !folder.exists() { fs::create_dir_all(folder).map_err(plain)?; }
    #[cfg(target_os = "windows")]
    std::process::Command::new("explorer").arg(folder.to_string_lossy().replace('/', "\\")).spawn().map_err(plain)?;
    #[cfg(target_os = "macos")]
    std::process::Command::new("open").arg(folder).spawn().map_err(plain)?;
    #[cfg(all(unix, not(target_os = "macos")))]
    std::process::Command::new("xdg-open").arg(folder).spawn().map_err(plain)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replaces_in_one_step() {
        let folder = std::env::temp_dir().join(format!("bulbhouse-{}", std::process::id()));
        let file = folder.join("deep").join("bulbs.json");
        tauri::async_runtime::block_on(async { replace(&file, "one").await.unwrap(); replace(&file, "two").await.unwrap(); });
        assert_eq!(fs::read_to_string(&file).unwrap(), "two");
        assert_eq!(fs::read_dir(file.parent().unwrap()).unwrap().count(), 1, "no draft left behind");
        fs::write(&file, b"{\"name\":\"\xff\xfe").unwrap();
        assert!(tauri::async_runtime::block_on(read(&file)).unwrap().unwrap().starts_with("{\"name\""), "damaged text still comes through");
        assert!(tauri::async_runtime::block_on(read(&folder.join("none"))).unwrap().is_none());
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn notes_what_went_wrong() {
        for (s, text) in [(0, "1970-01-01 00:00:00 UTC"), (951_782_400, "2000-02-29 00:00:00 UTC"), (1_798_277_399, "2026-12-26 09:29:59 UTC")] { assert_eq!(moment(s), text) }
        let log = std::env::temp_dir().join(format!("bulbhouse-{}.problems.log", std::process::id()));
        note_in(&log, "one").unwrap(); note_in(&log, "two").unwrap();
        assert_eq!(fs::read_to_string(&log).unwrap().lines().count(), 2);
        fs::write(&log, vec![b'x'; NOTES as usize + 1]).unwrap(); note_in(&log, "three").unwrap();
        assert!(fs::read_to_string(&log).unwrap().ends_with("three\n") && fs::metadata(&log).unwrap().len() < 100, "it never grows large");
        fs::remove_file(log).unwrap();
    }

    #[test]
    fn folder_of_handles_bare_and_nested_paths() {
        assert_eq!(folder_of(Path::new("bulbs.json")).unwrap(), Path::new("."));
        assert_eq!(folder_of(Path::new("dir/bulbs.json")).unwrap(), Path::new("dir"));
    }
}
