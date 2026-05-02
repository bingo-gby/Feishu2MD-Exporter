use regex::Regex;
use std::collections::HashMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use walkdir::WalkDir;

#[derive(Debug, Clone)]
pub struct PostProcessOptions {
    pub insert_first_heading: bool,
    pub rename_to_heading: bool,
    pub image_folder: String,
}

pub fn sanitize_filename(input: &str) -> String {
    input
        .chars()
        .map(|ch| match ch {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            ch if ch.is_control() => '_',
            ch => ch,
        })
        .collect()
}

pub fn unique_output_dir(save_root: &Path, timestamp: &str) -> PathBuf {
    let base_name = format!("Feishu Export - {timestamp}");
    let mut candidate = save_root.join(&base_name);
    let mut counter = 1;
    while candidate.exists() {
        candidate = save_root.join(format!("{base_name} ({counter})"));
        counter += 1;
    }
    candidate
}

pub fn process_markdown_output(out_dir: &Path, options: &PostProcessOptions) -> Result<(), String> {
    let detected_static_name = detect_static_folder(out_dir);
    let mut old_filename_to_new_filename = HashMap::new();
    let mut file_mappings = HashMap::new();

    if options.rename_to_heading {
        collect_file_mappings(out_dir, &mut file_mappings, &mut old_filename_to_new_filename)?;
    }

    process_markdown_files(
        out_dir,
        out_dir,
        &detected_static_name,
        options,
        &file_mappings,
        &old_filename_to_new_filename,
    )?;

    if options.image_folder != detected_static_name {
        cleanup_old_static_dirs(out_dir, &detected_static_name)?;
    }

    Ok(())
}

pub fn is_effectively_empty(dir: &Path) -> Result<bool, String> {
    for entry in fs::read_dir(dir).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        let path = entry.path();
        if path.is_dir() {
            if !is_effectively_empty(&path)? {
                return Ok(false);
            }
        } else {
            return Ok(false);
        }
    }
    Ok(true)
}

pub fn move_dir_contents(source: &Path, destination: &Path) -> Result<(), String> {
    if destination.exists() {
        return Err(format!("Destination already exists: {}", destination.display()));
    }

    if let Some(parent) = destination.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }

    match fs::rename(source, destination) {
        Ok(()) => Ok(()),
        Err(_) => {
            copy_dir_recursive(source, destination).map_err(|error| error.to_string())?;
            fs::remove_dir_all(source).map_err(|error| error.to_string())
        }
    }
}

fn detect_static_folder(out_dir: &Path) -> String {
    for name in ["static", "resources", "assets", "images", "图片"] {
        if out_dir.join(name).exists() {
            return name.to_string();
        }
    }
    "static".to_string()
}

fn contains_markdown_files(dir: &Path) -> bool {
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                if contains_markdown_files(&path) {
                    return true;
                }
            } else if path.extension().and_then(|e| e.to_str()) == Some("md") {
                return true;
            }
        }
    }
    false
}

fn cleanup_old_static_dirs(dir: &Path, detected_static_name: &str) -> Result<(), String> {
    if !dir.exists() {
        return Ok(());
    }
    for entry in fs::read_dir(dir).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        let path = entry.path();
        if path.is_dir() {
            if entry.file_name() == detected_static_name {
                if !contains_markdown_files(&path) {
                    let _ = fs::remove_dir_all(&path);
                } else {
                    cleanup_old_static_dirs(&path, detected_static_name)?;
                }
            } else {
                cleanup_old_static_dirs(&path, detected_static_name)?;
            }
        }
    }
    Ok(())
}

fn find_file_recursively(dir: &Path, filename: &str) -> Option<PathBuf> {
    if !dir.exists() {
        return None;
    }
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                if let Some(found) = find_file_recursively(&path, filename) {
                    return Some(found);
                }
            } else if entry.file_name() == filename {
                return Some(path);
            }
        }
    }
    None
}

