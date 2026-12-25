//! Own prepared devices independently of any editor window.
use super::*;
use serde::Serialize;
use std::path::Path;
use std::time::{Duration, Instant};
use crate::canvas::device::HostNoteInput;
use crate::live_device::document_batch::{with_native_documents, Document, DocumentBatch, DocumentExchange};

pub(super) const PLAYBACK_PROFILE: u32 = native::V4_PROFILE_2X4;

#[derive(Default)]
pub struct Host {
    pub prepared: Option<PreparedSession>,
    revisions: [u64; 16],
    owned_roots: [bool; 16],
    pub preparation_revision: u64,
    pub bank_revision: u64,
    native_panel_serial: u64,
    native_panel_preview: Option<NativePanelPreview>,
}
struct NativePanelPreview {
    token: u64,
    preparation: u64,
    document: usize,
    revision: u64,
    source: usize,
    current: crate::canvas::live_device::Source,
    deadline: Instant,
}
const NATIVE_PANEL_LEASE: Duration = Duration::from_secs(2);
pub(super) struct InstallFailure { pub message:String, pub rollback_serial:Option<u64> }
#[cfg(test)]
thread_local! { static TEST_FAIL_AFTER_RESET:std::cell::Cell<u32> = const { std::cell::Cell::new(0) }; }
#[cfg(test)]
pub(super) fn test_fail_after_reset(count:u32) { TEST_FAIL_AFTER_RESET.with(|remaining|remaining.set(count)); }
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View<'a> {
    pub document: &'a Session,
    pub path: &'a Path,
    pub devices: Vec<&'a crate::canvas::device::HostManifest>,
}
impl Host {
    pub(super) fn workspace_candidate(&self,document:Session,launch:launch::LaunchSettings)->Result<PreparedSession,String>{
        let current=self.prepared.as_ref().ok_or("No session")?;
        let project=&document;
        let mut candidate=current.clone();
        let mut expected=std::collections::HashSet::new();
        for (track_index,track) in project.tracks.iter().enumerate(){for reference in track.devices(){
            let device=candidate.devices.iter_mut().find(|d|d.instance_id==reference.instance_id).ok_or("Load devices using the stopped device controls")?;
            let original=current.saved.score.tracks().into_iter().flat_map(|t|t.devices().collect::<Vec<_>>()).find(|d|d.instance_id==reference.instance_id).ok_or("Prepared device identity changed")?;
            if reference.id!=original.id||reference.version!=original.version||reference.path!=original.path||reference.source_sha256!=original.source_sha256||reference.drum_mix!=original.drum_mix||reference.native_sources!=original.native_sources{return Err("Replace devices using the stopped device controls".into())}
            device.track=track_index;expected.insert(reference.instance_id.as_str());
        }}
        if candidate.devices.iter().any(|d|!expected.contains(d.instance_id.as_str())){return Err("Remove device-bearing tracks using the stopped device controls".into())}
        prepare_workspaces::compile(project,&mut candidate)?;
        candidate.saved=current.saved.with_score(document);candidate.saved.launch=launch;
        super::persistence::serialize_saved(&candidate.saved)?;
        Ok(candidate)
    }
    pub(super) fn publication_config(&self,candidate:&PreparedSession)->Result<Box<native::ConfigV4>,String>{
        self.configuration(candidate,true).map(|(config,_)|config)
    }
    pub(super) fn preflight_master(prepared:&PreparedSession)->Result<(),String>{
        prepared.saved.validate_master()?;
        native::master_capability().ok_or("The current native workspace and Master engine is required")?;
        Ok(())
    }
    pub(super) fn configuration_workspaces(&self, prepared:&PreparedSession)->Result<(Box<native::ConfigV4>,Vec<crate::canvas::NativeGraph>),String> {
        self.configuration(prepared,false)
    }
    fn configuration(&self, prepared:&PreparedSession, installed:bool)->Result<(Box<native::ConfigV4>,Vec<crate::canvas::NativeGraph>),String> {
        let (project,workspace)=(&prepared.saved.score,&prepared.schedule);
        let (common,graphs)=self.configuration_common(prepared,installed)?;
        let mut config=Box::<native::ConfigV4>::default();
        config.profile=PLAYBACK_PROFILE;config.work_policy=native::V4_WORK_POLICY_1;
        config.preparation_revision=if installed{self.preparation_revision}else{self.preparation_revision.checked_add(1).ok_or("Native preparation revision exhausted")?};
        config.track_count=common.track_count;config.device_count=common.device_count;config.devices=common.devices;
        config.event_count=common.event_count;config.events=common.events;config.loop_enabled=common.loop_enabled;
        config.length_frames=prepared.length_frames;config.tempo_bpm=project.tempo;
        config.loop_start=workspaces::frame_at(project.loop_start_beats,project.tempo)?;config.loop_end=workspaces::frame_at(project.loop_end_beats,project.tempo)?;
        config.source_count=workspace.sources.len() as u32;config.slot_count=workspace.slots.len() as u32;config.placement_count=workspace.placements.len() as u32;
        config.audio_buffer_count=workspace.audio_descriptors().len() as u32;
        for (i,source) in workspace.sources.iter().enumerate(){config.sources[i]=source.descriptor;}
        for (i,slot) in workspace.slots.iter().enumerate(){config.slots[i]=slot.descriptor;}
        for (i,placement) in workspace.placements.iter().enumerate(){config.placements[i]=placement.descriptor;}
        let mut placement_begin=0;
        for (i,track) in prepared.tracks.iter().enumerate(){
            let chain=common.tracks[i];
            let kind=match track.input {prepare::PreparedTrackInput::Midi{..}=>native::V4_MIDI,prepare::PreparedTrackInput::Audio=>native::V4_AUDIO};
            let mut native=native::TrackV4{kind,instrument:track.optional_midi_instrument().map_or(native::V4_NONE,|i|i as u32),effect_count:chain.effect_count,effects:chain.effects,gain:chain.gain,mute:chain.mute,solo:chain.solo,placement_begin,..Default::default()};
            for (index,slot) in workspace.slots.iter().enumerate().filter(|(_,s)|s.descriptor.track==i as u32){native.slots[slot.slot]=index as u32;}
            native.placement_count=workspace.placements.iter().filter(|p|p.descriptor.track==i as u32).count() as u32;
            placement_begin+=native.placement_count;config.tracks[i]=native;
        }
        Ok((config,graphs))
    }
    pub fn view(&self)->Result<View<'_>,String>{
        let p=self.prepared.as_ref().ok_or("Create or open an Alive session")?;
        Ok(View{document:&p.saved.score,path:&p.origin,devices:p.devices.iter().map(|d|&d.manifest).collect()})
    }
    pub(super) fn native_panel_source(
        &self,
        instance_id: &str,
        node: u32,
    ) -> Result<(&crate::canvas::live_device::SourceState, crate::live_device::Parameters), String> {
        let (index, source) = self.native_panel_location(instance_id, node)?;
        let state = &self.prepared.as_ref().unwrap().devices[index].live_devices[source].state;
        let catalog = crate::live_device::read_parameters(index as u32, self.revisions[index], node, state.values.len())?;
        Ok((state, catalog))
    }
    fn native_panel_location(&self, instance_id: &str, node: u32) -> Result<(usize, usize), String> {
        let prepared = self.prepared.as_ref().ok_or("Open an Alive session")?;
        let (index, device) = prepared.devices.iter().enumerate()
            .find(|(_, device)| device.instance_id == instance_id)
            .ok_or("Native instrument instance is no longer available")?;
        let Some(HostNoteInput::NativeInstrument { node: owner_node, profile, profile_version, .. }) = &device.manifest.note_input else {
            return Err("This device has no native instrument panel".into());
        };
        let source = device.live_devices.iter()
            .position(|source| node == *owner_node && source.node == node && source.state.profile == *profile && source.state.version == *profile_version)
            .ok_or("Native instrument panel source changed")?;
        Ok((index, source))
    }
    fn native_panel_candidate(node: u32, next_state: serde_json::Value,
        original: &crate::canvas::live_device::Source)
        -> Result<(super::native_sources::PersistedSource, crate::canvas::live_device::Source), String> {
        let update = super::native_sources::PersistedSource { node, state: next_state };
        let [candidate]: [_; 1] = super::native_sources::validate(std::slice::from_ref(&update))?
            .try_into().map_err(|_| "Native source update must name exactly one source")?;
        if !original.same_identity(&candidate) { return Err("Native instrument panel source changed".into()); }
        Ok((update, candidate))
    }
    fn matching_native_panel_preview(&self, token: u64, document: usize, source: usize) -> Result<&NativePanelPreview, String> {
        self.native_panel_preview.as_ref().filter(|p| p.token == token && p.document == document && p.source == source
            && p.preparation == self.preparation_revision && p.revision == self.revisions[document]
            && Instant::now() < p.deadline).ok_or_else(|| "The instrument gesture has ended. Start a new gesture.".into())
    }
    pub(super) fn preview_native_panel(&mut self, instance_id: &str, node: u32, token: Option<u64>,
        next_state: serde_json::Value) -> Result<u64, String> {
        let (document, source) = self.native_panel_location(instance_id, node)?;
        let revision = self.revisions[document];
        let original = &self.prepared.as_ref().unwrap().devices[document].live_devices[source];
        let (_, candidate) = Self::native_panel_candidate(node, next_state, original)?;
        let (token, current) = if let Some(token) = token {
            (token, &self.matching_native_panel_preview(token, document, source)?.current)
        } else {
            if self.native_panel_preview.is_some() { return Err("Finish the current instrument gesture first.".into()); }
            (self.native_panel_serial.checked_add(1).ok_or("instrument gesture identities exhausted")?, original)
        };
        if current.state != candidate.state {
            crate::live_device::preview_hosted_state(self.preparation_revision, document as u32, revision, &candidate)?;
        }
        self.native_panel_serial = token;
        self.native_panel_preview = Some(NativePanelPreview { token, preparation: self.preparation_revision,
            document, revision, source, current: candidate, deadline: Instant::now() + NATIVE_PANEL_LEASE });
        Ok(token)
    }
    pub(super) fn cancel_native_panel_preview(&mut self, token: Option<u64>) -> Result<bool, String> {
        let Some(gesture) = self.native_panel_preview.as_ref().filter(|p| token.is_none_or(|token| p.token == token)) else { return Ok(false); };
        if gesture.preparation == self.preparation_revision && gesture.revision == self.revisions[gesture.document] {
            let original = &self.prepared.as_ref().ok_or("Open an Alive session")?
                .devices[gesture.document].live_devices[gesture.source];
            crate::live_device::commit_hosted_state(gesture.preparation, gesture.document as u32, gesture.revision, original)?;
        }
        self.native_panel_preview = None;
        Ok(true)
    }
    pub(super) fn expire_native_panel_preview(&mut self, now: Instant) -> Result<bool, String> {
        if self.native_panel_preview.as_ref().is_some_and(|p| now >= p.deadline) {
            self.cancel_native_panel_preview(None)
        } else { Ok(false) }
    }
    pub(super) fn finish_native_panel(&mut self, instance_id: &str, node: u32, token: Option<u64>,
        next_state: serde_json::Value, history: &mut super::history::History) -> Result<bool, String> {
        if let Some(token) = token {
            let (document, source) = self.native_panel_location(instance_id, node)?;
            self.matching_native_panel_preview(token, document, source)?;
            match self.commit_native_panel(instance_id, node, next_state, history) {
                Ok(true) => { self.native_panel_preview = None; Ok(true) }
                result => { self.cancel_native_panel_preview(Some(token))?; result }
            }
        } else {
            self.cancel_native_panel_preview(None)?;
            self.commit_native_panel(instance_id, node, next_state, history)
        }
    }
    pub(super) fn commit_native_panel(&mut self, instance_id: &str, node: u32, next_state: serde_json::Value,
                                      history: &mut super::history::History) -> Result<bool, String> {
        let (index, source_index) = self.native_panel_location(instance_id, node)?;
        let prepared = self.prepared.as_mut().unwrap();
        let device = &mut prepared.devices[index];
        let (update, candidate) = Self::native_panel_candidate(node, next_state, &device.live_devices[source_index])?;
        if device.live_devices[source_index].state == candidate.state { return Ok(false); }

        let mut patch = device.patch.clone();
        super::native_sources::apply(&mut patch, std::slice::from_ref(&update), &device.live_devices)?;
        let mut saved = prepared.saved.clone();
        let sources = &mut saved.score.device_mut(instance_id)?.native_sources;
        sources.retain(|source| source.node != node);
        sources.push(update);
        super::persistence::serialize_saved(&saved)?;
        let mut next_history = history.clone();
        next_history.record_with_launch(&prepared.saved.score, &saved.score, &prepared.saved.launch, &saved.launch,
            "Edit native instrument")?;

        crate::live_device::commit_hosted_state(self.preparation_revision, index as u32, self.revisions[index], &candidate)?;
        device.patch = patch;
        device.live_devices[source_index] = candidate;
        prepared.saved = saved;
        *history = next_history;
        Ok(true)
    }
    fn configuration_common(&self, prepared: &PreparedSession, installed:bool) -> Result<(Box<native::ConfigV4>, Vec<crate::canvas::NativeGraph>),String> {
        let mut config = Box::<native::ConfigV4>::default();
        config.track_count = prepared.tracks.len() as u32;
        config.device_count = prepared.devices.len() as u32;
        config.event_count = prepared.events.len() as u32;
        config.loop_enabled = prepared.saved.score.loop_enabled() as u32;
        config.length_frames = prepared.length_frames;
        let mut graphs = Vec::with_capacity(prepared.devices.len());
        for (index, device) in prepared.devices.iter().enumerate() {
            let model = &prepared.saved.score.tracks()[device.track];
            let reference = model.devices().find(|d| d.instance_id == device.instance_id).unwrap();
            let mut graph = device.graph.clone();
            graph.revision = if installed{self.revisions[index]}else{self.revisions[index].checked_add(1).ok_or("Native graph revision exhausted")?};
            let output = &device.manifest.output;
            let input = device.manifest.input.as_ref();
            let mut native = native::DeviceV2 { document: index as u32, kind: if device.manifest.kind == crate::canvas::device::DeviceKind::Instrument { 1 } else { 2 },
                note_node: device.manifest.note_input.as_ref().map_or(0, HostNoteInput::node), input_node: input.map_or(0, |i| i.node),
                input_channels: input.map_or(0, |i| i.bundle.channels), input_layout: input.map_or(0, |i| layout(&i.bundle.layout)),
                output_channels: output.channels, output_layout: layout(&output.layout),
                parameter_count: device.manifest.parameters.len() as u32, revision: graph.revision, bypassed: reference.bypassed as u32, ..Default::default() };
            for (slot, parameter) in device.manifest.parameters.iter().enumerate() {
                native.parameters[slot] = native::Parameter { node: parameter.node, param: parameter.slot,
                    automated: prepared.schedule.sources.iter().any(|s|s.descriptor.owned_masks[index]&(1<<slot)!=0) as u32,
                    base: parameter.base, minimum: parameter.min, maximum: parameter.max, reserved: 0 };
            }
            config.devices[index] = native;
            graphs.push(graph);
        }
        for (index, track) in prepared.tracks.iter().enumerate() {
            let model = &prepared.saved.score.tracks()[index];
            let mut native = native::TrackV4 { instrument: track.optional_midi_instrument().map_or(native::V4_NONE,|i|i as u32), effect_count: track.effects.len() as u32,
                gain: model.mixer().0, mute: model.mixer().1 as u32, solo: model.mixer().2 as u32, ..Default::default() };
            for (slot, &device) in track.effects.iter().enumerate() { native.effects[slot] = device as u32; }
            config.tracks[index] = native;
        }
        for (index, event) in prepared.events.iter().enumerate() {
            config.events[index] = native::EventV2 { frame: event.frame, track: event.track, kind: event.kind,
                device: event.device, target: event.target, value: event.value };
        }
        Ok((config, graphs))
    }
    fn native_notes(prepared: &PreparedSession, config: &native::ConfigV4) -> Result<Option<native::NoteInputsV1>, AdmissionError> {
        let native_roots = prepared.devices.iter().filter(|device|
            matches!(device.manifest.note_input, Some(HostNoteInput::NativeInstrument { .. }))).count();
        if native_roots == 0 { return Ok(None); }
        native_note_admission(config.profile, native_roots)?;
        let mut notes = native::NoteInputsV1 { count: config.device_count,
            preparation_revision: config.preparation_revision, ..Default::default() };
        for (index, (device, row)) in prepared.devices.iter().zip(&mut notes.inputs).enumerate() {
            let descriptor = &config.devices[index];
            *row = native::NoteInputV1 { device: index as u32, document: descriptor.document,
                note_node: descriptor.note_node, revision: descriptor.revision, ..Default::default() };
            row.kind = match &device.manifest.note_input {
                None => native::NOTE_NONE,
                Some(HostNoteInput::PolyNote { .. }) => native::NOTE_POLY,
                Some(HostNoteInput::NativeInstrument { node, profile, profile_version, .. }) => {
                    let invalid = || AdmissionError { code: native::V4_BAD_SOURCE,
                        message: format!("Instance '{}' has mismatched native instrument source identity", device.instance_id) };
                    let source = device.live_devices.iter().find(|source| {
                        source.node == *node && source.state.profile == *profile && source.state.version == *profile_version
                    }).ok_or_else(invalid)?;
                    if !profile.is_ascii() || profile.len() >= row.profile.len() { return Err(invalid()); }
                    for (dest, byte) in row.profile.iter_mut().zip(profile.bytes()) { *dest = byte as _; }
                    let digest = source.dll_sha256();
                    for (offset, byte) in row.dll_sha256.iter_mut().enumerate() {
                        *byte = digest.get(2 * offset..2 * offset + 2)
                            .and_then(|pair| u8::from_str_radix(pair, 16).ok()).ok_or_else(invalid)?;
                    }
                    row.profile_version = *profile_version;
                    row.policy = native::NOTE_POLICY_NATIVE;
                    native::NOTE_NATIVE
                }
            };
        }
        Ok(Some(notes))
    }
    fn documents<'a>(prepared: &'a PreparedSession, graphs: &'a [crate::canvas::NativeGraph]) -> Vec<Document<'a>> {
        graphs.iter().zip(&prepared.devices).enumerate().map(|(slot, (graph, device))|
            Document { slot: slot as u32, graph, sources: &device.live_devices }).collect()
    }
    /// Prospective admission leaves the current playback and document untouched.
    pub fn validate(&self, prepared: &PreparedSession) -> Result<(), String> {
        self.admit(prepared).map_err(|e|e.message)
    }
    pub(super) fn admit(&self,prepared:&PreparedSession)->Result<(),AdmissionError> {
        self.reserve_install_revisions().map_err(|message|AdmissionError{code:native::V4_BAD_FIELD,message})?;
        workspace_limits().map_err(|message|AdmissionError{code:native::V4_FEATURE_DISABLED,message})?;
        let (config,graphs)=self.configuration_workspaces(prepared).map_err(|message|AdmissionError{code:native::V4_BAD_FIELD,message})?;
        let audio=prepared.schedule.audio_descriptors();
        if let Some(notes) = Self::native_notes(prepared, &config)? {
            let documents = Self::documents(prepared, &graphs);
            let status = with_native_documents(&documents, |rows| unsafe {
                native::alive_session_validate_prepared_notes_v1(&*config, rows.as_ptr(), rows.len() as u32,
                    audio.as_ptr(), audio.len() as u32, &notes)
            }).map_err(|message| AdmissionError { code: native::V4_BAD_SOURCE, message })?;
            return if status == 0 { Ok(()) } else { Err(AdmissionError { code: status as u32,
                message: format!("Workspace playback refused the native instrument candidate (status {status})") }) };
        }
        for (index,graph) in graphs.iter().enumerate() {
            if unsafe{native::alive_session_validate_device_v2(&config.devices[index],graph)}==0 {
                let device=&prepared.devices[index];let track=&prepared.saved.score.tracks[device.track];
                return Err(AdmissionError{code:native::V4_GRAPH_REJECTED,message:format!("Track '{}' instance '{}' ({}): {}",track.name,device.instance_id,device.path.display(),native::error())});
            }
        }
        if unsafe{native::alive_session_validate_prepared_v4(&*config,graphs.as_ptr(),graphs.len() as u32,audio.as_ptr(),audio.len() as u32)}==0 {
            let mut diagnostic=native::DiagnosticV4::default();unsafe{native::alive_session_diagnostic_v4(&mut diagnostic);}
            return Err(AdmissionError{code:diagnostic.error,message:format!("Workspace playback refused the complete candidate: {} (resource {}, observed {}, limit {}). Reduce simultaneous music or simplify chains.",native::error(),diagnostic.resource,diagnostic.observed,diagnostic.limit)});
        }
        Ok(())
    }
    /// Caller must witness both CPAL closures destroyed through Driver::stop.
    /// A failed open, stream=None, or musical Stop alone is insufficient.
    /// Headless probes have no CPAL closures and stop their renderer synchronously.
    pub fn install(&mut self, prepared: PreparedSession) -> Result<u64, String> {
        Self::preflight_master(&prepared)?;
        self.validate(&prepared)?;
        let serials=super::native_master::reserve_pair().ok_or("Master serial exhausted")?;
        self.install_reserved(prepared,serials).map_err(|failure|failure.message)?;
        Ok(serials.0)
    }
    pub(super) fn install_reserved(&mut self,prepared:PreparedSession,serials:(u64,u64))->Result<(),InstallFailure> {
        let retained = |error| InstallFailure{message:format!("Session apply failed; prior session retained: {error}"),rollback_serial:None};
        self.cancel_native_panel_preview(None).map_err(retained)?;
        self.reserve_install_revisions().map_err(retained)?;
        let (config,graphs)=self.configuration_workspaces(&prepared).map_err(retained)?;
        let documents=Self::documents(&prepared,&graphs);
        // Every bank is fully constructed before reset, while the prior owners live.
        let mut batch=DocumentBatch::prepare(&documents).map_err(retained)?;
        let prior_owned=self.owned_roots;
        let mut exchange=None;
        let mut reset=false;
        unsafe { native::ultra_audio_stop(); }
        let result=(|| {
            Self::reset_session()?;
            reset=true;
            self.preparation_revision=config.preparation_revision;
            let owned_mask=prior_owned.iter().enumerate().fold(0,|mask,(slot,owned)|mask|((*owned as u32)<<slot));
            exchange=Some(batch.exchange(owned_mask)?);
            self.owned_roots=[false;16];
            for (slot,graph) in graphs.iter().enumerate(){self.revisions[slot]=graph.revision;self.owned_roots[slot]=true;}
            Self::install_fault()?;
            Self::configure(&prepared,&config)?;
            Self::initialize_master(prepared.saved.master.gain,serials.0)
        })();
        if let Err(error) = result {
            if !reset{return Err(retained(error));}
            if let Err(rollback)=self.restore_install(exchange.as_mut(),prior_owned,serials.1){
                return Err(InstallFailure{message:format!("Session apply failed: {error}; prior session remains saved in memory but audio restoration failed: {rollback}"),rollback_serial:None});
            }
            return Err(InstallFailure{message:format!("Session apply failed; prior session retained: {error}"),rollback_serial:self.prepared.as_ref().map(|_|serials.1)});
        }
        self.prepared = Some(prepared);
        self.bank_revision = 0;
        Ok(())
    }
    fn reserve_install_revisions(&self)->Result<(),String>{
        // Reserve candidate and rollback identities before any session mutation.
        if self.revisions.iter().any(|r|*r>=u64::MAX-1)||self.preparation_revision>=u64::MAX-1{return Err("Native revision exhausted".into());}Ok(())
    }
    fn reset_session()->Result<(),String>{
        if unsafe{native::alive_session_reset()}==0{return Err("Stop device I/O before applying a session".into());}Ok(())
    }
    fn install_fault()->Result<(),String>{
        #[cfg(test)]
        if TEST_FAIL_AFTER_RESET.with(|remaining|{let count=remaining.get();if count>0{remaining.set(count-1);true}else{false}}){return Err("Injected failure after native reset".into());}
        Ok(())
    }
    fn configure(prepared:&PreparedSession,config:&native::ConfigV4)->Result<(),String>{
        let audio=prepared.schedule.audio_descriptors();
        if let Some(notes) = Self::native_notes(prepared, config).map_err(|error| error.message)? {
            let status = unsafe { native::alive_session_configure_notes_v1(config, audio.as_ptr(), audio.len() as u32, &notes) };
            if status!=0{return Err(format!("Native instrument installation was refused (status {status})"));}
        } else if unsafe{native::alive_session_configure_v4(config,audio.as_ptr(),audio.len() as u32)}==0{return Err(native::error());}
        super::drum_rack::install(prepared,config)
    }
    fn restore_install(&mut self,exchange:Option<&mut DocumentExchange>,prior_owned:[bool;16],serial:u64)->Result<(),String>{
        Self::reset_session()?;
        if let Some(exchange)=exchange{
            let mut revisions=self.revisions;
            for (slot,revision) in revisions.iter_mut().enumerate(){
                if prior_owned[slot]||self.owned_roots[slot]{*revision=revision.checked_add(1).ok_or("Native rollback revision exhausted")?;}
            }
            exchange.restore(&revisions)?;
            self.revisions=revisions;self.owned_roots=prior_owned;
        }
        if let Some(previous)=self.prepared.as_ref(){
            self.preparation_revision=self.preparation_revision.checked_add(1).ok_or("Native rollback preparation revision exhausted")?;
            // Configuration names the exact revisions bound by restore.
            let (config,_)=self.configuration(previous,true)?;
            Self::install_fault()?;
            Self::configure(previous,&config)?;
            Self::initialize_master(previous.saved.master.gain,serial)?;
        }
        self.bank_revision=0;Ok(())
    }
    fn initialize_master(gain:f64,serial:u64)->Result<(),String>{
        let capability=native::master_capability().ok_or("Native Master support is unavailable")?;
        if unsafe{(capability.set)(1,gain,serial)}!=1{return Err("Native Master initialization failed".into());}Ok(())
    }
    pub fn base(&mut self, instance_id: &str, key: &str, value: f64) -> Result<(), String> {
        let prepared = self.prepared.as_mut().ok_or("No session")?;
        let index = prepared.devices.iter().position(|d| d.instance_id == instance_id).ok_or("Unknown instance")?;
        let device = &mut prepared.devices[index];
        let slot = device.manifest.parameters.iter().position(|p| p.key == key).ok_or("Unknown device parameter")?;
        let parameter = &mut device.manifest.parameters[slot];
        prepare::binding_value(parameter, value)?;
        if unsafe { native::alive_session_base_v2(index as u32, self.revisions[index], slot as u32, value) } == 0 { return Err(native::error()); }
        parameter.base = value;
        prepared.saved.score.device_mut(instance_id)?.parameters.insert(key.into(), value);
        prepare::edit_parameter(&mut device.patch, parameter.node, &parameter.param, value);
        // Keep the prepared snapshot ready for rollback without recompiling on a knob edit.
        let node = device.graph.nodes.iter_mut().find(|node| node.id == parameter.node).unwrap();
        match parameter.slot { 0 => node.p0 = value, 1 => node.p1 = value, 2 => node.p2 = value,
            3 => node.p3 = value, 4 => node.p4 = value, 5 => node.p5 = value, _ => unreachable!() }
        Ok(())
    }
    pub fn bypass(&mut self, instance_id: &str, bypassed: bool) -> Result<(), String> {
        let prepared = self.prepared.as_mut().ok_or("No session")?;
        let index = prepared.devices.iter().position(|d| d.instance_id == instance_id).ok_or("Unknown instance")?;
        if prepared.devices[index].manifest.kind != crate::canvas::device::DeviceKind::AudioEffect { return Err("Only effects can be bypassed".into()); }
        if unsafe { native::alive_session_bypass_v2(index as u32, self.revisions[index], bypassed as u32) } == 0 { return Err(native::error()); }
        prepared.saved.score.device_mut(instance_id)?.bypassed = bypassed;
        Ok(())
    }
    pub(super) fn toggle_drum_mix(&mut self, id: &str, note: u8, solo: bool) -> Result<(), String> {
        let prepared = self.prepared.as_mut().ok_or("No session")?;
        let (index, device) = prepared.devices.iter().enumerate().find(|(_, d)| d.instance_id == id).ok_or("Unknown Drum Rack")?;
        let reference = prepared.saved.score.device_mut(id)?;
        let mut mix = reference.drum_mix.clone();
        mix.toggle(note, solo);
        mix.apply(index, self.revisions[index], device.manifest.drum_rack.as_ref())?;
        reference.drum_mix = mix;
        Ok(())
    }
    pub fn mixer(&mut self, track: usize, gain: f64, mute: bool, solo: bool) -> Result<(), String> {
        if !gain.is_finite() || !(0. ..=2.).contains(&gain) { return Err("Track gain must be 0..2".into()); }
        let document=&mut self.prepared.as_mut().ok_or("No session")?.saved.score;
        let id=document.tracks().get(track).ok_or("Unknown track")?.id().to_owned();
        if unsafe { native::alive_session_mixer(track as u32, gain, mute as u32, solo as u32) } == 0 { return Err(native::error()); }
        document.set_mixer(&id,gain,mute,solo)?;
        Ok(())
    }
}

