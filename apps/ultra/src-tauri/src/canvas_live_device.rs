//! Pure, bounded source-state validation for saved live.device~ objects.
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
include!("canvas_live_device_facts.rs");

pub(crate) const PARAMETER_COUNT: usize = 203;
pub(crate) const PROFILE: &str = "live12-analog-v1";
const DLL_SHA256: &str = "4528afb1fbc78d49ed92161ed13ae1df50606e2e2b2c4f28caeca0cbc1476133";
const GUI_SHA256: &str = "5ec872d673fd5f4f5f05787e4245c56e172ff2663c2d4493e94d598b883114e6";
const GRAPHICS_SHA256: &str = "a0b8aa480aa3d21f093b416ea59b3f200d2e2466936f95d886a554bffe875cb7";
const RESOURCE_PAIRS: [(&str, &str); 2] = [
    (GUI_SHA256, GRAPHICS_SHA256),
    ("75940fa314699a5fe0f37a6b0ee904bd7cc2ee87fc42acce2c8cea61df55563f", "ec6ed560b42b1497fd976beff38d86424aa0c2ef59e4995e3d10ba9b68535c9d"),
];

type Descriptor = (u32, u32, u32, f64, f64);
include!("canvas_instrument_facts.rs");

pub(crate) struct Profile {
    pub id: &'static str,
    pub name: &'static str,
    pub dll_file: &'static str,
    dll_hash: &'static str,
    descriptors: &'static [Descriptor],
}
pub(crate) const ELECTRIC: &str = "live12-electric-v1";
pub(crate) const TENSION: &str = "live12-tension-v1";
pub(crate) fn profile(id: &str) -> Result<&'static Profile, String> {
    match id {
        PROFILE => Ok(&Profile { id: PROFILE, name: "Analog", dll_file: "Analog_64.dll", dll_hash: DLL_SHA256, descriptors: &ANALOG_DESCRIPTORS }),
        ELECTRIC => Ok(&Profile { id: ELECTRIC, name: "Electric", dll_file: "Electric_64.dll", dll_hash: "66a42b09161ca7d48861e1980523e2cb44dd4f08fbd04ac9c4231a56d79b2be8", descriptors: &ELECTRIC_DESCRIPTORS }),
        TENSION => Ok(&Profile { id: TENSION, name: "Tension", dll_file: "Tension_64.dll", dll_hash: "3bff8e94f7296812d0507e71c97286d0e98bb5d114e30376ab6b6a0f6a905e2a", descriptors: &TENSION_DESCRIPTORS }),
        _ => Err("Unsupported live.device~ instrument profile".into()),
    }
}
impl Profile {
    pub(crate) fn value_valid(&self, index: usize, value: f64) -> bool {
        let &(_, _, kind, min, max) = &self.descriptors[index];
        if self.id == TENSION && index == 2 { return value.to_bits() == 0; }
        value.is_finite() && value >= min && value <= max && (kind != 3 || value.fract() == 0.)
    }
    pub(crate) fn count(&self) -> usize { self.descriptors.len() }
}

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct SourceState {
    pub version: u32,
    pub profile: String,
    dll_sha256: String,
    gui_sha256: String,
    graphics_sha256: String,
    pub values: Vec<f32>,
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Source { pub node: u32, pub state: SourceState }

impl Source {
    pub(crate) fn dll_sha256(&self) -> &str { &self.state.dll_sha256 }

    pub fn validate(&self) -> Result<(), String> {
        let params = serde_json::json!({"device":profile(&self.state.profile)?.name,"state":self.state});
        Self::parse(self.node, params.as_object().unwrap()).map(|_| ())
    }

    pub fn parse(node: u32, params: &Map<String, Value>) -> Result<Self, String> {
        if node > 100_000 { return Err("live.device~ node ID must be at most 100000".into()); }
        let raw_state = params.get("state").ok_or("live.device~ requires complete source state")?;
        let profile = profile(raw_state["profile"].as_str().unwrap_or(""))?;
        if params.len() != 2 || params.get("device").and_then(Value::as_str) != Some(profile.name) {
            return Err("live.device~ device name must match its source profile".into());
        }
        let raw_values = raw_state.get("values").and_then(Value::as_array)
            .filter(|values| values.len() == profile.count())
            .ok_or_else(|| format!("{} source state requires exactly {} finite native parameter values", profile.name, profile.count()))?;
        for (index, raw) in raw_values.iter().enumerate() {
            if !raw.as_f64().is_some_and(|v| profile.value_valid(index,v)) {
                return Err(format!("Invalid {} native value at index {index}",profile.name));
            }
        }
        let state: SourceState = serde_json::from_value(raw_state.clone())
            .map_err(|e| format!("Invalid live.device~ source state: {e}"))?;
        let resources = if profile.id == PROFILE { &RESOURCE_PAIRS[..] } else { &RESOURCE_PAIRS[1..] };
        if state.version != 1 || state.dll_sha256 != profile.dll_hash
            || !resources.iter().any(|&(gui, graphics)| state.gui_sha256 == gui && state.graphics_sha256 == graphics) {
            return Err("Unsupported live.device~ source identity or profile revision".into());
        }
        Ok(Self { node, state })
    }

    pub fn same_identity(&self, other: &Self) -> bool {
        self.node == other.node && self.state.version == other.state.version
            && self.state.profile == other.state.profile && self.state.dll_sha256 == other.state.dll_sha256
            && self.state.gui_sha256 == other.state.gui_sha256 && self.state.graphics_sha256 == other.state.graphics_sha256
    }
}