fn collect_file_mappings(
    out_dir: &Path,
    file_mappings: &mut HashMap<PathBuf, PathBuf>,
    old_filename_to_new_filename: &mut HashMap<String, String>,
) -> Result<(), String> {
    for entry in WalkDir::new(out_dir) {
        let entry = entry.map_err(|error| error.to_string())?;
        let path = entry.path();
        if !path.is_file() || path.extension().and_then(|ext| ext.to_str()) != Some("md") {
            continue;
        }

        let content = fs::read_to_string(path).map_err(|error| error.to_string())?;
        let current_filename = path
            .file_name()
            .ok_or_else(|| format!("Missing filename for {}", path.display()))?
            .to_string_lossy()
            .into_owned();
        let mut new_filename = current_filename.clone();

        if let Some(heading) = first_heading(&content) {
            let sanitized = sanitize_filename(heading.trim());
            if !sanitized.is_empty() {
                new_filename = format!("{sanitized}.md");
                let parent = path.parent().unwrap_or(out_dir);
                let mapped_values: Vec<PathBuf> = file_mappings.values().cloned().collect();
                let mut final_filename = new_filename.clone();
                let mut counter = 1;
                while final_filename != current_filename
                    && (parent.join(&final_filename).exists()
                        || mapped_values.contains(&parent.join(&final_filename)))
                {
                    final_filename = format!("{sanitized} ({counter}).md");
                    counter += 1;
                }
                new_filename = final_filename;
            }
        }

        let new_path = path.parent().unwrap_or(out_dir).join(&new_filename);
        file_mappings.insert(path.to_path_buf(), new_path);
        if new_filename != current_filename {
            old_filename_to_new_filename.insert(current_filename, new_filename);
        }
    }
    Ok(())
}

fn first_heading(content: &str) -> Option<&str> {
    content
        .lines()
        .find_map(|line| line.strip_prefix("# ").map(str::trim))
}

fn process_markdown_files(
    dir: &Path,
    out_dir: &Path,
    detected_static_name: &str,
    options: &PostProcessOptions,
    file_mappings: &HashMap<PathBuf, PathBuf>,
    old_filename_to_new_filename: &HashMap<String, String>,
) -> Result<(), String> {
    for entry in fs::read_dir(dir).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        let path = entry.path();
        if path.is_dir() {
            process_markdown_files(
                &path,
                out_dir,
                detected_static_name,
                options,
                file_mappings,
                old_filename_to_new_filename,
            )?;
        } else if path.extension().and_then(|ext| ext.to_str()) == Some("md") {
            process_one_markdown(
                &path,
                out_dir,
                detected_static_name,
                options,
                file_mappings,
                old_filename_to_new_filename,
            )?;
        }
    }
    Ok(())
}

fn process_one_markdown(
    path: &Path,
    out_dir: &Path,
    detected_static_name: &str,
    options: &PostProcessOptions,
    file_mappings: &HashMap<PathBuf, PathBuf>,
    old_filename_to_new_filename: &HashMap<String, String>,
) -> Result<(), String> {
    let mut content = fs::read_to_string(path).map_err(|error| error.to_string())?;
    content = rewrite_markdown_images(path, out_dir, detected_static_name, options, &content)?;
    content = rewrite_html_images(path, out_dir, detected_static_name, options, &content)?;

    if options.rename_to_heading {
        for (old_name, new_name) in old_filename_to_new_filename {
            content = content.replace(&format!("]({old_name})"), &format!("]({new_name})"));
            content = content.replace(&format!("](./{old_name})"), &format!("](./{new_name})"));
        }
    }

    if !options.insert_first_heading {
        let heading_regex = Regex::new(r"(?m)^#\s+.*(?:\r?\n)*").map_err(|error| error.to_string())?;
        content = heading_regex.replacen(&content, 1, "").to_string();
    }

    fs::write(path, content).map_err(|error| error.to_string())?;

    if options.rename_to_heading {
        if let Some(new_path) = file_mappings.get(path) {
            if new_path != path {
                fs::rename(path, new_path).map_err(|error| error.to_string())?;
            }
        }
    }

    Ok(())
}