pub(super) fn workspace_limits()->Result<native::LimitsV4,String>{
    let mut limits=native::LimitsV4::default();
    let required=native::V4_FEATURE_ADMITTED|native::V4_FEATURE_ARRANGEMENT;
    if unsafe{native::alive_session_limits_v4(PLAYBACK_PROFILE,&mut limits)}==0||limits.features&required!=required{return Err("Measured MIDI workspace profile 1 is unavailable in this native backend".into());}
    Ok(limits)
}

pub(super) fn native_note_admission(profile: u32, native_roots: usize) -> Result<(), AdmissionError> {
    let mut limits = native::NoteLimitsV1::default();
    if unsafe { native::alive_session_note_limits_v1(profile, &mut limits) } != 0
        || limits.features & native::NOTE_FEATURE_NATIVE_ADMITTED == 0
        || limits.native_policy != native::NOTE_POLICY_NATIVE
    {
        return Err(AdmissionError {
            code: native::V4_FEATURE_DISABLED,
            message: "Native instrument note inputs are not admitted by the current Alive playback profile".into(),
        });
    }
    if native_roots > limits.max_native_roots as usize {
        return Err(AdmissionError {
            code: native::V4_WORK_LIMIT,
            message: format!(
                "This playback profile supports at most {} native instruments",
                limits.max_native_roots
            ),
        });
    }
    Ok(())
}

fn layout(value: &str) -> u32 { match value { "stereo" => 2, "mono" => 1, _ => 0 } }

pub(super) struct AdmissionError {pub code:u32,pub message:String}

#[cfg(test)]
#[path = "host_install_tests.rs"]
mod install_tests;
