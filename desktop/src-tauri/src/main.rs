//! aidnd desktop shell (Tauri v2).
//!
//! One-process architecture: the app boots a Node SEA sidecar
//! (`aidnd-server`, see scripts/build-sidecar.mjs) which serves both the
//! built frontend and the API on 127.0.0.1, then points the webview at it so
//! the client can use same-origin relative `/api/...` URLs.
//!
//! Startup sequence (see `setup`):
//!   1. seed ~/Library/Application Support/ai.aidnd.desktop/data on first run
//!   2. pick a free port in 8787..=8799
//!   3. spawn the sidecar with PORT / AIDND_DATA_DIR / AIDND_WEB_PARENT
//!   4. poll GET /api/health until 200 (max 20s)
//!   5. navigate the main window to http://127.0.0.1:<port>
//!   6. kill the sidecar when the app exits
//!
//! The menu bar also opens the world builder as a dedicated second window
//! ("World → Open World Builder", ⌘E) pointed at /editor.html on the
//! same sidecar.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{Manager, RunEvent};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

/// Keeps the sidecar child alive for the app's lifetime.
struct Sidecar(Mutex<Option<CommandChild>>);

/// The port the sidecar is serving, once known — the editor window needs it.
struct ServerPort(Mutex<Option<u16>>);

const PORT_RANGE: std::ops::RangeInclusive<u16> = 8787..=8799;

/// Bind-probe the port range; the probe listener is dropped immediately so
/// the sidecar can take the port.
fn find_free_port() -> Option<u16> {
    PORT_RANGE
        .clone()
        .find(|&port| TcpListener::bind(("127.0.0.1", port)).is_ok())
}

/// Recursively copy `src` into `dst`, skipping the named top-level dirs.
fn copy_dir_excluding(src: &Path, dst: &Path, skip: &[&str]) -> std::io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let name = entry.file_name();
        let name_str = name.to_string_lossy().into_owned();
        let is_dir = entry.file_type()?.is_dir();
        if is_dir && skip.contains(&name_str.as_str()) {
            continue;
        }
        let to = dst.join(&name);
        if is_dir {
            copy_dir_excluding(&entry.path(), &to, skip)?;
        } else {
            fs::copy(entry.path(), &to)?;
        }
    }
    Ok(())
}

/// Where to copy the first-run world seed from. Order:
///   1. AIDND_SEED_DATA_DIR (explicit override)
///   2. `web`-adjacent resources shipped in the bundle (Resources/seed-data)
///   3. the dev checkout's data/ (compile-time path — dev machines only)
fn seed_sources(app: &tauri::AppHandle) -> Vec<PathBuf> {
    let mut sources = Vec::new();
    if let Ok(dir) = std::env::var("AIDND_SEED_DATA_DIR") {
        sources.push(PathBuf::from(dir));
    }
    if let Ok(res) = app.path().resource_dir() {
        sources.push(res.join("seed-data"));
    }
    sources.push(PathBuf::from(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../data"
    )));
    sources
}

/// Directory containing `dist/web` for the sidecar to serve. Order:
///   1. AIDND_WEB_PARENT (explicit override)
///   2. Resources/web (staged by scripts/build-server.mjs, shipped in bundle)
///   3. the dev checkout root (compile-time path — dev machines only)
fn web_parents(app: &tauri::AppHandle) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Ok(dir) = std::env::var("AIDND_WEB_PARENT") {
        dirs.push(PathBuf::from(dir));
    }
    if let Ok(res) = app.path().resource_dir() {
        dirs.push(res.join("web"));
    }
    dirs.push(PathBuf::from(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../.."
    )));
    dirs
}

/// True when GET http://127.0.0.1:<port>/api/health answers 200.
fn health_ok(port: u16) -> bool {
    let addr = std::net::SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(500)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(1_000)));
    let req = format!(
        "GET /api/health HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"
    );
    if stream.write_all(req.as_bytes()).is_err() {
        return false;
    }
    let mut buf = [0u8; 1024];
    match stream.read(&mut buf) {
        Ok(n) if n >= 12 => {
            let head = &buf[..12];
            head.starts_with(b"HTTP/1.") && head[9..12] == *b"200"
        }
        _ => false,
    }
}

