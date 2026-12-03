//! Reference-folder validation.
//!
//! A folder is a pack when it carries the record CSVs, and a CSV is identified by the
//! columns in its header line — never by its filename. That rule is what lets a renamed
//! or spreadsheet-exported file still work, and it is what the app's worker already does.

use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoleHit {
    pub role: String,
    pub file: String,
    pub columns: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackValidation {
    pub root: String,
    pub ok: bool,
    pub roles: Vec<RoleHit>,
    pub missing: Vec<String>,
    pub problems: Vec<String>,
}

/// The required column subset per role, mirroring `docs/PACK-CONTRACT.md`.
pub const ROLES: [(&str, &[&str]); 4] = [
    (
        "creature",
        &[
            "file",
            "name",
            "hp",
            "ac",
            "ac_nat",
            "thac0",
            "attacks",
            "class",
            "race",
            "alignment",
            "kit",
        ],
    ),
    (
        "item",
        &[
            "file",
            "name",
            "type",
            "min_level",
            "price",
            "stack",
            "weight",
            "enchant",
            "damage",
        ],
    ),
    (
        "spell",
        &[
            "file",
            "name",
            "type",
            "school",
            "level",
            "cast_time",
            "range",
            "effects",
        ],
    ),
    ("animation", &["resref", "source_file", "frames", "cycles"]),
];

pub fn validate(root: &Path) -> PackValidation {
    let mut problems = Vec::new();
    let mut missing = Vec::new();
    let mut roles = Vec::new();

    if !root.is_dir() {
        return PackValidation {
            root: root.display().to_string(),
            ok: false,
            roles,
            missing: ROLES.iter().map(|(role, _)| (*role).to_string()).collect(),
            problems: vec![format!("{} is not a folder", root.display())],
        };
    }

    let candidates = csv_candidates(root);
    if candidates.is_empty() {
        problems.push("no .csv files in the folder or its icons/ subfolder".to_string());
    }

    for (role, required) in ROLES.iter() {
        let mut matches: Vec<(PathBuf, usize)> = Vec::new();
        for path in &candidates {
            let Some(cells) = header_cells(path) else {
                continue;
            };
            if required
                .iter()
                .all(|column| cells.iter().any(|cell| cell == column))
            {
                matches.push((path.clone(), cells.len()));
            }
        }
        match matches.len() {
            0 => {
                missing.push((*role).to_string());
                problems.push(format!(
                    "no CSV carries the {role} columns ({})",
                    required.join(", ")
                ));
            }
            1 => {
                let (path, columns) = matches.remove(0);
                roles.push(RoleHit {
                    role: (*role).to_string(),
                    file: relative_name(root, &path),
                    columns,
                });
            }
            _ => {
                let names: Vec<String> = matches
                    .iter()
                    .map(|(path, _)| relative_name(root, path))
                    .collect();
                problems.push(format!(
                    "more than one CSV could be the {role} role: {}",
                    names.join(", ")
                ));
            }
        }
    }

    let ok = missing.is_empty() && problems.is_empty();
    PackValidation {
        root: root.display().to_string(),
        ok,
        roles,
        missing,
        problems,
    }
}

/// The CSV files at the top level and one level down (`icons/manifest.csv`).
pub fn csv_candidates(root: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    collect_csv(root, &mut out);
    let icons = root.join("icons");
    if icons.is_dir() {
        collect_csv(&icons, &mut out);
    }
    out.sort();
    out
}

fn collect_csv(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file()
            && path
                .extension()
                .and_then(|extension| extension.to_str())
                .is_some_and(|extension| extension.eq_ignore_ascii_case("csv"))
        {
            out.push(path);
        }
    }
}

/// The pack-relative name used by the import summary: `icons/manifest.csv`, never a bare
/// basename that could collide with a same-named file elsewhere.
pub fn relative_name(root: &Path, path: &Path) -> String {
    path.strip_prefix(root)
        .unwrap_or(path)
        .to_string_lossy()
        .replace('\\', "/")
}

