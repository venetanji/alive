//! Drum rack metadata travels with the saved source. PCM is prepared off the audio thread.
use super::{native, native_master::platform::Module};
use crate::canvas;
use serde::{Deserialize, Serialize};
use std::{ffi::c_void, path::Path, sync::{Arc, OnceLock}};

pub(super) fn import(resources: &Path, rack: &Path) -> Result<std::path::PathBuf, String> {
    let bundled = resources.join("alive-session/scripts/import-drum-racks.py");
    let script = if bundled.is_file() { bundled } else {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../scripts/import-drum-racks.py")
    };
    let output = std::process::Command::new("python3")
        .arg("-B").arg(script).arg("--rack").arg(rack)
        .output().map_err(|e| format!("Start Drum Rack importer: {e}"))?;
    if !output.status.success() {
        return Err(format!("Import Drum Rack: {}", String::from_utf8_lossy(&output.stderr).trim()));
    }
    #[derive(Deserialize)]
    struct Imported { device: std::path::PathBuf }
    let result: Imported = serde_json::from_slice(&output.stdout).map_err(|e| format!("Read imported Drum Rack path: {e}"))?;
    Ok(result.device)
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Pad {
    pub note: u8,
    pub name: String,
    pub choke: u8,
    pub gate: bool,
    #[serde(skip_serializing)]
    sample: String,
    #[serde(skip_serializing)]
    sha256: String,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Rack {
    pub version: u32,
    pub pads: Vec<Pad>,
    pub limitations: Vec<String>,
}
// Library upgrades must leave saved rack paths and source fingerprints intact.
// Only override the view for an exact legacy import. New imports carry the
// instrument labels directly in the patch.
#[derive(Default, Deserialize)]
pub(super) struct PadLabels {
    kits: Vec<KitLabels>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct KitLabels {
    device: Option<std::path::PathBuf>,
    source_sha256: Option<String>,
    #[serde(default)]
    pad_names: std::collections::HashMap<u8, String>,
}

impl PadLabels {
    pub(super) fn installed() -> Self {
        use std::{env::var_os, fs::File, io::Read, path::PathBuf};
        let path = var_os("ALIVE_DRUM_RACK_INVENTORY").map(PathBuf::from).or_else(|| {
            let home = var_os("XDG_DATA_HOME").map(PathBuf::from)
                .or_else(|| var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")))?;
            Some(home.join("alive/presets/drum-racks-inventory.json"))
        });
        let load = || {
            let file = File::open(path?).ok()?;
            let meta = file.metadata().ok()?;
            const LIMIT: u64 = 4 * 1024 * 1024;
            if !meta.is_file() || meta.len() > LIMIT { return None; }
            let mut data = Vec::new();
            file.take(LIMIT + 1).read_to_end(&mut data).ok()?;
            if data.len() as u64 > LIMIT { return None; }
            serde_json::from_slice(&data).ok()
        };
        load().unwrap_or_default()
    }

    pub(super) fn apply(&self, path: &Path, fingerprint: &str, rack: &mut Rack) {
        let Some(kit) = self.kits.iter().find(|kit| kit.device.as_deref() == Some(path)
            && kit.source_sha256.as_deref() == Some(fingerprint)) else { return };
        for pad in &mut rack.pads {
            if let Some(label) = kit.pad_names.get(&pad.note) {
                if !label.trim().is_empty() && label.len() <= 256 && !label.chars().any(char::is_control) {
                    pad.name.clone_from(label);
                }
            }
        }
    }
}

impl Rack {
    pub(crate) fn validate(&self, graph: &canvas::NativeGraph, manifest: &canvas::device::HostManifest) -> Result<(), String> {
        let nodes=&graph.nodes[..graph.node_count as usize];
        let shell=matches!(manifest.note_input,Some(canvas::device::HostNoteInput::PolyNote{node:1,inlet:0}))
            && nodes.len()==2 && graph.edge_count==0 && nodes.iter().any(|n| n.id==1 && n.kind==60)
            && nodes.iter().any(|n| n.id==2 && n.kind==49) && manifest.parameters.is_empty();
        if !shell || self.version!=1 || self.pads.is_empty() || self.pads.len()>128 {
            return Err("Invalid imported Drum Rack instrument or pad count".into());
        }
        let mut seen=[false;128];
        for pad in &self.pads {
            if pad.note>127 || std::mem::replace(&mut seen[pad.note as usize],true) || pad.choke>16 ||
                pad.name.is_empty() || pad.name.len()>256 || pad.sample.is_empty() || pad.sample.len()>4096 ||
                pad.sha256.len()!=64 || !pad.sha256.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) {
                return Err(format!("Invalid Drum Rack pad {} ({})",pad.note,pad.name));
            }
        }
        Ok(())
    }
    pub(super) fn prepare(&self, device: &Path) -> Result<Vec<Arc<[f32]>>,String> {
        let mut frames=0;
        self.pads.iter().map(|p|{
            let path=device.parent().unwrap_or(Path::new(".")).join(&p.sample);
            let samples=super::wav::drum_sample(&path,&p.sha256).map_err(|e|format!("Pad {} ({}): {e}",p.note,p.name))?;
            frames+=samples.len()/2;
            if frames>16_000_000{return Err("Drum Rack exceeds 16 million prepared stereo frames".into());}
            Ok(samples.into())
        }).collect()
    }
}
#[repr(C)]
struct NativePad {note:u32,choke:u32,gate:u32,frames:u32,samples:*const f32}
#[derive(Default, Clone, Debug, PartialEq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Mix {
    muted: Vec<u8>,
    solo: Option<u8>,
}
impl Mix {
    pub(crate) fn empty(&self) -> bool { self.muted.is_empty() && self.solo.is_none() }
    pub(super) fn toggle(&mut self, note: u8, solo: bool) {
        if solo {
            self.solo = (self.solo != Some(note)).then_some(note);
        } else if let Some(i) = self.muted.iter().position(|&n| n == note) {
            self.muted.remove(i);
        } else {
            self.muted.push(note);
        }
    }
    pub(super) fn mask(&self, rack: Option<&Rack>) -> Result<[u64; 2], String> {
        if self.empty() { return Ok([0; 2]); }
        let rack = rack.ok_or("Pad mix requires a Drum Rack")?;
        let mapped = |n| n < 128 && rack.pads.iter().any(|p| p.note == n);
        let mut mask = [0u64; 2];
        for &n in &self.muted {
            if !mapped(n) { return Err("Unknown muted pad".into()); }
            let word = &mut mask[usize::from(n / 64)];
            let bit = 1 << (n % 64);
            if *word & bit != 0 { return Err("Duplicate muted pad".into()); }
            *word |= bit;
        }
        if let Some(n) = self.solo {
            if !mapped(n) { return Err("Unknown solo pad".into()); }
            // Solo temporarily overrides mute. Unsolo restores the previous mutes.
            mask = [u64::MAX; 2];
            mask[usize::from(n / 64)] &= !(1 << (n % 64));
        }
        Ok(mask)
    }
    pub(super) fn apply(&self, index: usize, revision: u64, rack: Option<&Rack>) -> Result<(), String> {
        let [low, high] = self.mask(rack)?;
        let send = capability().and_then(|c| c.mix).ok_or("This engine lacks Drum Rack mixing")?;
        if unsafe { send(index as u32, revision, low, high) } != 1 {
            return Err("The Drum Rack changed. Reselect the pad.".into());
        }
        Ok(())
    }
}

type SetMix=unsafe extern "C" fn(u32,u64,u64,u64)->i32;
type SetRack=unsafe extern "C" fn(u32,u64,*const NativePad,u32)->i32;
pub(super) struct Capability { _module:Module, set:SetRack, mix:Option<SetMix> }
pub(super) fn capability()->Option<&'static Capability>{
    static VALUE:OnceLock<Option<Capability>>=OnceLock::new();
    VALUE.get_or_init(||unsafe{
        let module=Module::from_anchor(native::alive_session_state_v2 as *const () as *const c_void)?;
        let set=std::mem::transmute::<*mut c_void,SetRack>(module.symbol(b"alive_session_set_drum_rack_v1\0")?);
        let mix=module.symbol(b"alive_session_drum_mix_v1\0").map(|p|std::mem::transmute::<*mut c_void,SetMix>(p));
        Some(Capability{_module:module,set,mix})
    }).as_ref()
}
pub(super) fn install(prepared:&super::PreparedSession,config:&native::ConfigV4)->Result<(),String>{
    for (i,device) in prepared.devices.iter().enumerate(){
        if let Some(rack)=&device.manifest.drum_rack {
            let engine=capability().ok_or("This playback engine has no Drum Rack support")?;
            let reference=prepared.saved.score.tracks[device.track].instrument()
                .filter(|d|d.instance_id==device.instance_id).ok_or("Missing Drum Rack instrument")?;
            let pads:Vec<_>=rack.pads.iter().zip(&device.drum_samples).map(|(p,s)|NativePad{
                note:p.note.into(),choke:p.choke.into(),gate:p.gate.into(),frames:(s.len()/2) as u32,samples:s.as_ptr()
            }).collect();
            if unsafe{(engine.set)(i as u32,config.devices[i].revision,pads.as_ptr(),pads.len() as u32)}!=1 {
                return Err(format!("Install {}: {}",device.manifest.name,native::error()));
            }
            if !reference.drum_mix.empty() {
                reference.drum_mix.apply(i,config.devices[i].revision,Some(rack))?;
            }
        }
    }
    Ok(())
}

#[test]
fn legacy_labels_require_same_path_and_source_and_only_touch_mapped_notes() {
    let catalog: PadLabels = serde_json::from_value(serde_json::json!({"kits":[
        {"device":"kit.ultra","sourceSha256":"source","padNames":{"36":"Bass Drum","37":"\n","38":"Other"}}
    ]})).unwrap();
    let mut rack = Rack { version: 1, limitations: vec![], pads: [36, 37].map(|note| Pad {
        note, name: note.to_string(), choke: 0, gate: false, sample: String::new(), sha256: String::new(),
    }).to_vec() };
    catalog.apply(Path::new("other.ultra"), "source", &mut rack);
    catalog.apply(Path::new("kit.ultra"), "edited", &mut rack);
    assert_eq!(rack.pads[0].name, "36");
    catalog.apply(Path::new("kit.ultra"), "source", &mut rack);
    assert_eq!(rack.pads[0].name, "Bass Drum");
    assert_eq!(rack.pads[1].name, "37");
    assert_eq!(rack.pads.len(), 2);
}

#[test]
fn drum_mix_restores_mutes_and_checks_both_banks() {
    let rack = Rack { version: 1, limitations: vec![], pads: [36, 127].map(|note| Pad {
        note, name: note.to_string(), choke: 0, gate: false, sample: String::new(), sha256: String::new(),
    }).to_vec() };
    let mut mix = Mix::default();
    mix.toggle(36, false);
    mix.toggle(127, false);
    assert_eq!(mix.mask(Some(&rack)).unwrap(), [1 << 36, 1 << 63]);
    mix.toggle(127, true);
    assert_eq!(mix.mask(Some(&rack)).unwrap(), [u64::MAX, u64::MAX >> 1]);
    let mut saved: Mix = serde_json::from_str(&serde_json::to_string(&mix).unwrap()).unwrap();
    saved.toggle(127, true);
    assert_eq!(saved.mask(Some(&rack)).unwrap(), [1 << 36, 1 << 63]);
    saved.toggle(128, false);
    assert!(saved.mask(Some(&rack)).is_err());
    assert!(saved.mask(None).is_err());
}
