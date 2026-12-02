//! The catalog database cache.
//!
//! One SQLite image per pack digest and extractor version, under the app-data dir:
//! `<app-data>/catalog/<packId>/<extractorVersion>.sqlite`. The write goes to a temp file
//! in the same directory, is fsynced, and is renamed into place, so a killed process
//! leaves either the previous image or the new one — never a truncated catalog. The keys
//! come from the pack's manifest, so a key that is not a safe path segment is a refused
//! write, not a path traversal.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use serde::Serialize;

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheWrite {
    pub path: String,
    pub bytes: u64,
}

/// `<data>/catalog/<pack>/<version>.sqlite`; both keys are validated as plain segments.
pub fn cache_path(
    data_dir: &Path,
    pack_id: &str,
    extractor_version: &str,
) -> Result<PathBuf, String> {
    let pack = key_segment(pack_id, "pack id")?;
    let version = key_segment(extractor_version, "extractor version")?;
    Ok(data_dir
        .join("catalog")
        .join(pack)
        .join(format!("{version}.sqlite")))
}

fn key_segment(value: &str, what: &str) -> Result<String, String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(format!("the {what} is empty"));
    }
    if trimmed == "." || trimmed == ".." {
        return Err(format!("the {what} is not a directory name"));
    }
    if trimmed.len() > 96 {
        return Err(format!("the {what} is longer than 96 characters"));
    }
    let safe = trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | '+'));
    if !safe {
        return Err(format!(
            "the {what} contains a character the cache path cannot hold: {trimmed:?}"
        ));
    }
    Ok(trimmed.to_string())
}

/// Write an image atomically. An empty image is refused: a zero-byte SQLite file is a
/// cache miss, so writing one would only destroy a good image.
pub fn save(
    data_dir: &Path,
    pack_id: &str,
    extractor_version: &str,
    bytes: &[u8],
) -> Result<CacheWrite, String> {
    if bytes.is_empty() {
        return Err("refusing to cache an empty catalog".to_string());
    }
    let path = cache_path(data_dir, pack_id, extractor_version)?;
    let parent = path
        .parent()
        .ok_or_else(|| "the cache path has no parent directory".to_string())?;
    fs::create_dir_all(parent).map_err(|error| format!("cache dir: {error}"))?;

    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("catalog.sqlite");
    let temp = parent.join(format!(
        ".{file_name}.{}.{}.tmp",
        std::process::id(),
        TEMP_COUNTER.fetch_add(1, Ordering::Relaxed)
    ));

    let write = (|| -> std::io::Result<()> {
        let mut file = fs::File::create(&temp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        Ok(())
    })();
    if let Err(error) = write {
        let _ = fs::remove_file(&temp);
        return Err(format!("cache write: {error}"));
    }
    if let Err(error) = fs::rename(&temp, &path) {
        let _ = fs::remove_file(&temp);
        return Err(format!("cache rename: {error}"));
    }
    // The rename is durable once the directory entry is synced; a failure here is a
    // durability warning, not a failed write.
    if let Ok(directory) = fs::File::open(parent) {
        let _ = directory.sync_all();
    }

    Ok(CacheWrite {
        path: path.display().to_string(),
        bytes: bytes.len() as u64,
    })
}

/// The image, or `None` when there is no usable cache. A zero-byte file is a miss.
pub fn load(
    data_dir: &Path,
    pack_id: &str,
    extractor_version: &str,
) -> Result<Option<Vec<u8>>, String> {
    let path = cache_path(data_dir, pack_id, extractor_version)?;
    match fs::read(&path) {
        Ok(bytes) if bytes.is_empty() => Ok(None),
        Ok(bytes) => Ok(Some(bytes)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("cache read: {error}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn scratch(name: &str) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "ravenpack-cache-{name}-{}-{stamp}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn writes_reads_and_replaces_without_leaving_a_temp_file() {
        let dir = scratch("roundtrip");
        assert!(load(&dir, "d55bf9", "0.0.0-fixture").unwrap().is_none());

        let first = save(&dir, "d55bf9", "0.0.0-fixture", b"first image").unwrap();
        assert_eq!(first.bytes, 11);
        assert_eq!(
            load(&dir, "d55bf9", "0.0.0-fixture").unwrap().unwrap(),
            b"first image"
        );
        assert!(Path::new(&first.path).ends_with("catalog/d55bf9/0.0.0-fixture.sqlite"));

        save(&dir, "d55bf9", "0.0.0-fixture", b"second").unwrap();
        assert_eq!(
            load(&dir, "d55bf9", "0.0.0-fixture").unwrap().unwrap(),
            b"second"
        );
        let entries = fs::read_dir(dir.join("catalog/d55bf9")).unwrap().count();
        assert_eq!(entries, 1, "the temp file is renamed, not left behind");

        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn keys_stay_inside_the_cache_directory() {
        let dir = scratch("keys");
        for bad in [
            "",
            "  ",
            ".",
            "..",
            "../etc",
            "a/b",
            "a\\b",
            "pack id",
            "null\0byte",
        ] {
            assert!(
                cache_path(&dir, bad, "0.0.0").is_err(),
                "pack id {bad:?} must be refused"
            );
            assert!(
                cache_path(&dir, "d55bf9", bad).is_err(),
                "version {bad:?} must be refused"
            );
        }
        assert!(cache_path(&dir, "d55bf9a2", "0.0.0-fixture").is_ok());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn refuses_to_write_an_empty_image() {
        let dir = scratch("empty");
        assert!(save(&dir, "d55bf9", "0.0.0", b"").is_err());
        assert!(load(&dir, "d55bf9", "0.0.0").unwrap().is_none());
        fs::remove_dir_all(dir).unwrap();
    }
}
