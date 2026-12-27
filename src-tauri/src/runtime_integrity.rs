use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs::{self, Metadata};
use std::io::{Error as IoError, ErrorKind};
use std::path::Path;

const MANIFEST_FILE: &str = "sahelflow-standalone-manifest.json";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CriticalFilesManifest {
    #[serde(default)]
    critical_files: BTreeMap<String, String>,
}

/// Verify SHA-256 integrity of the small set of critical standalone entrypoints
/// declared in `sahelflow-standalone-manifest.json` (`server.js`, Prisma engine,
/// rotation bundle) without walking or hashing the full standalone tree.
pub fn verify_critical_standalone_files(installed_root: &Path) -> Result<(), IoError> {
    let manifest_path = installed_root.join(MANIFEST_FILE);
    let parsed: CriticalFilesManifest = serde_json::from_slice(&fs::read(&manifest_path)?)
        .map_err(|error| {
            IoError::new(
                ErrorKind::InvalidData,
                format!("could not decode standalone critical file list: {error}"),
            )
        })?;
    for (relative_path, expected_digest) in &parsed.critical_files {
        if relative_path.is_empty()
            || relative_path.starts_with('/')
            || relative_path.contains('\\')
            || relative_path
                .split('/')
                .any(|segment| segment.is_empty() || segment == "." || segment == "..")
        {
            return Err(IoError::new(
                ErrorKind::InvalidData,
                format!("standalone manifest critical file path is invalid: {relative_path}"),
            ));
        }
        if expected_digest.len() != 64
            || !expected_digest.bytes().all(|byte| byte.is_ascii_hexdigit())
        {
            return Err(IoError::new(
                ErrorKind::InvalidData,
                format!("standalone manifest critical file digest is invalid: {relative_path}"),
            ));
        }
        let target = installed_root.join(relative_path);
        let metadata = fs::symlink_metadata(&target)?;
        if is_reparse_or_symlink(&metadata) || !metadata.is_file() {
            return Err(IoError::new(
                ErrorKind::InvalidData,
                format!("critical standalone runtime file is invalid: {relative_path}"),
            ));
        }
        let bytes = fs::read(&target)?;
        let digest = Sha256::digest(&bytes);
        let mut observed = String::with_capacity(64);
        for byte in digest {
            use std::fmt::Write as _;
            let _ = write!(&mut observed, "{byte:02x}");
        }
        if !observed.eq_ignore_ascii_case(expected_digest) {
            return Err(IoError::new(
                ErrorKind::InvalidData,
                format!("standalone runtime integrity mismatch for {relative_path}"),
            ));
        }
    }
    Ok(())
}

fn is_reparse_or_symlink(metadata: &Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        use windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;
        metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
    }
    #[cfg(not(windows))]
    {
        metadata.file_type().is_symlink()
    }
}
