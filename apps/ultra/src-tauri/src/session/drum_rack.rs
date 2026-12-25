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
type SetRack=unsafe extern "C" fn(u32,u64,*const NativePad,u32)->i32;
pub(super) struct Capability { _module:Module, set:SetRack }
pub(super) fn capability()->Option<&'static Capability>{
    static VALUE:OnceLock<Option<Capability>>=OnceLock::new();
    VALUE.get_or_init(||unsafe{
        let module=Module::from_anchor(native::alive_session_state_v2 as *const () as *const c_void)?;
        let set=std::mem::transmute::<*mut c_void,SetRack>(module.symbol(b"alive_session_set_drum_rack_v1\0")?);
        Some(Capability{_module:module,set})
    }).as_ref()
}
pub(super) fn install(prepared:&super::PreparedSession,config:&native::ConfigV4)->Result<(),String>{
    for (i,device) in prepared.devices.iter().enumerate(){
        if let Some(rack)=&device.manifest.drum_rack {
            let engine=capability().ok_or("This playback engine has no Drum Rack support")?;
            let pads:Vec<_>=rack.pads.iter().zip(&device.drum_samples).map(|(p,s)|NativePad{
                note:p.note.into(),choke:p.choke.into(),gate:p.gate.into(),frames:(s.len()/2) as u32,samples:s.as_ptr()
            }).collect();
            if unsafe{(engine.set)(i as u32,config.devices[i].revision,pads.as_ptr(),pads.len() as u32)}!=1 {
                return Err(format!("Install {}: {}",device.manifest.name,native::error()));
            }
        }
    }
    Ok(())
}
