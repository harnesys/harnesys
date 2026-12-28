use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::{Read, Seek, SeekFrom, Write};
use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::menu::{Menu, MenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalSize, RunEvent, Theme, UserAttentionType,
    WebviewUrl, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

const DEFAULT_HOST_PORT: u16 = 47474;
const SIDECAR_LOG_FILE: &str = "host-sidecar.log";
const DIAGNOSTIC_TAIL_BYTES: u64 = 16 * 1024;
const ASSISTANT_WINDOW_PREFIX: &str = "assistant-";
const MAIN_WINDOW_STATE_FILE: &str = "window-state.json";
const MIN_WINDOW_WIDTH: f64 = 320.0;
const MIN_WINDOW_HEIGHT: f64 = 240.0;
const MAX_WINDOW_DIMENSION: f64 = 100_000.0;
const WINDOW_STATE_SAVE_DEBOUNCE: Duration = Duration::from_millis(250);

/// Dev runs point the desktop shell at the dev host (`DEV_SERVER_PORT`) via
/// `SERVER_PORT`; packaged builds keep the default loopback port.
fn host_port() -> u16 {
    std::env::var("SERVER_PORT")
        .ok()
        .and_then(|value| value.trim().parse::<u16>().ok())
        .filter(|port| *port > 0)
        .unwrap_or(DEFAULT_HOST_PORT)
}

fn host_addr() -> SocketAddr {
    SocketAddr::V4(SocketAddrV4::new(Ipv4Addr::LOCALHOST, host_port()))
}

/// Bare TCP probe: is something occupying the host port (dev server, CLI-managed
/// host, or a sidecar still booting)? Used only for the reuse-vs-spawn decision.
fn host_alive() -> bool {
    TcpStream::connect_timeout(&host_addr(), Duration::from_millis(300)).is_ok()
}

const PROBE_TIMEOUT: Duration = Duration::from_millis(500);
const STATUS_LINE_PREFIX_LEN: usize = 12;

fn read_status_line(stream: &mut TcpStream) -> Option<String> {
    let mut buffer = [0u8; 128];
    let mut filled = 0;
    while filled < STATUS_LINE_PREFIX_LEN {
        match stream.read(&mut buffer[filled..]) {
            Ok(0) => break,
            Ok(read) => filled += read,
            Err(_) => return None,
        }
    }
    String::from_utf8(buffer[..filled].to_vec()).ok()
}

/// Readiness probe: the port is bound but the host answers `/health/live` only
/// after migrations and asset seeds, so the window must wait for a real 200.
fn host_ready() -> bool {
    let addr = host_addr();
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, PROBE_TIMEOUT) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(PROBE_TIMEOUT));
    let _ = stream.set_write_timeout(Some(PROBE_TIMEOUT));
    let request = format!("GET /health/live HTTP/1.1\r\nHost: {addr}\r\nConnection: close\r\n\r\n");
    if stream.write_all(request.as_bytes()).is_err() {
        return false;
    }
    match read_status_line(&mut stream) {
        Some(status) => status.starts_with("HTTP/1.1 200") || status.starts_with("HTTP/1.0 200"),
        None => false,
    }
}