fn rewrite_markdown_images(
    markdown_path: &Path,
    out_dir: &Path,
    detected_static_name: &str,
    options: &PostProcessOptions,
    content: &str,
) -> Result<String, String> {
    let image_regex = Regex::new(r"(!\[.*?\]\()([^)]+?)(\))").map_err(|error| error.to_string())?;
    rewrite_image_matches(markdown_path, out_dir, detected_static_name, options, content, &image_regex)
}

fn rewrite_html_images(
    markdown_path: &Path,
    out_dir: &Path,
    detected_static_name: &str,
    options: &PostProcessOptions,
    content: &str,
) -> Result<String, String> {
    let image_regex = Regex::new(r#"(<img\s+[^>]*src=["'])([^"']+?)(["'])"#)
        .map_err(|error| error.to_string())?;
    rewrite_image_matches(markdown_path, out_dir, detected_static_name, options, content, &image_regex)
}

fn rewrite_image_matches(
    markdown_path: &Path,
    out_dir: &Path,
    detected_static_name: &str,
    options: &PostProcessOptions,
    content: &str,
    regex: &Regex,
) -> Result<String, String> {
    let parent = markdown_path.parent().unwrap_or(out_dir);
    let mut rewritten = String::with_capacity(content.len());
    let mut last_end = 0;

    for captures in regex.captures_iter(content) {
        let matched = captures.get(0).unwrap();
        let prefix = captures.get(1).unwrap().as_str();
        let image_path = captures.get(2).unwrap().as_str();
        let suffix = captures.get(3).unwrap().as_str();
        let fixed = fix_image_path(parent, out_dir, detected_static_name, &options.image_folder, image_path)?;

        rewritten.push_str(&content[last_end..matched.start()]);
        rewritten.push_str(prefix);
        rewritten.push_str(&fixed);
        rewritten.push_str(suffix);
        last_end = matched.end();
    }

    rewritten.push_str(&content[last_end..]);
    Ok(rewritten)
}

fn fix_image_path(
    markdown_dir: &Path,
    out_dir: &Path,
    detected_static_name: &str,
    image_folder: &str,
    original_path: &str,
) -> Result<String, String> {
    let decoded = percent_decode_light(original_path);
    let first_space = decoded.find(' ');
    let (clean_path, title_part) = if let Some(index) = first_space {
        if decoded.contains('"') || decoded.contains('\'') {
            (&decoded[..index], &decoded[index..])
        } else {
            (decoded.as_str(), "")
        }
    } else {
        (decoded.as_str(), "")
    };

    let lower = clean_path.to_lowercase();
    let is_local = !lower.starts_with("http://")
        && !lower.starts_with("https://")
        && !lower.starts_with("data:");
    let filename = Path::new(clean_path.replace('\\', "/").as_str())
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    let extension = Path::new(&filename)
        .extension()
        .map(|ext| format!(".{}", ext.to_string_lossy().to_lowercase()))
        .unwrap_or_default();
    let image_exts = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp"];
    let is_image = image_exts.contains(&extension.as_str())
        || clean_path.contains("static")
        || clean_path.contains(detected_static_name);

    if !is_local || !is_image || filename.is_empty() {
        return Ok(original_path.to_string());
    }

    let local_static_dir = markdown_dir.join(image_folder);
    fs::create_dir_all(&local_static_dir).map_err(|error| error.to_string())?;

    let source_candidates = [
        PathBuf::from(clean_path),
        markdown_dir.join(clean_path),
        out_dir.join(detected_static_name).join(&filename),
    ];

    let mut found_source = None;
    for candidate in &source_candidates {
        if candidate.exists() && candidate.is_file() {
            found_source = Some(candidate.clone());
            break;
        }
    }

    if found_source.is_none() {
        found_source = find_file_recursively(out_dir, &filename);
    }

    if let Some(source) = found_source {
        let destination = local_static_dir.join(&filename);
        if canonical_or_original(&source) != canonical_or_original(&destination) {
            fs::copy(source, destination).map_err(|error| error.to_string())?;
        }
    }

    Ok(format!("./{image_folder}/{filename}{title_part}"))
}

fn percent_decode_light(input: &str) -> String {
    let mut output = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[index + 1..index + 3]) {
                if let Ok(value) = u8::from_str_radix(hex, 16) {
                    output.push(value as char);
                    index += 3;
                    continue;
                }
            }
        }
        output.push(bytes[index] as char);
        index += 1;
    }
    output
}