fn header_cells(path: &Path) -> Option<Vec<String>> {
    let file = fs::File::open(path).ok()?;
    let mut first = String::new();
    BufReader::new(file).read_line(&mut first).ok()?;
    if first.trim().is_empty() {
        return None;
    }
    Some(split_cells(first.trim_start_matches('\u{feff}')))
}

/// Split a header line, honouring quoted cells so a spreadsheet export still reads.
fn split_cells(line: &str) -> Vec<String> {
    let mut cells = Vec::new();
    let mut current = String::new();
    let mut quoted = false;
    let mut chars = line.chars().peekable();
    while let Some(character) = chars.next() {
        match character {
            '"' if quoted && chars.peek() == Some(&'"') => {
                current.push('"');
                chars.next();
            }
            '"' => quoted = !quoted,
            ',' if !quoted => {
                cells.push(normalise(&current));
                current.clear();
            }
            _ => current.push(character),
        }
    }
    cells.push(normalise(&current));
    cells
}

fn normalise(cell: &str) -> String {
    cell.trim().trim_matches('\u{feff}').to_ascii_lowercase()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn scratch(name: &str) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "ravenpack-validate-{name}-{}-{stamp}",
            std::process::id()
        ));
        fs::create_dir_all(dir.join("icons")).unwrap();
        dir
    }

    fn write(dir: &Path, name: &str, header: &str) {
        let path = dir.join(name);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        let mut file = fs::File::create(path).unwrap();
        writeln!(file, "{header}").unwrap();
    }

    fn valid_pack(dir: &Path) {
        write(
            dir,
            "a.csv",
            "file,name,xp,gold,hp,ac,ac_nat,thac0,attacks,save_death,save_wand,save_poly,save_breath,save_spell,class,race,alignment,kit",
        );
        write(
            dir,
            "b.csv",
            "file,name,type,min_level,price,stack,weight,enchant,damage",
        );
        write(
            dir,
            "c.csv",
            "file,name,type,school,level,cast_time,range,effects",
        );
        write(dir, "d.csv", "resref,source_file,frames,cycles");
        write(
            dir,
            "icons/manifest.csv",
            "png,resref,kind,source,name,frames,size",
        );
    }

    #[test]
    fn accepts_a_pack_identified_by_columns_not_names() {
        let dir = scratch("ok");
        valid_pack(&dir);
        let validation = validate(&dir);
        assert!(validation.ok, "{:?}", validation.problems);
        assert_eq!(validation.roles.len(), 4);
        assert!(validation
            .roles
            .iter()
            .any(|hit| hit.role == "creature" && hit.file == "a.csv"));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn accepts_a_header_with_a_bom_and_uppercase_columns() {
        let dir = scratch("bom");
        valid_pack(&dir);
        write(
            &dir,
            "a.csv",
            "\u{feff}FILE,NAME,HP,AC,AC_NAT,THAC0,ATTACKS,CLASS,RACE,ALIGNMENT,KIT",
        );
        assert!(validate(&dir).ok);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn reports_each_missing_role_with_a_readable_reason() {
        let dir = scratch("missing");
        write(&dir, "a.csv", "file,name,hp,ac");
        let validation = validate(&dir);
        assert!(!validation.ok);
        assert_eq!(validation.missing.len(), 4);
        assert!(validation
            .problems
            .iter()
            .any(|problem| problem.contains("creature") && problem.contains("ac_nat")));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn reports_an_ambiguous_role_instead_of_picking_one() {
        let dir = scratch("ambiguous");
        valid_pack(&dir);
        write(
            &dir,
            "copy.csv",
            "file,name,hp,ac,ac_nat,thac0,attacks,class,race,alignment,kit",
        );
        let validation = validate(&dir);
        assert!(!validation.ok);
        assert!(validation
            .problems
            .iter()
            .any(|problem| problem.contains("more than one CSV")));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn a_non_folder_is_reported_as_such() {
        let dir = scratch("nofolder");
        let validation = validate(&dir.join("absent"));
        assert!(!validation.ok);
        assert!(validation.problems[0].contains("not a folder"));
        let _ = fs::remove_dir_all(dir);
    }
}