struct HostProcess(Mutex<Option<CommandChild>>);

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AgentMenuAgent {
    agent_id: String,
    name: String,
    role: String,
    #[serde(default)]
    color: Option<String>,
    #[serde(default)]
    avatar: Option<String>,
    #[serde(default)]
    avatar_mode: Option<String>,
    #[serde(default)]
    avatar_emoji: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AgentMenuOrg {
    org_id: String,
    name: String,
    agents: Vec<AgentMenuAgent>,
}

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct AgentMenuPayload {
    orgs: Vec<AgentMenuOrg>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AgentTarget {
    org_id: String,
    agent_id: String,
}

/// Logical (DPI-independent) inner size of the main window, persisted in
/// `window-state.json` under the app config directory.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
struct WindowSize {
    width: f64,
    height: f64,
}

#[derive(Default)]
struct DesktopState {
    orgs: Mutex<Vec<AgentMenuOrg>>,
    /// Menu item id -> (org, agent) for the currently installed tray menu.
    menu_targets: Mutex<HashMap<String, AgentTarget>>,
    /// Window label -> (org, agent) for every assistant window we created.
    window_targets: Mutex<HashMap<String, AgentTarget>>,
    window_state_path: Mutex<Option<PathBuf>>,
    window_state_wake: Mutex<Option<Sender<()>>>,
    last_window_size: Mutex<Option<WindowSize>>,
}

static WINDOW_STATE_WRITE_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

fn sanitize_window_size(size: WindowSize) -> Option<WindowSize> {
    if !size.width.is_finite() || !size.height.is_finite() {
        return None;
    }
    if size.width <= 0.0 || size.height <= 0.0 {
        return None;
    }
    Some(WindowSize {
        width: size.width.clamp(MIN_WINDOW_WIDTH, MAX_WINDOW_DIMENSION),
        height: size.height.clamp(MIN_WINDOW_HEIGHT, MAX_WINDOW_DIMENSION),
    })
}

fn clamp_window_size_to_bounds(
    size: WindowSize,
    max_width: Option<f64>,
    max_height: Option<f64>,
) -> WindowSize {
    let width = match max_width.filter(|value| value.is_finite() && *value > 0.0) {
        Some(max) => size.width.min(max.max(MIN_WINDOW_WIDTH)),
        None => size.width,
    };
    let height = match max_height.filter(|value| value.is_finite() && *value > 0.0) {
        Some(max) => size.height.min(max.max(MIN_WINDOW_HEIGHT)),
        None => size.height,
    };
    WindowSize { width, height }
}

fn read_window_size(path: &Path) -> Option<WindowSize> {
    let raw = fs::read_to_string(path).ok()?;
    let parsed: WindowSize = serde_json::from_str(&raw).ok()?;
    sanitize_window_size(parsed)
}

fn write_window_size(path: &Path, size: WindowSize) -> std::io::Result<()> {
    let lock = WINDOW_STATE_WRITE_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = lock.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let data = serde_json::to_vec(&size).map_err(std::io::Error::other)?;
    let temp_path = path.with_extension("json.tmp");
    fs::write(&temp_path, data)?;
    fs::rename(&temp_path, path)
}

fn logical_size_from_physical(
    physical: PhysicalSize<u32>,
    scale_factor: f64,
    minimized: bool,
    maximized: bool,
    fullscreen: bool,
) -> Option<WindowSize> {
    if minimized || maximized || fullscreen {
        return None;
    }
    if physical.width == 0 || physical.height == 0 {
        return None;
    }
    if !scale_factor.is_finite() || scale_factor <= 0.0 {
        return None;
    }
    sanitize_window_size(WindowSize {
        width: physical.width as f64 / scale_factor,
        height: physical.height as f64 / scale_factor,
    })
}

fn webview_window_size(window: &tauri::WebviewWindow) -> Option<WindowSize> {
    let physical = window.inner_size().ok()?;
    let scale_factor = window.scale_factor().ok()?;
    logical_size_from_physical(
        physical,
        scale_factor,
        window.is_minimized().unwrap_or(false),
        window.is_maximized().unwrap_or(false),
        window.is_fullscreen().unwrap_or(false),
    )
}

fn native_window_size<R: tauri::Runtime>(window: &tauri::Window<R>) -> Option<WindowSize> {
    let physical = window.inner_size().ok()?;
    let scale_factor = window.scale_factor().ok()?;
    logical_size_from_physical(
        physical,
        scale_factor,
        window.is_minimized().unwrap_or(false),
        window.is_maximized().unwrap_or(false),
        window.is_fullscreen().unwrap_or(false),
    )
}

fn spawn_window_state_worker(app: AppHandle, path: PathBuf, rx: mpsc::Receiver<()>) {
    std::thread::spawn(move || loop {
        if rx.recv().is_err() {
            break;
        }
        loop {
            match rx.recv_timeout(WINDOW_STATE_SAVE_DEBOUNCE) {
                Ok(()) => {}
                Err(RecvTimeoutError::Timeout) => break,
                Err(RecvTimeoutError::Disconnected) => {
                    if let Some(size) = *app
                        .state::<DesktopState>()
                        .last_window_size
                        .lock()
                        .unwrap_or_else(|poisoned| poisoned.into_inner())
                    {
                        let _ = write_window_size(&path, size);
                    }
                    return;
                }
            }
        }
        let latest = *app
            .state::<DesktopState>()
            .last_window_size
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(size) = latest {
            let _ = write_window_size(&path, size);
        }
    });
}

fn record_main_window_size(app: &AppHandle, size: Option<WindowSize>) {
    let Some(size) = size else {
        return;
    };
    let state = app.state::<DesktopState>();
    *state
        .last_window_size
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(size);
    let wake = state
        .window_state_wake
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .as_ref()
        .cloned();
    if let Some(tx) = wake {
        let _ = tx.send(());
    }
}

fn flush_main_window_size(app: &AppHandle) {
    let live = app
        .get_webview_window("main")
        .and_then(|window| webview_window_size(&window));
    let state = app.state::<DesktopState>();
    if let Some(size) = live {
        *state
            .last_window_size
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(size);
    }
    let size = *state
        .last_window_size
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let path = state
        .window_state_path
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clone();
    if let (Some(size), Some(path)) = (size, path) {
        let _ = write_window_size(&path, size);
    }
}

fn restore_main_window_size(path: &Path, window: &tauri::WebviewWindow) {
    let Some(saved) = read_window_size(path) else {
        return;
    };
    let bounds = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten())
        .or_else(|| {
            window
                .available_monitors()
                .ok()
                .and_then(|monitors| monitors.into_iter().next())
        })
        .map(|monitor| {
            let scale = monitor.scale_factor();
            let work_area = monitor.work_area();
            (
                work_area.size.width as f64 / scale,
                work_area.size.height as f64 / scale,
            )
        });
    let (max_width, max_height) = match bounds {
        Some((width, height)) => (Some(width), Some(height)),
        None => (None, None),
    };
    let size = clamp_window_size_to_bounds(saved, max_width, max_height);
    if window
        .set_size(LogicalSize::new(size.width, size.height))
        .is_ok()
    {
        let _ = window.center();
    }
}

fn init_window_state(app: &AppHandle) {
    let Ok(config_dir) = app.path().app_config_dir() else {
        return;
    };
    let path = config_dir.join(MAIN_WINDOW_STATE_FILE);
    app.state::<DesktopState>()
        .window_state_path
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .replace(path.clone());
    if let Some(window) = app.get_webview_window("main") {
        restore_main_window_size(&path, &window);
    }
    let (tx, rx) = mpsc::channel();
    app.state::<DesktopState>()
        .window_state_wake
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .replace(tx);
    spawn_window_state_worker(app.clone(), path, rx);
}

/// Bundled skills/presets live in the resource dir for packaged builds
/// (`Contents/Resources/assets`). Returned only when it actually exists —
/// in dev builds the resource dir holds no assets and the host falls back
/// to its own resolution.
fn bundled_assets_env(app: &AppHandle) -> Option<PathBuf> {
    let dir = app.path().resource_dir().ok()?.join("assets");
    dir.is_dir().then_some(dir)
}

fn sidecar_log_path(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_log_dir()
        .ok()
        .or_else(|| app.path().app_config_dir().ok())
        .map(|dir| dir.join(SIDECAR_LOG_FILE))
}

fn reset_sidecar_log(path: &Path, text: &str) {
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let _ = fs::write(path, format!("{text}\n"));
}

fn append_sidecar_log(path: &Path, text: &str) {
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(mut file) = fs::OpenOptions::new().create(true).append(true).open(path) {
        let _ = file.write_all(text.as_bytes());
        if !text.ends_with('\n') {
            let _ = file.write_all(b"\n");
        }
    }
}

fn read_log_tail(path: &Path) -> Option<String> {
    let mut file = fs::File::open(path).ok()?;
    let length = file.metadata().ok()?.len();
    if length > DIAGNOSTIC_TAIL_BYTES {
        file.seek(SeekFrom::Start(length - DIAGNOSTIC_TAIL_BYTES))
            .ok()?;
    }
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes).ok()?;
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopDiagnostics {
    log_path: Option<String>,
    tail: String,
}

fn diagnostics_from_path(path: Option<PathBuf>) -> DesktopDiagnostics {
    let tail = path.as_deref().and_then(read_log_tail).unwrap_or_default();
    DesktopDiagnostics {
        log_path: path.map(|value| value.to_string_lossy().into_owned()),
        tail,
    }
}

#[tauri::command]
fn desktop_diagnostics(app: AppHandle) -> DesktopDiagnostics {
    diagnostics_from_path(sidecar_log_path(&app))
}

/// Spawn the bundled host sidecar unless a host already listens on the port
/// (dev server or CLI-managed host — the window talks to whichever is there).
fn spawn_host(app: &AppHandle) -> Result<(), String> {
    if host_alive() {
        if let Some(path) = sidecar_log_path(app) {
            reset_sidecar_log(
                &path,
                &format!(
                    "--- reusing host already listening on 127.0.0.1:{} ---",
                    host_port()
                ),
            );
        }
        return Ok(());
    }
    let log_path = sidecar_log_path(app);
    if let Some(path) = &log_path {
        reset_sidecar_log(path, "--- starting harnesys-host sidecar ---");
    }
    let mut command = app
        .shell()
        .sidecar("harnesys-host")
        .map_err(|e| e.to_string())?
        .env("SERVER_HOST", "127.0.0.1")
        .env("SERVER_PORT", host_port().to_string());
    if let Some(dir) = bundled_assets_env(app) {
        command = command.env("HARNESYS_BUNDLED_ASSETS", dir.to_string_lossy().to_string());
    }
    let (mut rx, child) = command.spawn().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn(async move {
        while let Some(event) = rx.recv().await {
            let Some(path) = log_path.as_deref() else {
                continue;
            };
            match event {
                CommandEvent::Stdout(bytes) => {
                    let line = String::from_utf8_lossy(&bytes);
                    append_sidecar_log(path, &format!("[stdout] {line}"));
                }
                CommandEvent::Stderr(bytes) => {
                    let line = String::from_utf8_lossy(&bytes);
                    append_sidecar_log(path, &format!("[stderr] {line}"));
                }
                CommandEvent::Error(message) => {
                    append_sidecar_log(path, &format!("[error] {message}"));
                }
                CommandEvent::Terminated(payload) => {
                    append_sidecar_log(
                        path,
                        &format!(
                            "--- harnesys-host sidecar exited (code {:?}, signal {:?}) ---",
                            payload.code, payload.signal
                        ),
                    );
                }
                _ => {}
            }
        }
    });
    app.state::<HostProcess>().0.lock().unwrap().replace(child);
    Ok(())
}

fn wait_host(timeout_ms: u64) -> bool {
    for _ in 0..(timeout_ms / 200) {
        if host_ready() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    host_ready()
}

/// Kill the host sidecar so the updater can replace its binary (Windows NSIS).
#[tauri::command]
fn stop_host(app: AppHandle) {
    if let Some(child) = app.state::<HostProcess>().0.lock().unwrap().take() {
        let _ = child.kill();
    }
}

/// POSIX paths of the files/folders currently on the system clipboard
/// (e.g. copied in Finder). Reads NSPasteboard through osascript/JXA so no
/// extra crates are needed. macOS only; other platforms return an empty
/// list and the UI falls back to the webview paste event.
#[tauri::command]
async fn pasteboard_paths() -> Vec<String> {
    #[cfg(target_os = "macos")]
    {
        use std::process::Command;
        const SCRIPT: &str = concat!(
            "ObjC.import(\"Cocoa\");",
            " var pb = $.NSPasteboard.generalPasteboard;",
            " var urls = pb.readObjectsForClassesOptions($.NSArray.arrayWithObject($.NSURL), $());",
            " if (urls.isNil()) { \"\" } else {",
            "   ObjC.unwrap(urls).map(function (u) { return ObjC.unwrap(u.path); }).join(\"\\n\")",
            " }",
        );
        let Ok(output) = Command::new("osascript")
            .args(["-l", "JavaScript", "-e", SCRIPT])
            .output()
        else {
            return vec![];
        };
        if !output.status.success() {
            return vec![];
        }
        return String::from_utf8_lossy(&output.stdout)
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty())
            .map(str::to_string)
            .collect();
    }
    #[cfg(not(target_os = "macos"))]
    {
        vec![]
    }
}

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

const TRAY_BLACK: &[u8] = include_bytes!("../icons/tray-black.png");
const TRAY_WHITE: &[u8] = include_bytes!("../icons/tray-white.png");

fn tray_icon(theme: Option<Theme>) -> tauri::image::Image<'static> {
    let bytes = if matches!(theme, Some(Theme::Dark)) {
        TRAY_WHITE
    } else {
        TRAY_BLACK
    };
    tauri::image::Image::from_bytes(bytes).expect("tray icon")
}

