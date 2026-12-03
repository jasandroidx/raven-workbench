//! Resolution of a `ravenpack://` reference under the chosen pack root.
//!
//! The protocol is the only way the webview reads pack bytes, so this is the whole
//! security boundary: a ref that escapes the root must fail here, before any `fs::read`.
//! Refs are pack-relative (`icons/items/CBOW01.png`); absolute paths, `..` segments and
//! symlinks that leave the root are all rejected, and so is a directory.

use std::path::{Component, Path, PathBuf};

#[derive(Debug, PartialEq, Eq)]
pub enum RefError {
    /// Nothing was asked for.
    Empty,
    /// The ref starts at a filesystem root, or carries a drive prefix.
    Absolute,
    /// The ref walks upwards, in either slash style.
    Traversal,
    /// The resolved path is a directory, not a file.
    NotAFile,
    /// The path resolves outside the chosen pack root.
    OutsideRoot,
    /// A symlink on the way to the file points outside the chosen pack root.
    SymlinkEscape,
    /// The root itself is missing or unreadable; not the ref's fault.
    RootUnreadable(String),
}

impl RefError {
    pub fn status(&self) -> u16 {
        match self {
            RefError::Empty => 400,
            RefError::Absolute | RefError::Traversal | RefError::SymlinkEscape => 403,
            RefError::NotAFile => 404,
            RefError::OutsideRoot => 404,
            RefError::RootUnreadable(_) => 503,
        }
    }

    pub fn label(&self) -> &'static str {
        match self {
            RefError::Empty => "empty ref",
            RefError::Absolute => "absolute refs are not served",
            RefError::Traversal => "traversal is not served",
            RefError::NotAFile => "not a file",
            RefError::OutsideRoot => "outside the pack root",
            RefError::SymlinkEscape => "symlink escapes the pack root",
            RefError::RootUnreadable(_) => "pack root is unreadable",
        }
    }
}

