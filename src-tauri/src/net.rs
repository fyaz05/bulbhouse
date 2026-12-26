//! Messages to lights. The rules live in core/ (TypeScript); this only carries bytes, and only inside the home.
use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use socket2::{Domain, Protocol, Socket, Type};
use tauri::{State, async_runtime, ipc::Channel};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpStream, UdpSocket};
use tokio::sync::{Notify, mpsc};

const HUE_LOOKUP: &str = "https://discovery.meethue.com/";
const CONNECT: Duration = Duration::from_secs(4);
const LARGEST: usize = 1 << 20;

#[derive(Default)]
pub struct Sockets {
    next: AtomicU32,
    udp: Mutex<HashMap<u32, (Arc<UdpSocket>, Arc<Notify>)>>,
    tcp: Mutex<HashMap<u32, mpsc::UnboundedSender<Option<Vec<u8>>>>>,
}

/// What a socket tells the screens: something arrived, or it is over.
#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Heard {
    Data { data: Vec<u8>, ip: String },
    Closed,
}

fn plain(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// Lights live at private addresses. Nothing in the app can send anything elsewhere.
pub fn at_home(ip: Ipv4Addr) -> bool {
    ip.is_private() || ip.is_loopback() || ip.is_link_local() || ip.is_broadcast() || ip == Ipv4Addr::new(239, 255, 255, 250)
}
fn home_address(ip: &str) -> Result<Ipv4Addr, String> {
    let ip: Ipv4Addr = ip.parse().map_err(|_| "That is not an address".to_string())?;
    if at_home(ip) { Ok(ip) } else { Err("That address is not in your home".into()) }
}

/// The page has loaded anew: whatever its former self had open is of no use to anyone.
pub fn close_all(sockets: &Sockets) {
    for (_, (_, stop)) in sockets.udp.lock().unwrap().drain() { stop.notify_one() }
    sockets.tcp.lock().unwrap().clear();
}

#[tauri::command]
pub async fn udp_open(sockets: State<'_, Sockets>, port: u16, shared: bool, heard: Channel<Heard>) -> Result<u32, String> {
    let raw = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP)).map_err(plain)?;
    raw.set_reuse_address(shared).map_err(plain)?;
    raw.set_broadcast(true).map_err(plain)?;
    raw.set_nonblocking(true).map_err(plain)?;
    raw.bind(&SocketAddr::from((Ipv4Addr::UNSPECIFIED, port)).into()).map_err(plain)?;
    let socket = Arc::new(UdpSocket::from_std(raw.into()).map_err(plain)?);
    let (id, stop) = (sockets.next.fetch_add(1, Ordering::Relaxed), Arc::new(Notify::new()));
    sockets.udp.lock().unwrap().insert(id, (socket.clone(), stop.clone()));
    async_runtime::spawn(async move {
        let mut buffer = vec![0u8; 65_536];
        loop {
            tokio::select! {
                _ = stop.notified() => break,
                got = socket.recv_from(&mut buffer) => match got {
                    Ok((size, from)) => {
                        if let IpAddr::V4(ip) = from.ip() && at_home(ip) && heard.send(Heard::Data { data: buffer[..size].to_vec(), ip: ip.to_string() }).is_err() { break }
                    }
                    // Windows reports here that an earlier message found nobody; that is no reason to stop listening
                    Err(e) if e.kind() == std::io::ErrorKind::ConnectionReset => {}
                    Err(_) => { let _ = heard.send(Heard::Closed); break }
                },
            }
        }
    });
    Ok(id)
}

#[tauri::command]
pub async fn udp_send(sockets: State<'_, Sockets>, id: u32, data: Vec<u8>, port: u16, ip: String) -> Result<(), String> {
    let to = home_address(&ip)?;
    let socket = sockets.udp.lock().unwrap().get(&id).map(|(s, _)| s.clone()).ok_or("The socket is closed")?;
    socket.send_to(&data, (to, port)).await.map_err(plain)?;
    Ok(())
}

#[tauri::command]
pub fn udp_close(sockets: State<'_, Sockets>, id: u32) {
    if let Some((_, stop)) = sockets.udp.lock().unwrap().remove(&id) { stop.notify_one() }
}

#[tauri::command]
pub async fn tcp_open(sockets: State<'_, Sockets>, ip: String, port: u16, heard: Channel<Heard>) -> Result<u32, String> {
    let to = home_address(&ip)?;
    let stream = tokio::time::timeout(CONNECT, TcpStream::connect((to, port))).await.map_err(|_| "No answer".to_string())?.map_err(plain)?;
    let (mut reader, mut writer) = stream.into_split();
    let (send, mut outgoing) = mpsc::unbounded_channel::<Option<Vec<u8>>>();
    let id = sockets.next.fetch_add(1, Ordering::Relaxed);
    sockets.tcp.lock().unwrap().insert(id, send);
    async_runtime::spawn(async move {
        let mut buffer = vec![0u8; 16_384];
        loop {
            tokio::select! {
                got = reader.read(&mut buffer) => match got {
                    Ok(size) if size > 0 => if heard.send(Heard::Data { data: buffer[..size].to_vec(), ip: ip.clone() }).is_err() { break },
                    _ => break,
                },
                message = outgoing.recv() => match message {
                    Some(Some(data)) => if writer.write_all(&data).await.is_err() { break },
                    _ => break, // asked to close
                },
            }
        }
        let _ = heard.send(Heard::Closed);
    });
    Ok(id)
}

