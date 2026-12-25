mod desktop;
mod device;
mod files;
mod net;

pub fn run() {
    desktop::plugins(tauri::Builder::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .manage(net::Sockets::default())
        .manage(device::Clock::default())
        .invoke_handler(tauri::generate_handler![
            net::udp_open, net::udp_send, net::udp_close, net::tcp_open, net::tcp_send, net::tcp_close, net::http, net::networks,
            files::data_read, files::data_good, files::data_write, files::data_set_aside, files::data_path, files::open_data_folder, device::wifi_name, device::begin, device::clock, device::quit, desktop::autostart,
        ])
        .setup(|app| Ok(desktop::set_up(app)?))
        .run(tauri::generate_context!())
        .expect("Bulbhouse could not start");
}