/// Resolve `raw` under `root`, returning the absolute path to read.
///
/// A ref that does not exist is still resolved, so the protocol answers 404 rather than
/// 403; what matters is that its nearest existing ancestor is inside the root.
pub fn resolve(root: &Path, raw: &str) -> Result<PathBuf, RefError> {
    let raw = raw.trim();
    if raw.is_empty() {
        return Err(RefError::Empty);
    }
    // A NUL cannot appear in a path a caller should reach, and `\` is a separator on
    // Windows: treating it as a normal character there would let `..\..` through.
    if raw.contains('\0') || raw.contains('\\') {
        return Err(RefError::Traversal);
    }

    let rel = Path::new(raw);
    for component in rel.components() {
        match component {
            Component::RootDir | Component::Prefix(_) => return Err(RefError::Absolute),
            Component::ParentDir => return Err(RefError::Traversal),
            Component::CurDir | Component::Normal(_) => {}
        }
    }

    let canonical_root = root
        .canonicalize()
        .map_err(|error| RefError::RootUnreadable(error.to_string()))?;
    if !canonical_root.is_dir() {
        return Err(RefError::RootUnreadable(format!(
            "{} is not a directory",
            canonical_root.display()
        )));
    }

    let joined = canonical_root.join(rel);

    if joined.exists() {
        let resolved = joined
            .canonicalize()
            .map_err(|error| RefError::RootUnreadable(error.to_string()))?;
        if !resolved.starts_with(&canonical_root) {
            return Err(RefError::SymlinkEscape);
        }
        if !resolved.is_file() {
            return Err(RefError::NotAFile);
        }
        return Ok(resolved);
    }

    // Not present: walk up to the nearest existing ancestor and check that one. Without
    // this, `link-to-outside/new-file.png` would be answered as a plain 404 after the
    // handler had already been handed a path outside the root.
    let mut probe = joined.parent().ok_or(RefError::OutsideRoot)?;
    loop {
        if probe.exists() {
            let resolved = probe
                .canonicalize()
                .map_err(|error| RefError::RootUnreadable(error.to_string()))?;
            if !resolved.starts_with(&canonical_root) {
                return Err(RefError::SymlinkEscape);
            }
            break;
        }
        probe = probe.parent().ok_or(RefError::OutsideRoot)?;
        if !probe.starts_with(&canonical_root) {
            return Err(RefError::OutsideRoot);
        }
    }

    Ok(joined)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::os::unix::fs::symlink;
    use std::time::{SystemTime, UNIX_EPOCH};

    struct Fixture {
        dir: PathBuf,
    }

    impl Fixture {
        fn new(name: &str) -> Self {
            let stamp = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let dir = std::env::temp_dir()
                .join(format!("ravenpack-{name}-{}-{stamp}", std::process::id()));
            fs::create_dir_all(dir.join("icons/items")).unwrap();
            fs::create_dir_all(dir.join("atlases")).unwrap();
            fs::write(dir.join("icons/items/TEST01.png"), b"png-bytes").unwrap();
            fs::write(dir.join("creatures.csv"), b"file,name\nANKHEG.cre,Ankheg\n").unwrap();
            Fixture { dir }
        }

        fn root(&self) -> &Path {
            &self.dir
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.dir);
        }
    }

    #[test]
    fn resolves_a_relative_file_under_the_root() {
        let fixture = Fixture::new("valid");
        let resolved = resolve(fixture.root(), "icons/items/TEST01.png").unwrap();
        assert!(resolved.ends_with("icons/items/TEST01.png"));
        assert_eq!(fs::read(resolved).unwrap(), b"png-bytes");
    }

    #[test]
    fn rejects_a_leading_slash_and_allows_cur_dir_segments() {
        let fixture = Fixture::new("leading");
        // A ref is pack-relative. The protocol strips the URL's leading `/` before it
        // gets here, so an absolute ref reaching this function is a caller bug and must
        // fail loudly rather than being silently reinterpreted as a relative path.
        assert_eq!(
            resolve(fixture.root(), "/icons/items/TEST01.png"),
            Err(RefError::Absolute)
        );
        assert!(resolve(fixture.root(), "./icons/items/TEST01.png").is_ok());
    }

    #[test]
    fn rejects_parent_segments() {
        let fixture = Fixture::new("parent");
        assert_eq!(
            resolve(fixture.root(), "../etc/passwd"),
            Err(RefError::Traversal)
        );
        assert_eq!(
            resolve(fixture.root(), "icons/../../etc/passwd"),
            Err(RefError::Traversal)
        );
    }

    #[test]
    fn rejects_absolute_refs() {
        let fixture = Fixture::new("absolute");
        assert_eq!(
            resolve(fixture.root(), "/etc/passwd"),
            Err(RefError::Absolute)
        );
    }

    #[test]
    fn rejects_backslash_traversal() {
        let fixture = Fixture::new("backslash");
        assert_eq!(
            resolve(fixture.root(), "..\\..\\etc\\passwd"),
            Err(RefError::Traversal)
        );
    }

    #[test]
    fn rejects_empty_and_blank_refs() {
        let fixture = Fixture::new("empty");
        assert_eq!(resolve(fixture.root(), ""), Err(RefError::Empty));
        assert_eq!(resolve(fixture.root(), "   "), Err(RefError::Empty));
    }

    #[test]
    fn rejects_a_symlink_that_leaves_the_root() {
        let fixture = Fixture::new("symlink");
        symlink("/etc", fixture.root().join("escape")).unwrap();
        assert_eq!(
            resolve(fixture.root(), "escape/passwd"),
            Err(RefError::SymlinkEscape)
        );
        // A missing file behind the escaping link must fail the same way, not 404.
        assert_eq!(
            resolve(fixture.root(), "escape/not-here.png"),
            Err(RefError::SymlinkEscape)
        );
    }

    #[test]
    fn allows_a_symlink_that_stays_inside_the_root() {
        let fixture = Fixture::new("inner-symlink");
        symlink(fixture.root().join("icons"), fixture.root().join("alias")).unwrap();
        let resolved = resolve(fixture.root(), "alias/items/TEST01.png").unwrap();
        assert!(resolved.ends_with("icons/items/TEST01.png"));
    }

    #[test]
    fn rejects_a_directory_and_a_missing_file_is_resolved_for_404() {
        let fixture = Fixture::new("dir");
        assert_eq!(resolve(fixture.root(), "icons"), Err(RefError::NotAFile));
        let missing = resolve(fixture.root(), "atlases/none.webp").unwrap();
        assert!(missing.ends_with("atlases/none.webp"));
        assert!(!missing.exists());
    }

    #[test]
    fn a_missing_root_is_reported_as_such() {
        let fixture = Fixture::new("missing-root");
        let error = resolve(&fixture.root().join("nope"), "creatures.csv").unwrap_err();
        assert!(matches!(error, RefError::RootUnreadable(_)));
    }
}