#[tauri::command]
pub fn tcp_send(sockets: State<'_, Sockets>, id: u32, data: Vec<u8>) {
    if let Some(send) = sockets.tcp.lock().unwrap().get(&id) { let _ = send.send(Some(data)); }
}

#[tauri::command]
pub fn tcp_close(sockets: State<'_, Sockets>, id: u32) {
    sockets.tcp.lock().unwrap().remove(&id);
}

#[cfg(not(target_os = "android"))]
fn client() -> reqwest::ClientBuilder { reqwest::Client::builder() }
/// Asking Android whom to trust takes a Java library of its own; the usual list is enough for one address.
#[cfg(target_os = "android")]
fn client() -> reqwest::ClientBuilder {
    reqwest::Client::builder().tls_certs_only(webpki_root_certs::TLS_SERVER_ROOT_CERTS.iter().filter_map(|c| reqwest::Certificate::from_der(c).ok()))
}

/// For the Hue Bridge, which speaks plain web requests, and for Philips' own lookup of it.
#[tauri::command]
pub async fn http(url: String, method: String, body: Option<String>, timeout: u64) -> Result<String, String> {
    let to = reqwest::Url::parse(&url).map_err(plain)?;
    if url != HUE_LOOKUP && !(to.scheme() == "http" && to.host_str().is_some_and(|h| home_address(h).is_ok())) { return Err("That address is not in your home".into()) }
    let client = client().timeout(Duration::from_millis(timeout.min(15_000))).redirect(reqwest::redirect::Policy::none()).no_proxy().build().map_err(plain)?;
    let mut request = client.request(method.parse().map_err(plain)?, to);
    if let Some(body) = body { request = request.header("Content-Type", "application/json").body(body) }
    let mut answer = request.send().await.map_err(plain)?;
    let mut body = Vec::new();
    while let Some(part) = answer.chunk().await.map_err(plain)? {
        if body.len() + part.len() > LARGEST { return Err("That answer is too long".into()) }
        body.extend_from_slice(&part);
    }
    Ok(String::from_utf8_lossy(&body).into_owned())
}

#[derive(Serialize)]
pub struct Subnet { ip: String, netmask: String }

/// Names that belong to virtual machines and VPNs rather than to a home. Windows calls them by description.
fn is_virtual(name: &str) -> bool {
    let name = name.to_lowercase();
    ["utun", "tun", "tap", "ppp", "wg", "ipsec", "zt", "tailscale", "docker", "br-", "veth", "vethernet", "vmnet", "vboxnet", "rmnet", "ccmni"].iter().any(|start| name.starts_with(start))
}

/// A phone's Wi-Fi, its own hotspot, or a cable. Mobile data has private addresses too, under a name each maker chooses.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
fn is_phone_wifi(name: &str) -> bool { ["wlan", "swlan", "ap", "softap", "wifi", "eth", "usb", "rndis"].iter().any(|start| name.strip_prefix(start).is_some_and(|rest| rest.chars().next().is_none_or(|c| c.is_ascii_digit() || c == '_'))) }
fn is_home(name: &str) -> bool { if cfg!(target_os = "android") { is_phone_wifi(name) } else { !is_virtual(name) } }

#[tauri::command]
pub fn networks() -> Vec<Subnet> {
    if_addrs::get_if_addrs().unwrap_or_default().into_iter().filter(|i| is_home(&i.name)).filter_map(|i| match i.addr {
        if_addrs::IfAddr::V4(a) if a.ip.is_private() => Some(Subnet { ip: a.ip.to_string(), netmask: a.netmask.to_string() }),
        _ => None,
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_home_addresses() {
        for ip in ["192.168.1.20", "10.0.0.3", "172.16.4.4", "127.0.0.1", "169.254.1.1", "255.255.255.255", "239.255.255.250"] { assert!(home_address(ip).is_ok(), "{ip}") }
        for ip in ["8.8.8.8", "172.32.0.1", "224.0.0.1", "example.com", "", "192.168.1"] { assert!(home_address(ip).is_err(), "{ip}") }
    }

    #[test]
    fn a_phone_looks_only_on_wifi() {
        for name in ["wlan0", "wlan1", "swlan0", "ap0", "ap_br_wlan2", "softap0", "eth0"] { assert!(is_phone_wifi(name), "{name}") }
        for name in ["rmnet_data0", "ccmni1", "tun0", "pdp_ip0", "apcli", "dummy0", "v4-rmnet_data0"] { assert!(!is_phone_wifi(name), "{name}") }
    }

    #[test]
    fn requests_stay_home() {
        let ask = |url: &str| async_runtime::block_on(http(url.into(), "GET".into(), None, 200));
        for url in ["http://8.8.8.8/", "https://discovery.meethue.com.evil.example/", "http://192.168.1.2.evil.example/", "file:///c:/windows/win.ini", "http://user@8.8.8.8/"] { assert_eq!(ask(url).unwrap_err(), "That address is not in your home", "{url}") }
    }
}