fn canonical_or_original(path: &Path) -> PathBuf {
    path.canonicalize().unwrap_or_else(|_| path.to_path_buf())
}

fn copy_dir_recursive(source: &Path, destination: &Path) -> io::Result<()> {
    fs::create_dir_all(destination)?;
    for entry in fs::read_dir(source)? {
        let entry = entry?;
        let source_path = entry.path();
        let destination_path = destination.join(entry.file_name());
        if source_path.is_dir() {
            copy_dir_recursive(&source_path, &destination_path)?;
        } else {
            fs::copy(&source_path, &destination_path)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn sanitize_filename_replaces_forbidden_characters() {
        assert_eq!(sanitize_filename("A/B:C*D?"), "A_B_C_D_");
    }

    #[test]
    fn output_folder_name_uses_timestamp_and_suffix_for_conflicts() {
        let temp = tempfile::tempdir().unwrap();
        let existing = temp.path().join("Feishu Export - 2026-04-27 17-45-12");
        fs::create_dir_all(&existing).unwrap();

        let next = unique_output_dir(temp.path(), "2026-04-27 17-45-12");

        assert_eq!(
            next.file_name().unwrap().to_string_lossy(),
            "Feishu Export - 2026-04-27 17-45-12 (1)"
        );
    }

    #[test]
    fn process_markdown_output_renames_files_updates_links_and_localizes_images() {
        let temp = tempfile::tempdir().unwrap();
        let out_dir = temp.path().join("out");
        let static_dir = out_dir.join("static");
        fs::create_dir_all(&static_dir).unwrap();
        fs::write(static_dir.join("image.png"), "png").unwrap();
        fs::write(
            out_dir.join("doc_token.md"),
            "# Real Title\n\n![alt](static/image.png)\n\n[Next](next_token.md)\n",
        )
        .unwrap();
        fs::write(out_dir.join("next_token.md"), "# Next Title\n\nBody\n").unwrap();

        process_markdown_output(
            &out_dir,
            &PostProcessOptions {
                insert_first_heading: false,
                rename_to_heading: true,
                image_folder: "assets".to_string(),
            },
        )
        .unwrap();

        let renamed = out_dir.join("Real Title.md");
        assert!(renamed.exists());
        let content = fs::read_to_string(renamed).unwrap();
        assert!(!content.starts_with("# Real Title"));
        assert!(content.contains("![alt](./assets/image.png)"));
        assert!(content.contains("[Next](Next Title.md)"));
        assert!(out_dir.join("assets").join("image.png").exists());
        assert!(!out_dir.join("static").exists());
    }

    #[test]
    fn empty_directory_detection_ignores_empty_subdirectories() {
        let temp = tempfile::tempdir().unwrap();
        fs::create_dir_all(temp.path().join("a/b")).unwrap();
        assert!(is_effectively_empty(temp.path()).unwrap());
        fs::write(temp.path().join("a/b/file.md"), "content").unwrap();
        assert!(!is_effectively_empty(temp.path()).unwrap());
    }
}