/// Menu bar: standard macOS menus plus "World → Open World Builder" (⌘E),
/// which opens the dedicated editor window at /editor.html.
fn build_menu(app: &tauri::App) -> tauri::Result<Menu<tauri::Wry>> {
    // First submenu becomes the application menu on macOS.
    let about = PredefinedMenuItem::about(app, Some("About aidnd"), None)?;
    let services = PredefinedMenuItem::services(app, None)?;
    let hide = PredefinedMenuItem::hide(app, None)?;
    let hide_others = PredefinedMenuItem::hide_others(app, None)?;
    let show_all = PredefinedMenuItem::show_all(app, None)?;
    let quit = PredefinedMenuItem::quit(app, None)?;
    let app_menu = Submenu::with_items(
        app,
        "aidnd",
        true,
        &[
            &about,
            &services,
            &PredefinedMenuItem::separator(app)?,
            &hide,
            &hide_others,
            &show_all,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;

    let open_editor =
        MenuItem::with_id(app, "open-editor", "Open World Builder", true, Some("CmdOrCtrl+E"))?;
    let world_menu = Submenu::with_items(app, "World", true, &[&open_editor])?;

    // Standard Edit menu — keeps copy/paste working inside the webviews.
    let undo = PredefinedMenuItem::undo(app, None)?;
    let redo = PredefinedMenuItem::redo(app, None)?;
    let cut = PredefinedMenuItem::cut(app, None)?;
    let copy = PredefinedMenuItem::copy(app, None)?;
    let paste = PredefinedMenuItem::paste(app, None)?;
    let select_all = PredefinedMenuItem::select_all(app, None)?;
    let edit_menu = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &undo,
            &redo,
            &PredefinedMenuItem::separator(app)?,
            &cut,
            &copy,
            &paste,
            &PredefinedMenuItem::separator(app)?,
            &select_all,
        ],
    )?;

    let minimize = PredefinedMenuItem::minimize(app, None)?;
    let zoom = PredefinedMenuItem::maximize(app, None)?;
    let close_window = PredefinedMenuItem::close_window(app, None)?;
    let window_menu = Submenu::with_items(
        app,
        "Window",
        true,
        &[
            &minimize,
            &zoom,
            &PredefinedMenuItem::separator(app)?,
            &close_window,
        ],
    )?;

    Menu::with_items(app, &[&app_menu, &world_menu, &edit_menu, &window_menu])
}

/// Focus the existing editor window, or open it at /editor.html on the
/// sidecar origin.
fn open_editor_window(app: &tauri::AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    if let Some(win) = app.get_webview_window("editor") {
        let _ = win.unminimize();
        let _ = win.set_focus();
        return Ok(());
    }
    let port = *app.state::<ServerPort>().0.lock().unwrap();
    let port = port.ok_or("sidecar port is not ready yet")?;
    let url = format!("http://127.0.0.1:{port}/editor.html");
    tauri::WebviewWindowBuilder::new(app, "editor", tauri::WebviewUrl::External(url.parse()?))
        .title("aidnd — World Builder")
        .inner_size(1280.0, 860.0)
        .min_inner_size(960.0, 600.0)
        .build()?;
    Ok(())
}