fn toggle_devtools(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        if window.is_devtools_open() {
            window.close_devtools();
        } else {
            window.open_devtools();
        }
    }
}

fn agent_window_label(org_id: &str, agent_id: &str) -> String {
    let mut hasher = DefaultHasher::new();
    org_id.hash(&mut hasher);
    agent_id.hash(&mut hasher);
    format!("{ASSISTANT_WINDOW_PREFIX}{:016x}", hasher.finish())
}

fn agent_menu_label(agent: &AgentMenuAgent) -> String {
    let role = agent.role.trim();
    if role.is_empty() {
        agent.name.clone()
    } else {
        format!("{} — {}", agent.name, role)
    }
}

fn compose_tray_menu(
    app: &AppHandle,
) -> tauri::Result<(Menu<tauri::Wry>, HashMap<String, AgentTarget>)> {
    let menu = Menu::new(app)?;
    let open = MenuItem::with_id(app, "open", "Open Harnesys", true, None::<&str>)?;
    menu.append(&open)?;

    let orgs = app.state::<DesktopState>().orgs.lock().unwrap().clone();
    let mut targets = HashMap::new();
    if !orgs.is_empty() {
        let agents_menu = Submenu::with_id(app, "agents", "Agents", true)?;
        let mut next_id = 0usize;
        for org in orgs {
            let org_title = if org.name.trim().is_empty() {
                org.org_id.clone()
            } else {
                org.name.clone()
            };
            let org_menu = Submenu::new(app, org_title, true)?;
            if org.agents.is_empty() {
                let empty_id = format!("agents-empty-{next_id}");
                next_id += 1;
                let empty = MenuItem::with_id(app, empty_id, "No agents", false, None::<&str>)?;
                org_menu.append(&empty)?;
            } else {
                for agent in &org.agents {
                    let item_id = format!("agent-{next_id}");
                    next_id += 1;
                    let item = MenuItem::with_id(
                        app,
                        item_id.clone(),
                        agent_menu_label(agent),
                        true,
                        None::<&str>,
                    )?;
                    org_menu.append(&item)?;
                    targets.insert(
                        item_id,
                        AgentTarget {
                            org_id: org.org_id.clone(),
                            agent_id: agent.agent_id.clone(),
                        },
                    );
                }
            }
            agents_menu.append(&org_menu)?;
        }
        menu.append(&agents_menu)?;
    }

    let devtools = MenuItem::with_id(
        app,
        "devtools",
        "Toggle Developer Tools",
        true,
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(app, "quit", "Quit Harnesys", true, None::<&str>)?;
    menu.append(&devtools)?;
    menu.append(&quit)?;
    Ok((menu, targets))
}

fn refresh_tray_menu(app: &AppHandle) -> Result<(), String> {
    let (menu, targets) = compose_tray_menu(app).map_err(|e| e.to_string())?;
    {
        let state = app.state::<DesktopState>();
        *state.menu_targets.lock().unwrap() = targets;
    }
    let tray = app.tray_by_id("main").ok_or("tray is not initialized")?;
    tray.set_menu(Some(menu)).map_err(|e| e.to_string())?;
    Ok(())
}

fn lookup_agent_names(
    app: &AppHandle,
    org_id: &str,
    agent_id: &str,
) -> (Option<String>, Option<String>) {
    let state = app.state::<DesktopState>();
    let orgs = state.orgs.lock().unwrap();
    let Some(org) = orgs.iter().find(|org| org.org_id == org_id) else {
        return (None, None);
    };
    let agent = org.agents.iter().find(|agent| agent.agent_id == agent_id);
    (
        Some(org.name.clone()),
        agent.map(|agent| agent.name.clone()),
    )
}

fn agent_window_title(app: &AppHandle, org_id: &str, agent_id: &str) -> String {
    let (org_name, agent_name) = lookup_agent_names(app, org_id, agent_id);
    match (agent_name, org_name) {
        (Some(agent), Some(org)) if !org.trim().is_empty() => format!("{agent} — {org}"),
        (Some(agent), _) => agent,
        _ => "Harnesys Agent".to_string(),
    }
}

fn open_agent_window_inner(app: &AppHandle, org_id: &str, agent_id: &str) -> Result<(), String> {
    let existing_label = {
        let state = app.state::<DesktopState>();
        let targets = state.window_targets.lock().unwrap();
        targets
            .iter()
            .find(|(_, target)| target.org_id == org_id && target.agent_id == agent_id)
            .map(|(label, _)| label.clone())
    };
    let label = match existing_label {
        Some(label) => label,
        None => {
            let base = agent_window_label(org_id, agent_id);
            let state = app.state::<DesktopState>();
            let targets = state.window_targets.lock().unwrap();
            let mut candidate = base.clone();
            let mut suffix = 1usize;
            while app.get_webview_window(&candidate).is_some() || targets.contains_key(&candidate) {
                candidate = format!("{base}-{suffix}");
                suffix += 1;
            }
            candidate
        }
    };
    if let Some(window) = app.get_webview_window(&label) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        return Ok(());
    }
    let title = agent_window_title(app, org_id, agent_id);
    app.state::<DesktopState>()
        .window_targets
        .lock()
        .unwrap()
        .insert(
            label.clone(),
            AgentTarget {
                org_id: org_id.to_string(),
                agent_id: agent_id.to_string(),
            },
        );
    let cascade_from = app
        .webview_windows()
        .values()
        .filter(|window| window.label().starts_with(ASSISTANT_WINDOW_PREFIX))
        .find_map(|window| window.outer_position().ok());
    let mut builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("index.html".into()))
        .title(title)
        .inner_size(420.0, 680.0)
        .min_inner_size(320.0, 380.0)
        .resizable(true)
        .visible(true)
        .center();
    #[cfg(target_os = "macos")]
    {
        builder = builder
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            .hidden_title(true)
            .traffic_light_position(tauri::LogicalPosition::new(14.0, 20.25));
    }
    #[cfg(target_os = "windows")]
    {
        builder = builder.decorations(false);
    }
    let built = builder.build();
    match built {
        Ok(window) => {
            if let Some(position) = cascade_from {
                let _ = window.set_position(tauri::PhysicalPosition::new(
                    position.x + 48,
                    position.y + 48,
                ));
            }
            let _ = window.set_focus();
            Ok(())
        }
        Err(error) => {
            app.state::<DesktopState>()
                .window_targets
                .lock()
                .unwrap()
                .remove(&label);
            Err(error.to_string())
        }
    }
}

