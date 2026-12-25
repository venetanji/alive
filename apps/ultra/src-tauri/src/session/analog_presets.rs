//! Locally imported Live presets. The session persists the selected state itself.
use crate::canvas::{
    device::{HostManifest, HostNoteInput},
    live_device::{self, Profile, ELECTRIC, PROFILE, TENSION},
};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs::File,
    io::{ErrorKind, Read},
    path::{Path, PathBuf},
};

#[derive(Deserialize, Serialize)]
pub(crate) struct Preset {
    pub name: String,
    pub category: String,
    pub values: Vec<f64>,
}

#[derive(Deserialize)]
struct Catalog {
    version: u32,
    profile: String,
    presets: Vec<Preset>,
}

pub(super) fn factory_node(
    path: &Path,
    manifest: &HostManifest,
) -> Option<(u32, &'static Profile)> {
    let Some(HostNoteInput::NativeInstrument {
        node,
        profile,
        profile_version: 1,
        ..
    }) = &manifest.note_input
    else {
        return None;
    };
    let profile = live_device::profile(profile).ok()?;
    let id = match profile.id {
        PROFILE => "org.alive.analog-test",
        ELECTRIC => "org.alive.electric",
        TENSION => "org.alive.tension",
        _ => return None,
    };
    if path.file_stem()?.to_str()? != profile.name
        || manifest.name != profile.name
        || manifest.id != id
    {
        return None;
    }
    Some((*node, profile))
}

pub(super) fn installed(profile: &Profile) -> Result<Vec<Preset>, String> {
    let instrument = profile.name;
    let path = std::env::var_os(format!("ALIVE_{}_PRESETS", instrument.to_ascii_uppercase()))
        .map(PathBuf::from)
        .or_else(|| {
            std::env::var_os("XDG_DATA_HOME")
                .map(PathBuf::from)
                .filter(|p| p.is_absolute())
                .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")))
                .map(|p| {
                    p.join("alive/presets")
                        .join(format!("{}.json", instrument.to_ascii_lowercase()))
                })
        });
    let Some(path) = path else {
        return Ok(Vec::new());
    };
    let file = match File::open(path) {
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
        result => result.map_err(|e| format!("Read {instrument} presets: {e}"))?,
    };
    const LIMIT: u64 = 8 * 1024 * 1024;
    let mut bytes = Vec::new();
    file.take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > LIMIT {
        return Err("Instrument preset catalog exceeds 8 MiB".into());
    }
    let catalog: Catalog = serde_json::from_slice(&bytes)
        .map_err(|e| format!("Invalid {instrument} preset catalog: {e}"))?;
    if catalog.version != 1
        || catalog.profile != profile.id
        || catalog.presets.len() > 2048
        || !catalog.presets.first().is_some_and(|p| {
            (p.name == "Factory Default" && p.category == "Defaults")
                || (profile.id == TENSION && p.name == "Alive Init" && p.category == "Alive")
        })
    {
        return Err(format!(
            "Unsupported {instrument} preset catalog or missing default"
        ));
    }
    let mut names = HashSet::new();
    for p in &catalog.presets {
        if [&p.category, &p.name]
            .iter()
            .any(|s| s.trim().is_empty() || s.len() > 512)
            || !names.insert((&p.category, &p.name))
            || p.values.len() != profile.count()
            || p.values
                .iter()
                .enumerate()
                .any(|(i, &v)| !profile.value_valid(i, v))
        {
            return Err(format!(
                "Invalid {instrument} preset in {} / {}",
                p.category, p.name
            ));
        }
    }
    Ok(catalog.presets)
}

#[tauri::command]
pub(crate) async fn live_device_presets(profile: String) -> Result<Vec<Preset>, String> {
    let profile = live_device::profile(&profile)?;
    tauri::async_runtime::spawn_blocking(move || installed(profile))
        .await
        .map_err(|e| e.to_string())?
}
