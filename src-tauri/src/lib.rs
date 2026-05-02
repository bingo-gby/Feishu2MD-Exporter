use chrono::Local;
use export_pipeline::{
    is_effectively_empty, move_dir_contents, process_markdown_output, unique_output_dir,
    PostProcessOptions,
};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use tauri::{Emitter, Manager};

mod export_pipeline;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopConfig {
    pub need_access_code: bool,
    pub has_app_credentials: bool,
    pub default_save_path: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportRequest {
    pub url: String,
    pub app_id: String,
    pub app_secret: String,
    pub insert_first_heading: bool,
    pub rename_to_heading: bool,
    pub image_folder: String,
    pub default_save_path: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub output_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopExportLog {
    pub task_id: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopExportComplete {
    pub task_id: String,
    pub output_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopExportError {
    pub task_id: String,
    pub error: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct StoredDesktopSettings {
    default_save_path: Option<String>,
}


#[tauri::command]
fn get_desktop_config(app: tauri::AppHandle) -> Result<DesktopConfig, String> {
    let fallback = default_download_dir(&app)?;
    let stored = read_settings(&app).unwrap_or_default();
    let default_save_path = stored
        .default_save_path
        .filter(|path| !path.trim().is_empty())
        .unwrap_or(fallback);

    Ok(DesktopConfig {
        need_access_code: false,
        has_app_credentials: false,
        default_save_path,
    })
}

#[tauri::command]
fn set_default_save_path(app: tauri::AppHandle, path: String) -> Result<(), String> {
    if path.trim().is_empty() {
        return Err("Default save path cannot be empty.".to_string());
    }

    let settings = StoredDesktopSettings {
        default_save_path: Some(path),
    };
    write_settings(&app, &settings)
}

#[derive(Debug, Clone, PartialEq)]
enum UrlMode {
    Folder,    // /folder/ — batch download
    Wiki,      // /wiki/settings/ — full wiki export
    WikiPage,  // /wiki/<token> (not settings) — user mistake
    Single,    // anything else — single document
}

fn classify_url(url: &str) -> UrlMode {
    if url.contains("/folder/") {
        return UrlMode::Folder;
    }
    if url.contains("/wiki/settings") || url.contains("/wiki/space") {
        return UrlMode::Wiki;
    }
    if url.contains("/wiki/") {
        return UrlMode::WikiPage;
    }
    UrlMode::Single
}

#[tauri::command]
fn start_desktop_export(
    app: tauri::AppHandle,
    task_id: String,
    request: ExportRequest,
) -> Result<(), String> {


    // Validate eagerly so the user gets immediate feedback for obvious errors
    if request.url.trim().is_empty() {
        return Err("URL is required.".to_string());
    }
    if request.app_id.trim().is_empty() || request.app_secret.trim().is_empty() {
        return Err("Feishu App ID and App Secret are required for desktop export.".to_string());
    }
    // Validate URL mode before spawning the background thread
    let url_mode = classify_url(&request.url);
    if url_mode == UrlMode::WikiPage {
        return Err(
            "知识库导出需要使用知识库分享链接，而非其中的单篇文章链接。\n请在飞书打开知识库 → 点击左下角 \"分享知识库\" → 开启\"将知识库发布到互联网\" → 复制链接（格式为 /wiki/space/XXXXXXXX）。".to_string()
        );
    }

    // Prepare paths eagerly (fast, no I/O) so we can return Ok(()) immediately.
    let staging_root = app
        .path()
        .app_cache_dir()
        .map_err(|error| error.to_string())?
        .join("exports")
        .join(&task_id);
    let out_dir = staging_root.join("out");
    fs::create_dir_all(&out_dir).map_err(|error| error.to_string())?;

    let save_root = resolve_save_root(&app, request.default_save_path.as_deref())?;
    let timestamp = Local::now().format("%Y-%m-%d %H-%M-%S").to_string();
    let final_dir = unique_output_dir(&save_root, &timestamp);

    // Spawn export in a background OS thread so the invoke returns immediately.
    // The UI stays responsive regardless of how long the export takes.
    let app_bg = app.clone();
    let task_id_bg = task_id.clone();
    thread::spawn(move || {
        let result = run_export_pipeline(
            &app_bg,
            &task_id_bg,
            &request,
            url_mode,
            &staging_root,
            &out_dir,
            &final_dir,
        );

        // Always clean up the staging directory
        if let Err(error) = fs::remove_dir_all(&staging_root) {
            eprintln!("Failed to cleanup staging directory: {error}");
        }

        match result {
            Ok(output_path) => {
                let _ = app_bg.emit(
                    "desktop-export-complete",
                    DesktopExportComplete { task_id: task_id_bg, output_path },
                );
            }
            Err(error) => {

                let _ = app_bg.emit(
                    "desktop-export-error",
                    DesktopExportError { task_id: task_id_bg, error },
                );
            }
        }
    });

    // Return immediately — the frontend listens for desktop-export-complete / desktop-export-error
    Ok(())
}

/// The actual long-running export work, called from a background thread.
fn run_export_pipeline(
    app: &tauri::AppHandle,
    task_id: &str,
    request: &ExportRequest,
    url_mode: UrlMode,
    staging_root: &Path,
    out_dir: &Path,
    final_dir: &Path,
) -> Result<String, String> {
    let feishu2md_path = resolve_feishu2md_binary(app)?;
    ensure_executable(&feishu2md_path)?;


    emit_log(app, task_id, "Configuring feishu2md...")?;
    run_command_streaming(
        app,
        task_id,
        "config",
        Command::new(&feishu2md_path)
            .arg("config")
            .arg("--appId")
            .arg(&request.app_id)
            .arg("--appSecret")
            .arg(&request.app_secret)
            .env("HOME", staging_root)
            .env("XDG_CONFIG_HOME", staging_root),
    )?;

    emit_log(app, task_id, "Starting download from Feishu...")?;
    let mut download_command = Command::new(&feishu2md_path);
    download_command
        .arg("dl")
        .arg("-o")
        .arg(out_dir)
        // feishu2md --wiki ignores -o and writes files relative to CWD.
        // Set CWD = out_dir so both single-doc and wiki modes land in the right place.
        .current_dir(out_dir)
        .env("HOME", staging_root)
        .env("XDG_CONFIG_HOME", staging_root);
    match url_mode {
        UrlMode::Folder => { download_command.arg("--batch"); }
        UrlMode::Wiki => { download_command.arg("--wiki"); }
        _ => {}
    }

    let mut final_url = request.url.clone();
    if final_url.contains("/wiki/space/") {
        final_url = final_url.replace("/wiki/space/", "/wiki/settings/");
    }
    download_command.arg(&final_url);
    run_command_streaming(app, task_id, "download", &mut download_command)?;

    emit_log(app, task_id, "Processing markdown files...")?;
    process_markdown_output(
        out_dir,
        &PostProcessOptions {
            insert_first_heading: request.insert_first_heading,
            rename_to_heading: request.rename_to_heading,
            image_folder: normalized_image_folder(&request.image_folder),
        },
    )?;

    if is_effectively_empty(out_dir)? {
        return Err("No files were downloaded. Please check the URL and permissions.".to_string());
    }

    emit_log(app, task_id, "Moving files to the save folder...")?;
    move_dir_contents(out_dir, final_dir)?;

    let output_path = final_dir.to_string_lossy().into_owned();
    emit_log(app, task_id, format!("Export complete: {output_path}"))?;
    Ok(output_path)
}


fn emit_log(app: &tauri::AppHandle, task_id: &str, message: impl Into<String>) -> Result<(), String> {
    app.emit(
        "desktop-export-log",
        DesktopExportLog {
            task_id: task_id.to_string(),
            message: message.into(),
        },
    )
    .map_err(|error| error.to_string())
}

fn settings_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let config_dir = app.path().app_config_dir().map_err(|error| error.to_string())?;
    Ok(config_dir.join("desktop-settings.json"))
}

fn read_settings(app: &tauri::AppHandle) -> Result<StoredDesktopSettings, String> {
    let path = settings_path(app)?;
    if !path.exists() {
        return Ok(StoredDesktopSettings::default());
    }

    let contents = fs::read_to_string(path).map_err(|error| error.to_string())?;
    serde_json::from_str(&contents).map_err(|error| error.to_string())
}

fn write_settings(app: &tauri::AppHandle, settings: &StoredDesktopSettings) -> Result<(), String> {
    let path = settings_path(app)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }

    let contents = serde_json::to_string_pretty(settings).map_err(|error| error.to_string())?;
    fs::write(path, contents).map_err(|error| error.to_string())
}

fn default_download_dir(app: &tauri::AppHandle) -> Result<String, String> {
    if let Ok(path) = app.path().download_dir() {
        return Ok(path.to_string_lossy().into_owned());
    }

    dirs::download_dir()
        .or_else(dirs::home_dir)
        .map(|path| path.to_string_lossy().into_owned())
        .ok_or_else(|| "Could not determine a default save path.".to_string())
}

fn resolve_save_root(app: &tauri::AppHandle, requested_path: Option<&str>) -> Result<PathBuf, String> {
    if let Some(path) = requested_path {
        if !path.trim().is_empty() {
            let path = PathBuf::from(path);
            fs::create_dir_all(&path).map_err(|error| error.to_string())?;
            return Ok(path);
        }
    }

    let config = get_desktop_config(app.clone())?;
    let path = PathBuf::from(config.default_save_path);
    fs::create_dir_all(&path).map_err(|error| error.to_string())?;
    Ok(path)
}

fn normalized_image_folder(image_folder: &str) -> String {
    let sanitized: String = image_folder
        .chars()
        .filter(|ch| !matches!(ch, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') && !ch.is_control())
        .collect();
    if sanitized.trim().is_empty() {
        "static".to_string()
    } else {
        sanitized
    }
}

fn run_command_streaming(
    app: &tauri::AppHandle,
    task_id: &str,
    _debug_label: &str,
    command: &mut Command,
) -> Result<(), String> {
    let mut child = command
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| {

            error.to_string()
        })?;

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let mut handles = Vec::new();

    if let Some(stdout) = stdout {
        let app = app.clone();
        let task_id = task_id.to_string();
        handles.push(thread::spawn(move || stream_lines(&app, &task_id, stdout)));
    }

    if let Some(stderr) = stderr {
        let app = app.clone();
        let task_id = task_id.to_string();
        handles.push(thread::spawn(move || stream_lines(&app, &task_id, stderr)));
    }

    let status = child.wait().map_err(|error| error.to_string())?;
    for handle in handles {
        handle
            .join()
            .map_err(|_| "Failed to join command output thread.".to_string())??;
    }



    if status.success() {
        Ok(())
    } else {
        Err(format!(
            "feishu2md exited with code {}",
            status
                .code()
                .map(|code| code.to_string())
                .unwrap_or_else(|| "unknown".to_string())
        ))
    }
}

fn stream_lines<R: std::io::Read>(
    app: &tauri::AppHandle,
    task_id: &str,
    reader: R,
) -> Result<(), String> {
    let reader = BufReader::new(reader);
    for line in reader.lines() {
        let line = line.map_err(|error| error.to_string())?;
        let stripped = strip_ansi(&line);
        if !stripped.trim().is_empty() {
            emit_log(app, task_id, stripped)?;
        }
    }
    Ok(())
}

fn strip_ansi(input: &str) -> String {
    RegexStripper::strip(input)
}

struct RegexStripper;

impl RegexStripper {
    fn strip(input: &str) -> String {
        let mut output = String::with_capacity(input.len());
        let mut chars = input.chars().peekable();
        while let Some(ch) = chars.next() {
            if ch == '\u{1b}' && chars.peek() == Some(&'[') {
                chars.next();
                for next in chars.by_ref() {
                    if next.is_ascii_alphabetic() {
                        break;
                    }
                }
            } else {
                output.push(ch);
            }
        }
        output
    }
}

fn resolve_feishu2md_binary(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    if let Ok(path) = std::env::var("FEISHU2MD_PATH") {
        let path = PathBuf::from(path);
        if path.exists() {
            return Ok(path);
        }
    }

    let binary_name = if cfg!(windows) { "feishu2md.exe" } else { "feishu2md" };
    let mut candidates = Vec::new();

    if let Ok(resource_dir) = app.path().resource_dir() {
        candidates.push(resource_dir.join(binary_name));
        // `bundle.resources` entries like `resources/feishu2md` are placed under
        // `Contents/Resources/resources/` on macOS, not directly in `resource_dir()`.
        candidates.push(resource_dir.join("resources").join(binary_name));
    }
    if let Ok(current_exe) = std::env::current_exe() {
        if let Some(parent) = current_exe.parent() {
            candidates.push(parent.join(binary_name));
        }
    }
    if let Ok(current_dir) = std::env::current_dir() {
        candidates.push(current_dir.join(binary_name));
    }
    if let Some(path_binary) = find_binary_on_path(binary_name) {
        candidates.push(path_binary);
    }

    candidates
        .into_iter()
        .find(|path| path.exists())
        .ok_or_else(|| "Could not find feishu2md. Install it on PATH or set FEISHU2MD_PATH.".to_string())
}

fn find_binary_on_path(binary_name: &str) -> Option<PathBuf> {
    let path_var = std::env::var_os("PATH")?;
    std::env::split_paths(&path_var)
        .map(|path| path.join(binary_name))
        .find(|candidate| candidate.exists())
}

fn ensure_executable(path: &Path) -> Result<(), String> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if path.exists() {
            let mut permissions = fs::metadata(path)
                .map_err(|error| error.to_string())?
                .permissions();
            permissions.set_mode(0o755);
            fs::set_permissions(path, permissions).map_err(|error| error.to_string())?;
        }
    }
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            get_desktop_config,
            set_default_save_path,
            start_desktop_export
        ])
        .run(tauri::generate_context!())
        .expect("error while running Tauri application");
}