#[tauri::command]
fn set_agent_menu(app: AppHandle, payload: AgentMenuPayload) -> Result<(), String> {
    {
        let state = app.state::<DesktopState>();
        *state.orgs.lock().unwrap() = payload.orgs;
    }
    refresh_tray_menu(&app)
}

#[tauri::command]
fn open_agent_window(app: AppHandle, org_id: String, agent_id: String) -> Result<(), String> {
    open_agent_window_inner(&app, &org_id, &agent_id)
}

#[tauri::command]
fn assistant_window_target(app: AppHandle, window: tauri::WebviewWindow) -> Option<AgentTarget> {
    app.state::<DesktopState>()
        .window_targets
        .lock()
        .unwrap()
        .get(window.label())
        .cloned()
}

#[tauri::command]
fn set_assistant_window_target(
    app: AppHandle,
    window: tauri::WebviewWindow,
    org_id: String,
    agent_id: String,
) -> Result<(), String> {
    app.state::<DesktopState>()
        .window_targets
        .lock()
        .unwrap()
        .insert(
            window.label().to_string(),
            AgentTarget {
                org_id: org_id.clone(),
                agent_id: agent_id.clone(),
            },
        );
    let title = agent_window_title(&app, &org_id, &agent_id);
    window.set_title(&title).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_agent_menu_directory(app: AppHandle) -> AgentMenuPayload {
    AgentMenuPayload {
        orgs: app.state::<DesktopState>().orgs.lock().unwrap().clone(),
    }
}

#[tauri::command]
fn focus_main_window(app: AppHandle) {
    show_main(&app);
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenAgentInMainPayload {
    org_id: String,
    agent_id: String,
    thread_id: Option<String>,
}

#[tauri::command]
fn open_agent_in_main(
    app: AppHandle,
    org_id: String,
    agent_id: String,
    thread_id: Option<String>,
) -> Result<(), String> {
    show_main(&app);
    app.emit_to(
        "main",
        "harnesys://open-agent-in-main",
        OpenAgentInMainPayload {
            org_id,
            agent_id,
            thread_id,
        },
    )
    .map_err(|e| e.to_string())
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let (menu, targets) = compose_tray_menu(app)?;
    {
        let state = app.state::<DesktopState>();
        *state.menu_targets.lock().unwrap() = targets;
    }
    let theme = app.get_webview_window("main").and_then(|w| w.theme().ok());
    let builder = TrayIconBuilder::with_id("main")
        .icon(tray_icon(theme))
        .tooltip("Harnesys")
        .menu(&menu)
        .show_menu_on_left_click(false);
    #[cfg(target_os = "macos")]
    let builder = builder.icon_as_template(true);

    builder
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main(app),
            "devtools" => toggle_devtools(app),
            "quit" => app.exit(0),
            id => {
                let target = {
                    let state = app.state::<DesktopState>();
                    let targets = state.menu_targets.lock().unwrap();
                    targets.get(id).cloned()
                };
                if let Some(target) = target {
                    if let Err(error) =
                        open_agent_window_inner(app, &target.org_id, &target.agent_id)
                    {
                        eprintln!("open agent window: {error}");
                    }
                }
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--minimized"]),
        ))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            stop_host,
            pasteboard_paths,
            set_agent_menu,
            get_agent_menu_directory,
            open_agent_window,
            assistant_window_target,
            set_assistant_window_target,
            focus_main_window,
            open_agent_in_main,
            desktop_diagnostics,
        ])
        .on_window_event(|window, event| match event {
            WindowEvent::Resized(size) => {
                if window.label() == "main" {
                    let size = logical_size_from_physical(
                        *size,
                        window.scale_factor().unwrap_or(0.0),
                        window.is_minimized().unwrap_or(false),
                        window.is_maximized().unwrap_or(false),
                        window.is_fullscreen().unwrap_or(false),
                    );
                    record_main_window_size(window.app_handle(), size);
                }
            }
            WindowEvent::CloseRequested { api, .. } => {
                if window.label() == "main" {
                    api.prevent_close();
                    let app = window.app_handle();
                    record_main_window_size(app, native_window_size(window));
                    let _ = window.hide();
                }
            }
            WindowEvent::Destroyed => {
                if window.label().starts_with(ASSISTANT_WINDOW_PREFIX) {
                    let app = window.app_handle();
                    let state = app.state::<DesktopState>();
                    state.window_targets.lock().unwrap().remove(window.label());
                }
            }
            WindowEvent::ThemeChanged(theme) => {
                if let Some(tray) = window.app_handle().tray_by_id("main") {
                    let _ = tray.set_icon(Some(tray_icon(Some(theme.clone()))));
                }
            }
            _ => {}
        })
        .setup(|app| {
            let handle = app.handle().clone();
            let start_minimized = std::env::args().any(|arg| arg == "--minimized");
            app.manage(HostProcess(Mutex::new(None)));
            app.manage(DesktopState::default());
            #[cfg(target_os = "windows")]
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_decorations(false);
            }
            init_window_state(&handle);
            build_tray(&handle)?;

            if !start_minimized {
                // WebKit's inspector stalls the first paint while it blackboxes
                // thousands of Vite dev modules, so keep auto-open opt-in.
                #[cfg(debug_assertions)]
                {
                    let open_devtools = std::env::var("HARNESYS_DEVTOOLS")
                        .map(|value| matches!(value.trim(), "1" | "true" | "yes"))
                        .unwrap_or(false);
                    if open_devtools {
                        if let Some(window) = app.get_webview_window("main") {
                            window.open_devtools();
                        }
                    }
                }

                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.request_user_attention(Some(UserAttentionType::Critical));
                }
            }
            if let Err(e) = spawn_host(&handle) {
                if let Some(path) = sidecar_log_path(&handle) {
                    let message = format!("--- failed to start harnesys-host sidecar: {e} ---");
                    if path.exists() {
                        append_sidecar_log(&path, &message);
                    } else {
                        reset_sidecar_log(&path, &message);
                    }
                }
                eprintln!("host sidecar: {e}");
            }
            if !start_minimized {
                std::thread::spawn(move || {
                    wait_host(10_000);
                    let h = handle.clone();
                    let _ = handle.run_on_main_thread(move || show_main(&h));
                });
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| match event {
            // macOS dock icon click while the window is hidden.
            #[cfg(target_os = "macos")]
            RunEvent::Reopen { .. } => show_main(app),
            RunEvent::Exit => {
                flush_main_window_size(app);
                if let Some(child) = app.state::<HostProcess>().0.lock().unwrap().take() {
                    let _ = child.kill();
                }
            }
            _ => {}
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_state_dir(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!(
            "harnesys-window-state-{name}-{}-{nanos}",
            std::process::id()
        ))
    }

    #[test]
    fn read_log_tail_returns_the_last_bytes() {
        let dir = temp_state_dir("log-tail");
        let path = dir.join(SIDECAR_LOG_FILE);
        reset_sidecar_log(&path, "first");
        append_sidecar_log(&path, "middle\nlast");
        let tail = read_log_tail(&path).expect("tail");
        assert!(tail.contains("last"));
        assert!(tail.contains("middle"));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn sanitize_rejects_invalid_sizes_and_clamps_to_minimum() {
        assert!(sanitize_window_size(WindowSize {
            width: f64::NAN,
            height: 800.0,
        })
        .is_none());
        assert!(sanitize_window_size(WindowSize {
            width: 1280.0,
            height: f64::INFINITY,
        })
        .is_none());
        assert!(sanitize_window_size(WindowSize {
            width: 0.0,
            height: 800.0,
        })
        .is_none());
        assert!(sanitize_window_size(WindowSize {
            width: 1280.0,
            height: -1.0,
        })
        .is_none());
        assert_eq!(
            sanitize_window_size(WindowSize {
                width: 100.0,
                height: 100.0,
            }),
            Some(WindowSize {
                width: MIN_WINDOW_WIDTH,
                height: MIN_WINDOW_HEIGHT,
            })
        );
    }

    #[test]
    fn clamp_fits_saved_size_into_monitor_bounds() {
        let size = WindowSize {
            width: 2600.0,
            height: 1600.0,
        };
        assert_eq!(
            clamp_window_size_to_bounds(size, Some(1440.0), Some(900.0)),
            WindowSize {
                width: 1440.0,
                height: 900.0,
            }
        );
        assert_eq!(clamp_window_size_to_bounds(size, None, None), size);
        assert_eq!(
            clamp_window_size_to_bounds(size, Some(200.0), Some(100.0)),
            WindowSize {
                width: MIN_WINDOW_WIDTH,
                height: MIN_WINDOW_HEIGHT,
            }
        );
    }

    #[test]
    fn logical_size_ignores_transient_window_states() {
        let physical = PhysicalSize::new(2560, 1600);
        assert_eq!(
            logical_size_from_physical(physical, 2.0, false, false, false),
            Some(WindowSize {
                width: 1280.0,
                height: 800.0,
            })
        );
        assert!(logical_size_from_physical(physical, 2.0, true, false, false).is_none());
        assert!(logical_size_from_physical(physical, 2.0, false, true, false).is_none());
        assert!(logical_size_from_physical(physical, 2.0, false, false, true).is_none());
        assert!(logical_size_from_physical(physical, 0.0, false, false, false).is_none());
        assert!(
            logical_size_from_physical(PhysicalSize::new(0, 0), 2.0, false, false, false).is_none()
        );
    }

    #[test]
    fn state_file_roundtrip_and_invalid_content_fallback() {
        let dir = temp_state_dir("roundtrip");
        let path = dir.join(MAIN_WINDOW_STATE_FILE);
        let size = WindowSize {
            width: 1512.0,
            height: 944.0,
        };
        write_window_size(&path, size).unwrap();
        assert_eq!(read_window_size(&path), Some(size));

        fs::write(&path, b"{not json").unwrap();
        assert_eq!(read_window_size(&path), None);

        fs::write(&path, br#"{"width":0,"height":800}"#).unwrap();
        assert_eq!(read_window_size(&path), None);

        let _ = fs::remove_dir_all(&dir);
    }
}