fn setup(app: &tauri::AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    // 1. First-run data seeding -------------------------------------------
    let app_data = app.path().app_data_dir()?;
    let data_dir = app_data.join("data");
    if !data_dir.join("maps").exists() {
        fs::create_dir_all(&data_dir)?;
        match seed_sources(app)
            .into_iter()
            .find(|src| src.join("maps").exists())
        {
            Some(seed) => {
                copy_dir_excluding(&seed, &data_dir, &["saves", "users"])?;
                eprintln!("[aidnd] seeded {} from {}", data_dir.display(), seed.display());
            }
            None => eprintln!(
                "[aidnd] no seed source found — starting with an empty data dir at {}",
                data_dir.display()
            ),
        }
    }
    // Always make sure player-state dirs exist (they stay empty on first run).
    fs::create_dir_all(data_dir.join("saves"))?;
    fs::create_dir_all(data_dir.join("users"))?;

    // 2. Free port ---------------------------------------------------------
    let port = find_free_port().ok_or("no free port available in 8787..=8799")?;
    *app.state::<ServerPort>().0.lock().unwrap() = Some(port);

    // 3. Spawn the sidecar --------------------------------------------------
    let web_parent = web_parents(app)
        .into_iter()
        .find(|dir| dir.join("dist/web").exists());
    let mut command = app.shell().sidecar("aidnd-server")?;
    command = command
        .env("PORT", port.to_string())
        .env("NODE_ENV", "production")
        .env("AIDND_DATA_DIR", data_dir.to_string_lossy().to_string());
    if let Some(parent) = &web_parent {
        command = command.env("AIDND_WEB_PARENT", parent.to_string_lossy().to_string());
    } else {
        eprintln!("[aidnd] warning: no directory containing dist/web found");
    }

    // The sidecar also watches this pid (AIDND_PARENT_PID watchdog) so it
    // cannot outlive the app even on an unclean shutdown.
    command = command.env("AIDND_PARENT_PID", std::process::id().to_string());

    let (mut rx, child) = command.spawn()?;
    // Drain child output so its pipes never fill up; log to our stderr.
    tauri::async_runtime::spawn(async move {
        while let Some(event) = rx.recv().await {
            match event {
                CommandEvent::Stdout(line) => {
                    println!("[sidecar] {}", String::from_utf8_lossy(&line));
                }
                CommandEvent::Stderr(line) => {
                    eprintln!("[sidecar] {}", String::from_utf8_lossy(&line));
                }
                CommandEvent::Terminated(status) => {
                    eprintln!("[sidecar] terminated: {status:?}");
                    break;
                }
                CommandEvent::Error(err) => eprintln!("[sidecar] error: {err}"),
                _ => {}
            }
        }
    });
    app.state::<Sidecar>().0.lock().unwrap().replace(child);

    // 4. Wait for health ----------------------------------------------------
    // ?game=1 boots the client straight into game mode (resume current session).
    let url = format!("http://127.0.0.1:{port}/?game=1");
    let deadline = Instant::now() + Duration::from_secs(20);
    let mut healthy = false;
    while Instant::now() < deadline {
        if health_ok(port) {
            healthy = true;
            break;
        }
        std::thread::sleep(Duration::from_millis(250));
    }

    // 5. Point the webview at the sidecar origin ----------------------------
    if healthy {
        eprintln!("[aidnd] sidecar healthy at {url}");
        if let Some(window) = app.get_webview_window("main") {
            let js = format!(
                "window.location.replace({});",
                serde_json::to_string(&url).map_err(|e| e.to_string())?
            );
            if let Err(err) = window.eval(&js) {
                eprintln!("[aidnd] failed to navigate main window: {err}");
            }
        }
    } else {
        eprintln!(
            "[aidnd] sidecar on port {port} did not answer /api/health within 20s; \
             leaving the window on the bundled frontend"
        );
    }

    Ok(())
}

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .manage(Sidecar(Mutex::new(None)))
        .manage(ServerPort(Mutex::new(None)))
        .setup(|app| {
            app.handle().set_menu(build_menu(app)?)?;
            setup(app.handle())
        })
        .on_menu_event(|app, event| {
            if event.id().0 == "open-editor" {
                if let Err(err) = open_editor_window(app) {
                    eprintln!("[aidnd] failed to open the world builder: {err}");
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while running tauri application");

    let handle = app.handle().clone();
    app.run(move |_app_handle, event| {
        // Take the sidecar down with the app — on the graceful paths
        // (window close -> ExitRequested, then Exit).
        match event {
            RunEvent::ExitRequested { .. } | RunEvent::Exit => {
                if let Some(child) = handle.state::<Sidecar>().0.lock().unwrap().take() {
                    let _ = child.kill();
                    eprintln!("[aidnd] sidecar killed");
                }
            }
            _ => {}
        }
    });
}
